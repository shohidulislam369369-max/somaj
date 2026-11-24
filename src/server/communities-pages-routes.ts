import { Router, Response } from 'express';
import { and, desc, eq, ilike, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  auditLogs,
  pageFollows,
  pages,
  personalProfiles,
  posts,
  worldMembers,
  worlds,
} from '../db/schema.ts';
import { AuthRequest, optionalAuth, requireAuth } from '../middleware/auth.ts';
import {
  getPermalinkCooldownStatus,
  normalizePermalinkInput,
  validatePermalink,
} from '../lib/permalink.ts';
import { validateUsername } from '../lib/username.ts';
import { broadcastEcosystemEvent } from './realtime.ts';
import { ViewerContext } from '../lib/post-filters.ts';
import { attachSharedPosts } from './post-helpers.ts';

export const communitiesPagesRouter = Router();

async function isCommunityAdmin(worldId: number, userId: number): Promise<boolean> {
  const [world] = await db.select().from(worlds).where(eq(worlds.id, worldId)).limit(1);
  if (!world) return false;
  if (world.createdByUserId === userId) return true;
  const [member] = await db
    .select()
    .from(worldMembers)
    .where(and(eq(worldMembers.worldId, worldId), eq(worldMembers.userId, userId)))
    .limit(1);
  return member?.role === 'ADMIN';
}

// ---------------------------------------------------------------------------
// 1. PROFILE USERNAME CHANGE (LEGACY /profiles/personal/permalink ALIAS)
// ---------------------------------------------------------------------------
communitiesPagesRouter.patch(
  '/profiles/personal/permalink',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const rawUsername = String(req.body.username ?? req.body.permalink ?? req.body.handle ?? '');
      const valid = validateUsername(rawUsername);
      if (!valid.ok) {
        return res.status(400).json({ success: false, error: valid.error });
      }

      const selfId = req.dbUser!.id;
      const [existing] = await db
        .select()
        .from(personalProfiles)
        .where(eq(personalProfiles.userId, selfId))
        .limit(1);

      if (!existing) {
        return res.status(404).json({ success: false, error: 'Profile not found.' });
      }

      if (existing.handle.toLowerCase() === valid.username) {
        return res.json({
          success: true,
          data: {
            handle: existing.handle,
          },
        });
      }

      const [conflict] = await db
        .select({ id: personalProfiles.id })
        .from(personalProfiles)
        .where(
          and(
            sql`lower(${personalProfiles.handle}) = ${valid.username}`,
            ne(personalProfiles.userId, selfId),
          ),
        )
        .limit(1);
      if (conflict) {
        return res.status(409).json({
          success: false,
          error: `Username "@${valid.username}" is already taken.`,
        });
      }

      const now = new Date();
      const [updated] = await db
        .update(personalProfiles)
        .set({
          handle: valid.username,
          updatedAt: now,
        })
        .where(eq(personalProfiles.id, existing.id))
        .returning();

      await db.insert(auditLogs).values({
        userId: selfId,
        actorType: 'PERSONAL',
        actorId: existing.id,
        action: 'PROFILE_USERNAME_CHANGED',
        resourceType: 'personal_profiles',
        resourceId: String(existing.id),
        details: { from: existing.handle, to: valid.username },
      });

      res.json({
        success: true,
        data: {
          handle: updated.handle,
        },
      });
    } catch (err) {
      console.error('Update profile username error:', err);
      res.status(500).json({ success: false, error: 'Failed to update username.' });
    }
  },
);

// ---------------------------------------------------------------------------
// 2. COMMUNITIES (WORLDS) + COMMUNITY PERMALINK (60-DAY COOLDOWN)
// ---------------------------------------------------------------------------
communitiesPagesRouter.get('/communities', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
    const userId = req.dbUser?.id ?? null;

    const allWorlds = await db
      .select()
      .from(worlds)
      .where(
        q
          ? or(
              ilike(worlds.name, `%${q}%`),
              ilike(worlds.nameBn, `%${q}%`),
              ilike(worlds.slug, `%${q}%`),
              ilike(worlds.category, `%${q}%`),
            )
          : undefined,
      )
      .orderBy(desc(worlds.memberCount), desc(worlds.createdAt));

    const myMemberships = userId
      ? await db.select().from(worldMembers).where(eq(worldMembers.userId, userId))
      : [];
    const membershipMap = new Map(myMemberships.map((m) => [m.worldId, m]));

    let items = allWorlds.map((w) => {
      const mem = membershipMap.get(w.id);
      const isAdmin = Boolean(userId && (w.createdByUserId === userId || mem?.role === 'ADMIN'));
      return {
        ...w,
        permalinkChangedAt: w.permalinkChangedAt ? w.permalinkChangedAt.toISOString() : null,
        createdAt: w.createdAt.toISOString(),
        isJoined: Boolean(mem),
        isAdmin,
        cooldown: getPermalinkCooldownStatus(w.permalinkChangedAt),
      };
    });

    if (filter === 'joined') {
      items = items.filter((c) => c.isJoined);
    } else if (filter === 'managed') {
      items = items.filter((c) => c.isAdmin);
    }

    res.json({ success: true, data: items });
  } catch (err) {
    console.error('List communities error:', err);
    res.status(500).json({ success: false, error: 'Failed to load communities.' });
  }
});

communitiesPagesRouter.get(
  '/communities/:idOrSlug',
  optionalAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const param = String(req.params.idOrSlug || '');
      const numericId = Number(param);
      const [community] = await db
        .select()
        .from(worlds)
        .where(
          Number.isInteger(numericId) && numericId > 0
            ? eq(worlds.id, numericId)
            : eq(worlds.slug, param.toLowerCase()),
        )
        .limit(1);

      if (!community) {
        return res.status(404).json({ success: false, error: 'Community not found.' });
      }

      const userId = req.dbUser?.id ?? null;
      const [mem] = userId
        ? await db
            .select()
            .from(worldMembers)
            .where(and(eq(worldMembers.worldId, community.id), eq(worldMembers.userId, userId)))
            .limit(1)
        : [];

      const communityPosts = await db
        .select()
        .from(posts)
        .where(
          and(
            eq(posts.worldId, community.id),
            eq(posts.postType, 'normal'),
            eq(posts.moderationStatus, 'PUBLISHED'),
          ),
        )
        .orderBy(desc(posts.createdAt))
        .limit(40);

      const viewerCtx: ViewerContext = {
        userId,
        joinedWorldIds: new Set(mem ? [community.id] : []),
        isPlatformModerator:
          req.dbUser?.platformRole === 'ADMIN' || req.dbUser?.platformRole === 'MODERATOR',
        hasActiveSession: Boolean(userId),
      };
      const enrichedPosts = await attachSharedPosts(communityPosts, viewerCtx);

      res.json({
        success: true,
        data: {
          community: {
            ...community,
            permalinkChangedAt: community.permalinkChangedAt
              ? community.permalinkChangedAt.toISOString()
              : null,
            createdAt: community.createdAt.toISOString(),
            isJoined: Boolean(mem),
            isAdmin: Boolean(userId && (community.createdByUserId === userId || mem?.role === 'ADMIN')),
            cooldown: getPermalinkCooldownStatus(community.permalinkChangedAt),
          },
          posts: enrichedPosts,
        },
      });
    } catch (err) {
      console.error('Get community detail error:', err);
      res.status(500).json({ success: false, error: 'Failed to load community details.' });
    }
  },
);

const createCommunitySchema = z.object({
  name: z.string().trim().min(2).max(80),
  nameBn: z.string().trim().max(80).optional().default(''),
  slug: z.string().trim().max(60).optional(),
  description: z.string().trim().min(10).max(600),
  category: z.string().trim().min(2).max(60).default('Civic Technology'),
  visibility: z.enum(['PUBLIC', 'PRIVATE']).default('PUBLIC'),
  primaryLocale: z.enum(['en', 'bn']).default('en'),
  coverImage: z.string().max(600000).optional(),
});

communitiesPagesRouter.post('/communities', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = createCommunitySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }

    const baseSlug = parsed.data.slug
      ? parsed.data.slug
      : normalizePermalinkInput(parsed.data.name) || `community-${Date.now()}`;
    const valid = validatePermalink(baseSlug);
    if (!valid.ok) {
      return res.status(400).json({ success: false, error: valid.error });
    }

    const [conflict] = await db
      .select({ id: worlds.id })
      .from(worlds)
      .where(eq(worlds.slug, valid.slug))
      .limit(1);
    if (conflict) {
      return res.status(409).json({
        success: false,
        error: `Community permalink "/community/${valid.slug}" is already taken.`,
      });
    }

    const [created] = await db
      .insert(worlds)
      .values({
        slug: valid.slug,
        name: parsed.data.name,
        nameBn: parsed.data.nameBn || parsed.data.name,
        description: parsed.data.description,
        category: parsed.data.category,
        visibility: parsed.data.visibility,
        primaryLocale: parsed.data.primaryLocale,
        coverImage:
          parsed.data.coverImage || '/src/assets/images/world_civic_tech_1794686312657.jpg',
        memberCount: 1,
        createdByUserId: req.dbUser!.id,
      })
      .returning();

    await db.insert(worldMembers).values({
      worldId: created.id,
      userId: req.dbUser!.id,
      role: 'ADMIN',
    });

    res.status(201).json({
      success: true,
      data: {
        ...created,
        isJoined: true,
        isAdmin: true,
        cooldown: getPermalinkCooldownStatus(created.permalinkChangedAt),
      },
    });
  } catch (err) {
    console.error('Create community error:', err);
    res.status(500).json({ success: false, error: 'Failed to create community.' });
  }
});

communitiesPagesRouter.patch('/communities/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const worldId = Number(req.params.id);
    if (!(await isCommunityAdmin(worldId, req.dbUser!.id))) {
      return res.status(403).json({ success: false, error: 'Only community admins can edit details.' });
    }

    const updates: Partial<typeof worlds.$inferInsert> = {};
    if (typeof req.body.name === 'string' && req.body.name.trim().length >= 2) {
      updates.name = req.body.name.trim().slice(0, 80);
    }
    if (typeof req.body.nameBn === 'string') {
      updates.nameBn = req.body.nameBn.trim().slice(0, 80);
    }
    if (typeof req.body.description === 'string' && req.body.description.trim().length >= 4) {
      updates.description = req.body.description.trim().slice(0, 600);
    }
    if (typeof req.body.category === 'string' && req.body.category.trim()) {
      updates.category = req.body.category.trim().slice(0, 60);
    }
    if (req.body.visibility === 'PUBLIC' || req.body.visibility === 'PRIVATE') {
      updates.visibility = req.body.visibility;
    }
    if (typeof req.body.coverImage === 'string') {
      updates.coverImage = req.body.coverImage;
    }

    const [updated] = await db
      .update(worlds)
      .set(updates)
      .where(eq(worlds.id, worldId))
      .returning();

    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Update community error:', err);
    res.status(500).json({ success: false, error: 'Failed to update community.' });
  }
});

communitiesPagesRouter.patch(
  '/communities/:id/permalink',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const worldId = Number(req.params.id);
      if (!(await isCommunityAdmin(worldId, req.dbUser!.id))) {
        return res
          .status(403)
          .json({ success: false, error: 'Only community admins can change the permalink.' });
      }

      const valid = validatePermalink(String(req.body.permalink ?? req.body.slug ?? ''));
      if (!valid.ok) {
        return res.status(400).json({ success: false, error: valid.error });
      }

      const [existing] = await db.select().from(worlds).where(eq(worlds.id, worldId)).limit(1);
      if (!existing) return res.status(404).json({ success: false, error: 'Community not found.' });

      if (existing.slug === valid.slug) {
        return res.json({
          success: true,
          data: {
            slug: existing.slug,
            cooldown: getPermalinkCooldownStatus(existing.permalinkChangedAt),
          },
        });
      }

      const cooldown = getPermalinkCooldownStatus(existing.permalinkChangedAt);
      if (!cooldown.canEdit) {
        return res.status(429).json({
          success: false,
          error: `Community permalink can only be edited once every 60 days. Try again in ${cooldown.daysRemaining} day(s) (${cooldown.nextEditableAt?.slice(0, 10)}).`,
          cooldown,
        });
      }

      const [conflict] = await db
        .select({ id: worlds.id })
        .from(worlds)
        .where(and(eq(worlds.slug, valid.slug), ne(worlds.id, worldId)))
        .limit(1);
      if (conflict) {
        return res.status(409).json({
          success: false,
          error: `Community permalink "/community/${valid.slug}" is already taken.`,
        });
      }

      const now = new Date();
      const [updated] = await db
        .update(worlds)
        .set({ slug: valid.slug, permalinkChangedAt: now })
        .where(eq(worlds.id, worldId))
        .returning();

      res.json({
        success: true,
        data: {
          slug: updated.slug,
          permalinkChangedAt: updated.permalinkChangedAt?.toISOString() ?? null,
          cooldown: getPermalinkCooldownStatus(updated.permalinkChangedAt),
        },
      });
    } catch (err) {
      console.error('Update community permalink error:', err);
      res.status(500).json({ success: false, error: 'Failed to update community permalink.' });
    }
  },
);

communitiesPagesRouter.post('/communities/:id/join', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const worldId = Number(req.params.id);
    const selfId = req.dbUser!.id;
    const [existing] = await db
      .select()
      .from(worldMembers)
      .where(and(eq(worldMembers.worldId, worldId), eq(worldMembers.userId, selfId)))
      .limit(1);

    if (existing) {
      await db.delete(worldMembers).where(eq(worldMembers.id, existing.id));
      await db
        .update(worlds)
        .set({ memberCount: sql`GREATEST(1, ${worlds.memberCount} - 1)` })
        .where(eq(worlds.id, worldId));
      return res.json({ success: true, data: { joined: false } });
    }

    await db.insert(worldMembers).values({ worldId, userId: selfId, role: 'MEMBER' });
    await db
      .update(worlds)
      .set({ memberCount: sql`${worlds.memberCount} + 1` })
      .where(eq(worlds.id, worldId));

    res.json({ success: true, data: { joined: true } });
  } catch (err) {
    console.error('Toggle community join error:', err);
    res.status(500).json({ success: false, error: 'Failed to update community membership.' });
  }
});

// ---------------------------------------------------------------------------
// 3. PAGES + PAGE PERMALINK (60-DAY COOLDOWN)
// ---------------------------------------------------------------------------
communitiesPagesRouter.get('/pages', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
    const userId = req.dbUser?.id ?? null;

    const allPages = await db
      .select()
      .from(pages)
      .where(
        q
          ? or(
              ilike(pages.name, `%${q}%`),
              ilike(pages.slug, `%${q}%`),
              ilike(pages.category, `%${q}%`),
              ilike(pages.description, `%${q}%`),
            )
          : undefined,
      )
      .orderBy(desc(pages.followerCount), desc(pages.createdAt));

    const myFollows = userId
      ? await db.select().from(pageFollows).where(eq(pageFollows.userId, userId))
      : [];
    const followedIds = new Set(myFollows.map((f) => f.pageId));

    let items = allPages.map((p) => ({
      ...p,
      permalinkChangedAt: p.permalinkChangedAt ? p.permalinkChangedAt.toISOString() : null,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
      isFollowing: followedIds.has(p.id),
      isOwner: Boolean(userId && p.ownerUserId === userId),
      cooldown: getPermalinkCooldownStatus(p.permalinkChangedAt),
    }));

    if (filter === 'following') {
      items = items.filter((p) => p.isFollowing);
    } else if (filter === 'mine') {
      items = items.filter((p) => p.isOwner);
    }

    res.json({ success: true, data: items });
  } catch (err) {
    console.error('List pages error:', err);
    res.status(500).json({ success: false, error: 'Failed to load pages.' });
  }
});

communitiesPagesRouter.get('/pages/:idOrSlug', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const param = String(req.params.idOrSlug || '');
    const numericId = Number(param);
    const [page] = await db
      .select()
      .from(pages)
      .where(
        Number.isInteger(numericId) && numericId > 0
          ? eq(pages.id, numericId)
          : eq(pages.slug, param.toLowerCase()),
      )
      .limit(1);

    if (!page) {
      return res.status(404).json({ success: false, error: 'Page not found.' });
    }

    const userId = req.dbUser?.id ?? null;
    const [followRow] = userId
      ? await db
          .select()
          .from(pageFollows)
          .where(and(eq(pageFollows.pageId, page.id), eq(pageFollows.userId, userId)))
          .limit(1)
      : [];

    const pagePosts = await db
      .select()
      .from(posts)
      .where(
        and(
          eq(posts.pageId, page.id),
          eq(posts.postType, 'normal'),
          eq(posts.moderationStatus, 'PUBLISHED'),
        ),
      )
      .orderBy(desc(posts.createdAt))
      .limit(40);

    const viewerCtx: ViewerContext = {
      userId,
      joinedWorldIds: new Set(),
      isPlatformModerator:
        req.dbUser?.platformRole === 'ADMIN' || req.dbUser?.platformRole === 'MODERATOR',
      hasActiveSession: Boolean(userId),
    };
    const enrichedPagePosts = await attachSharedPosts(pagePosts, viewerCtx);

    res.json({
      success: true,
      data: {
        page: {
          ...page,
          permalinkChangedAt: page.permalinkChangedAt
            ? page.permalinkChangedAt.toISOString()
            : null,
          createdAt: page.createdAt.toISOString(),
          updatedAt: page.updatedAt.toISOString(),
          isFollowing: Boolean(followRow),
          isOwner: Boolean(userId && page.ownerUserId === userId),
          cooldown: getPermalinkCooldownStatus(page.permalinkChangedAt),
        },
        posts: enrichedPagePosts,
      },
    });
  } catch (err) {
    console.error('Get page detail error:', err);
    res.status(500).json({ success: false, error: 'Failed to load page.' });
  }
});

const createPageSchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z.string().trim().max(60).optional(),
  category: z.string().trim().min(2).max(60).default('Community Initiative'),
  description: z.string().trim().max(800).default(''),
  avatarUrl: z.string().max(600000).optional(),
  coverUrl: z.string().max(750000).optional(),
  website: z.string().max(240).optional().default(''),
  location: z.string().max(120).optional().default('Global'),
  contactEmail: z.string().max(140).optional().default(''),
});

communitiesPagesRouter.post('/pages', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = createPageSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }

    const baseSlug = parsed.data.slug
      ? parsed.data.slug
      : normalizePermalinkInput(parsed.data.name) || `page-${Date.now()}`;
    const valid = validatePermalink(baseSlug);
    if (!valid.ok) {
      return res.status(400).json({ success: false, error: valid.error });
    }

    const [conflict] = await db
      .select({ id: pages.id })
      .from(pages)
      .where(eq(pages.slug, valid.slug))
      .limit(1);
    if (conflict) {
      return res.status(409).json({
        success: false,
        error: `Page permalink "/page/${valid.slug}" is already taken.`,
      });
    }

    const [created] = await db
      .insert(pages)
      .values({
        ownerUserId: req.dbUser!.id,
        slug: valid.slug,
        name: parsed.data.name,
        category: parsed.data.category,
        description: parsed.data.description,
        avatarUrl: parsed.data.avatarUrl || '/src/assets/images/world_craft_commons_1794686312395.jpg',
        coverUrl: parsed.data.coverUrl || '/src/assets/images/profile_cover_delta_1794694177945.jpg',
        website: parsed.data.website,
        location: parsed.data.location || 'Global',
        contactEmail: parsed.data.contactEmail,
        followerCount: 1,
      })
      .returning();

    res.status(201).json({
      success: true,
      data: {
        ...created,
        isFollowing: false,
        isOwner: true,
        cooldown: getPermalinkCooldownStatus(created.permalinkChangedAt),
      },
    });
  } catch (err) {
    console.error('Create page error:', err);
    res.status(500).json({ success: false, error: 'Failed to create page.' });
  }
});

communitiesPagesRouter.patch('/pages/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const pageId = Number(req.params.id);
    const [existing] = await db.select().from(pages).where(eq(pages.id, pageId)).limit(1);
    if (!existing) return res.status(404).json({ success: false, error: 'Page not found.' });
    if (existing.ownerUserId !== req.dbUser!.id) {
      return res.status(403).json({ success: false, error: 'Only the page owner can edit this page.' });
    }

    const updates: Partial<typeof pages.$inferInsert> = { updatedAt: new Date() };
    if (typeof req.body.name === 'string' && req.body.name.trim().length >= 2) {
      updates.name = req.body.name.trim().slice(0, 80);
    }
    if (typeof req.body.category === 'string' && req.body.category.trim()) {
      updates.category = req.body.category.trim().slice(0, 60);
    }
    if (typeof req.body.description === 'string') {
      updates.description = req.body.description.trim().slice(0, 800);
    }
    if (typeof req.body.avatarUrl === 'string') updates.avatarUrl = req.body.avatarUrl;
    if (typeof req.body.coverUrl === 'string') updates.coverUrl = req.body.coverUrl;
    if (typeof req.body.website === 'string') updates.website = req.body.website.trim().slice(0, 240);
    if (typeof req.body.location === 'string') updates.location = req.body.location.trim().slice(0, 120);
    if (typeof req.body.contactEmail === 'string') {
      updates.contactEmail = req.body.contactEmail.trim().slice(0, 140);
    }

    const [updated] = await db.update(pages).set(updates).where(eq(pages.id, pageId)).returning();
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Update page error:', err);
    res.status(500).json({ success: false, error: 'Failed to update page.' });
  }
});

communitiesPagesRouter.patch(
  '/pages/:id/permalink',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const pageId = Number(req.params.id);
      const [existing] = await db.select().from(pages).where(eq(pages.id, pageId)).limit(1);
      if (!existing) return res.status(404).json({ success: false, error: 'Page not found.' });
      if (existing.ownerUserId !== req.dbUser!.id) {
        return res
          .status(403)
          .json({ success: false, error: 'Only the page owner can change the page permalink.' });
      }

      const valid = validatePermalink(String(req.body.permalink ?? req.body.slug ?? ''));
      if (!valid.ok) {
        return res.status(400).json({ success: false, error: valid.error });
      }

      if (existing.slug === valid.slug) {
        return res.json({
          success: true,
          data: {
            slug: existing.slug,
            cooldown: getPermalinkCooldownStatus(existing.permalinkChangedAt),
          },
        });
      }

      const cooldown = getPermalinkCooldownStatus(existing.permalinkChangedAt);
      if (!cooldown.canEdit) {
        return res.status(429).json({
          success: false,
          error: `Page permalink can only be edited once every 60 days. Try again in ${cooldown.daysRemaining} day(s) (${cooldown.nextEditableAt?.slice(0, 10)}).`,
          cooldown,
        });
      }

      const [conflict] = await db
        .select({ id: pages.id })
        .from(pages)
        .where(and(eq(pages.slug, valid.slug), ne(pages.id, pageId)))
        .limit(1);
      if (conflict) {
        return res.status(409).json({
          success: false,
          error: `Page permalink "/page/${valid.slug}" is already taken.`,
        });
      }

      const now = new Date();
      const [updated] = await db
        .update(pages)
        .set({ slug: valid.slug, permalinkChangedAt: now, updatedAt: now })
        .where(eq(pages.id, pageId))
        .returning();

      res.json({
        success: true,
        data: {
          slug: updated.slug,
          permalinkChangedAt: updated.permalinkChangedAt?.toISOString() ?? null,
          cooldown: getPermalinkCooldownStatus(updated.permalinkChangedAt),
        },
      });
    } catch (err) {
      console.error('Update page permalink error:', err);
      res.status(500).json({ success: false, error: 'Failed to update page permalink.' });
    }
  },
);

communitiesPagesRouter.post('/pages/:id/follow', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const pageId = Number(req.params.id);
    const selfId = req.dbUser!.id;
    const [existing] = await db
      .select()
      .from(pageFollows)
      .where(and(eq(pageFollows.pageId, pageId), eq(pageFollows.userId, selfId)))
      .limit(1);

    if (existing) {
      await db.delete(pageFollows).where(eq(pageFollows.id, existing.id));
      await db
        .update(pages)
        .set({ followerCount: sql`GREATEST(1, ${pages.followerCount} - 1)` })
        .where(eq(pages.id, pageId));
      return res.json({ success: true, data: { isFollowing: false } });
    }

    await db.insert(pageFollows).values({ pageId, userId: selfId });
    await db
      .update(pages)
      .set({ followerCount: sql`${pages.followerCount} + 1` })
      .where(eq(pages.id, pageId));

    res.json({ success: true, data: { isFollowing: true } });
  } catch (err) {
    console.error('Toggle page follow error:', err);
    res.status(500).json({ success: false, error: 'Failed to update page follow.' });
  }
});

communitiesPagesRouter.post('/pages/:id/posts', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const pageId = Number(req.params.id);
    const [page] = await db.select().from(pages).where(eq(pages.id, pageId)).limit(1);
    if (!page) return res.status(404).json({ success: false, error: 'Page not found.' });
    if (page.ownerUserId !== req.dbUser!.id) {
      return res.status(403).json({ success: false, error: 'Only the page owner can publish as this page.' });
    }

    const body = String(req.body.body ?? '').trim();
    if (!body) return res.status(400).json({ success: false, error: 'Post content cannot be empty.' });

    const [created] = await db
      .insert(posts)
      .values({
        authorUserId: req.dbUser!.id,
        actorType: 'PERSONAL',
        actorId: page.id,
        actorDisplayName: page.name,
        pageId: page.id,
        postType: 'normal',
        normalFormat: Array.isArray(req.body.mediaUrls) && req.body.mediaUrls.length > 0 ? 'photo' : 'status',
        kind: 'NORMAL',
        sourceLocale: req.body.sourceLocale === 'bn' ? 'bn' : 'en',
        body,
        mediaUrls: Array.isArray(req.body.mediaUrls) ? req.body.mediaUrls : [],
        visibility: 'PUBLIC',
      })
      .returning();

    broadcastEcosystemEvent('post:created', created);
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    console.error('Publish page post error:', err);
    res.status(500).json({ success: false, error: 'Failed to publish page post.' });
  }
});

// ---------------------------------------------------------------------------
// 4. UNIVERSAL PERMALINK RESOLVER (/u/:slug, /community/:slug, /page/:slug)
// ---------------------------------------------------------------------------
communitiesPagesRouter.get('/permalinks/resolve', async (req, res: Response) => {
  try {
    const type = String(req.query.type || '').toLowerCase();
    const slug = String(req.query.slug || '').trim().toLowerCase();
    if (!slug) return res.status(400).json({ success: false, error: 'Missing permalink slug.' });

    if (type === 'profile') {
      const cleanUsername = slug.replace(/^@+/, '');
      const [profile] = await db
        .select()
        .from(personalProfiles)
        .where(sql`lower(${personalProfiles.handle}) = ${cleanUsername}`)
        .limit(1);
      if (!profile) return res.status(404).json({ success: false, error: 'User profile not found.' });
      return res.json({
        success: true,
        data: { type: 'profile', actorType: 'PERSONAL', actorId: profile.id, slug: profile.handle },
      });
    }

    if (type === 'community') {
      const [community] = await db.select().from(worlds).where(eq(worlds.slug, slug)).limit(1);
      if (!community) {
        return res.status(404).json({ success: false, error: 'Community permalink not found.' });
      }
      return res.json({
        success: true,
        data: { type: 'community', id: community.id, slug: community.slug },
      });
    }

    if (type === 'page') {
      const [page] = await db.select().from(pages).where(eq(pages.slug, slug)).limit(1);
      if (!page) return res.status(404).json({ success: false, error: 'Page permalink not found.' });
      return res.json({
        success: true,
        data: { type: 'page', id: page.id, slug: page.slug },
      });
    }

    return res.status(400).json({ success: false, error: 'Unsupported permalink type.' });
  } catch (err) {
    console.error('Resolve permalink error:', err);
    res.status(500).json({ success: false, error: 'Failed to resolve permalink.' });
  }
});
