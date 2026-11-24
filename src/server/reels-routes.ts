import express, { Router, Response } from 'express';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { db } from '../db/index.ts';
import {
  businesses,
  personalProfiles,
  posts,
  professionalProfiles,
  profileFollows,
  reelCommentReactions,
  reelComments,
  reelReactions,
  reelSaves,
  reels,
  userConnections,
  userSafetyControls,
  users,
} from '../db/schema.ts';
import { AuthRequest, optionalAuth, requireAuth } from '../middleware/auth.ts';
import { ensureSeeded } from '../db/seed.ts';

export const reelsRouter = Router();

const REEL_UPLOAD_DIR = path.resolve(process.cwd(), 'uploads', 'reels');

const ALLOWED_VIDEO_MIMES = new Map<string, string>([
  ['video/mp4', 'mp4'],
  ['video/webm', 'webm'],
  ['video/quicktime', 'mov'],
  ['video/x-m4v', 'm4v'],
]);

const ALLOWED_IMAGE_MIMES = new Map<string, string>([
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

const REEL_REACTION_KEYS = ['like', 'love', 'care', 'haha', 'wow', 'sad', 'angry'] as const;
type ReelReactionKey = (typeof REEL_REACTION_KEYS)[number];

function sumReactions(counts: Record<string, number | undefined> | null | undefined): number {
  if (!counts) return 0;
  return REEL_REACTION_KEYS.reduce((acc, k) => acc + Math.max(0, Number(counts[k] ?? 0)), 0);
}

function emptyReactions() {
  return { like: 0, love: 0, care: 0, haha: 0, wow: 0, sad: 0, angry: 0 };
}

function normalizeMediaUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('/uploads/') ||
    trimmed.startsWith('/reels/') ||
    trimmed.startsWith('/src/assets/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/')
  ) {
    return trimmed;
  }
  return '';
}

function extractHashtags(caption: string, explicit?: string[]): string[] {
  const tags = new Set<string>();
  const matches = caption.match(/#[\p{L}\p{N}_]{1,40}/gu) ?? [];
  for (const m of matches) {
    tags.add(m);
  }
  if (Array.isArray(explicit)) {
    for (const raw of explicit) {
      const clean = raw.trim().replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '');
      if (clean) tags.add(`#${clean.slice(0, 40)}`);
    }
  }
  return Array.from(tags).slice(0, 12);
}

interface CursorToken {
  offset: number;
  snapshotMs: number;
}

function encodeCursor(offset: number, snapshotMs: number): string {
  return Buffer.from(JSON.stringify({ offset, snapshotMs }), 'utf8').toString('base64url');
}

function decodeCursor(raw: string | undefined): CursorToken {
  if (!raw) return { offset: 0, snapshotMs: Date.now() };
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<CursorToken>;
    const offset = Number.isFinite(parsed.offset) && (parsed.offset ?? 0) >= 0 ? Number(parsed.offset) : 0;
    const snapshotMs =
      Number.isFinite(parsed.snapshotMs) && (parsed.snapshotMs ?? 0) > 0
        ? Number(parsed.snapshotMs)
        : Date.now();
    return { offset, snapshotMs };
  } catch {
    return { offset: 0, snapshotMs: Date.now() };
  }
}

async function resolveActorForReel(
  userId: number,
  _requestedType?: string,
  _requestedId?: number,
): Promise<{ actorType: 'PERSONAL' | 'PROFESSIONAL' | 'BUSINESS'; actorId: number; displayName: string }> {
  const [personal] = await db
    .select()
    .from(personalProfiles)
    .where(eq(personalProfiles.userId, userId))
    .limit(1);

  if (personal) {
    return { actorType: 'PERSONAL', actorId: personal.id, displayName: personal.displayName };
  }

  const [userRow] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return {
    actorType: 'PERSONAL',
    actorId: userId,
    displayName: userRow?.displayName || 'SOMAJ Member',
  };
}

async function getViewerSafetyAndNetwork(viewerUserId: number | null) {
  const excludedUserIds = new Set<number>();
  const connectedUserIds = new Set<number>();
  if (!viewerUserId) {
    return { excludedUserIds, connectedUserIds };
  }

  const [safetyRows, connRows] = await Promise.all([
    db
      .select()
      .from(userSafetyControls)
      .where(
        sql`${userSafetyControls.ownerUserId} = ${viewerUserId} OR (${userSafetyControls.targetUserId} = ${viewerUserId} AND ${userSafetyControls.relationType} = 'BLOCKED')`,
      ),
    db
      .select()
      .from(userConnections)
      .where(
        and(
          eq(userConnections.status, 'ACCEPTED'),
          sql`(${userConnections.requesterUserId} = ${viewerUserId} OR ${userConnections.addresseeUserId} = ${viewerUserId})`,
        ),
      ),
  ]);

  for (const row of safetyRows) {
    if (row.ownerUserId === viewerUserId) {
      excludedUserIds.add(row.targetUserId);
    } else if (row.targetUserId === viewerUserId && row.relationType === 'BLOCKED') {
      excludedUserIds.add(row.ownerUserId);
    }
  }

  for (const c of connRows) {
    connectedUserIds.add(c.requesterUserId === viewerUserId ? c.addresseeUserId : c.requesterUserId);
  }

  return { excludedUserIds, connectedUserIds };
}

function canViewerAccessReel(
  reel: typeof reels.$inferSelect,
  viewerUserId: number | null,
  excludedUserIds: Set<number>,
  connectedUserIds: Set<number>,
): boolean {
  if (reel.status !== 'PUBLISHED') return false;
  if (viewerUserId !== null && excludedUserIds.has(reel.authorUserId)) return false;
  const vis = reel.visibility || 'PUBLIC';
  if (vis === 'ONLY_ME') {
    return viewerUserId !== null && reel.authorUserId === viewerUserId;
  }
  if (vis === 'CONNECTIONS') {
    return (
      viewerUserId !== null &&
      (reel.authorUserId === viewerUserId || connectedUserIds.has(reel.authorUserId))
    );
  }
  return true;
}

async function getFollowedAuthorUserIds(viewerUserId: number): Promise<Set<number>> {
  const followedUserIds = new Set<number>();
  const followRows = await db
    .select({
      targetActorType: profileFollows.targetActorType,
      targetActorId: profileFollows.targetActorId,
    })
    .from(profileFollows)
    .where(eq(profileFollows.followerUserId, viewerUserId));

  const personalIds = followRows
    .filter((f) => f.targetActorType === 'PERSONAL')
    .map((f) => f.targetActorId);
  const proIds = followRows
    .filter((f) => f.targetActorType === 'PROFESSIONAL')
    .map((f) => f.targetActorId);
  const bizIds = followRows
    .filter((f) => f.targetActorType === 'BUSINESS')
    .map((f) => f.targetActorId);

  if (personalIds.length > 0) {
    const rows = await db
      .select({ userId: personalProfiles.userId })
      .from(personalProfiles)
      .where(inArray(personalProfiles.id, personalIds));
    for (const r of rows) followedUserIds.add(r.userId);
  }
  if (proIds.length > 0) {
    const rows = await db
      .select({ userId: professionalProfiles.userId })
      .from(professionalProfiles)
      .where(inArray(professionalProfiles.id, proIds));
    for (const r of rows) followedUserIds.add(r.userId);
  }
  if (bizIds.length > 0) {
    const rows = await db
      .select({ userId: businesses.ownerUserId })
      .from(businesses)
      .where(inArray(businesses.id, bizIds));
    for (const r of rows) followedUserIds.add(r.userId);
  }

  const connRows = await db
    .select()
    .from(userConnections)
    .where(
      and(
        eq(userConnections.status, 'ACCEPTED'),
        sql`(${userConnections.requesterUserId} = ${viewerUserId} OR ${userConnections.addresseeUserId} = ${viewerUserId})`,
      ),
    );
  for (const c of connRows) {
    followedUserIds.add(c.requesterUserId === viewerUserId ? c.addresseeUserId : c.requesterUserId);
  }

  return followedUserIds;
}

async function enrichReels(
  rows: Array<typeof reels.$inferSelect>,
  viewerUserId: number | null,
) {
  if (rows.length === 0) return [];

  const authorUserIds = Array.from(new Set(rows.map((r) => r.authorUserId)));
  const reelIds = rows.map((r) => r.id);

  const profileRows = await db
    .select({
      userId: personalProfiles.userId,
      avatarUrl: personalProfiles.avatarUrl,
      handle: personalProfiles.handle,
      verified: personalProfiles.verified,
    })
    .from(personalProfiles)
    .where(inArray(personalProfiles.userId, authorUserIds));
  const profileMap = new Map(profileRows.map((p) => [p.userId, p]));

  const myReactionMap = new Map<number, string>();
  const mySavedSet = new Set<number>();
  let followedUsers = new Set<number>();

  if (viewerUserId) {
    const [reactRows, saveRows, fUsers] = await Promise.all([
      db
        .select({ reelId: reelReactions.reelId, reactionType: reelReactions.reactionType })
        .from(reelReactions)
        .where(and(eq(reelReactions.userId, viewerUserId), inArray(reelReactions.reelId, reelIds))),
      db
        .select({ reelId: reelSaves.reelId })
        .from(reelSaves)
        .where(and(eq(reelSaves.userId, viewerUserId), inArray(reelSaves.reelId, reelIds))),
      getFollowedAuthorUserIds(viewerUserId),
    ]);
    for (const r of reactRows) myReactionMap.set(r.reelId, r.reactionType);
    for (const s of saveRows) mySavedSet.add(s.reelId);
    followedUsers = fUsers;
  }

  return rows.map((r) => {
    const prof = profileMap.get(r.authorUserId);
    const counts = r.reactionCounts ?? emptyReactions();
    const hashtags =
      Array.isArray(r.hashtags) && r.hashtags.length > 0
        ? r.hashtags
        : extractHashtags(r.caption);

    return {
      id: r.id,
      authorUserId: r.authorUserId,
      actorType: r.actorType as 'PERSONAL' | 'PROFESSIONAL' | 'BUSINESS',
      actorId: r.actorId,
      actorDisplayName: r.actorDisplayName,
      authorAvatarUrl: prof?.avatarUrl ?? '',
      authorHandle: prof?.handle ?? '',
      authorVerified: Boolean(prof?.verified),
      caption: r.caption,
      hashtags,
      category: r.category,
      audioTrack: r.audioTrack,
      mediaType: (r.mediaType === 'PHOTO_REEL' ? 'PHOTO_REEL' : 'VIDEO') as 'VIDEO' | 'PHOTO_REEL',
      videoUrl: r.videoUrl,
      thumbnailUrl: r.thumbnailUrl,
      durationSec: r.durationSec,
      visibility: (r.visibility === 'CONNECTIONS' || r.visibility === 'ONLY_ME'
        ? r.visibility
        : 'PUBLIC') as 'PUBLIC' | 'CONNECTIONS' | 'ONLY_ME',
      reactionCounts: counts,
      totalReactions: sumReactions(counts),
      myReaction: (myReactionMap.get(r.id) as ReelReactionKey | undefined) ?? null,
      commentCount: r.commentCount,
      shareCount: r.shareCount,
      viewCount: r.viewCount,
      isPromoted: r.isPromoted,
      isSaved: mySavedSet.has(r.id),
      isFollowingAuthor: followedUsers.has(r.authorUserId),
      isOwn: viewerUserId !== null && r.authorUserId === viewerUserId,
      createdAt: r.createdAt.toISOString(),
    };
  });
}

// 1. Upload vertical video / reel thumbnail to local /uploads/reels/
reelsRouter.post(
  '/reels/upload',
  express.raw({ type: 'application/octet-stream', limit: '32mb' }),
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const rawBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (rawBuffer.length === 0) {
        return res.status(400).json({ success: false, error: 'Empty upload payload.' });
      }
      if (rawBuffer.length > 32 * 1024 * 1024) {
        return res.status(400).json({ success: false, error: 'Reel file exceeds 32MB limit.' });
      }

      const mimeType = String(req.headers['x-mime-type'] || 'application/octet-stream')
        .split(';')[0]
        .trim()
        .toLowerCase();

      const videoExt = ALLOWED_VIDEO_MIMES.get(mimeType);
      const imageExt = ALLOWED_IMAGE_MIMES.get(mimeType);
      if (!videoExt && !imageExt) {
        return res.status(400).json({
          success: false,
          error: 'Unsupported reel media format. Upload MP4, WebM, MOV, JPG, PNG, or WEBP.',
        });
      }

      await fs.mkdir(REEL_UPLOAD_DIR, { recursive: true });
      const ext = videoExt || imageExt || 'bin';
      const storageKey = `${Date.now()}-${crypto.randomUUID()}.${ext}`;
      const diskPath = path.join(REEL_UPLOAD_DIR, storageKey);
      await fs.writeFile(diskPath, rawBuffer);

      return res.status(201).json({
        success: true,
        data: {
          url: `/uploads/reels/${storageKey}`,
          mediaType: videoExt ? 'VIDEO' : 'PHOTO_REEL',
          mimeType,
          sizeBytes: rawBuffer.length,
        },
      });
    } catch (err) {
      console.error('Reel upload error:', err);
      return res.status(500).json({ success: false, error: 'Failed to store reel media.' });
    }
  },
);

// 2. Get Reels feed with Cursor Pagination + Privacy/Safety Filtering
reelsRouter.get('/reels', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const viewerId = req.dbUser?.id ?? null;
    const tab = String(req.query.tab || 'for_you');
    const category = String(req.query.category || 'ALL').trim();
    const hashtag = String(req.query.hashtag || '').trim().toLowerCase();
    const q = String(req.query.q || '').trim().toLowerCase();
    const limit = Math.min(30, Math.max(1, Number(req.query.limit || 6)));
    const rawCursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
    const { offset, snapshotMs } = decodeCursor(rawCursor);

    const [{ excludedUserIds, connectedUserIds }, allRows] = await Promise.all([
      getViewerSafetyAndNetwork(viewerId),
      db
        .select()
        .from(reels)
        .where(eq(reels.status, 'PUBLISHED'))
        .orderBy(desc(reels.createdAt), desc(reels.id)),
    ]);

    // Enforce visibility, safety blocks, and cursor snapshot stability
    const accessibleRows = allRows.filter((r) => {
      if (rawCursor && r.createdAt.getTime() > snapshotMs) return false;
      return canViewerAccessReel(r, viewerId, excludedUserIds, connectedUserIds);
    });

    let enriched = await enrichReels(accessibleRows, viewerId);

    if (category && category !== 'ALL') {
      enriched = enriched.filter((r) => r.category.toLowerCase() === category.toLowerCase());
    }

    if (hashtag) {
      const normalizedTag = hashtag.startsWith('#') ? hashtag : `#${hashtag}`;
      enriched = enriched.filter(
        (r) =>
          r.hashtags.some((h) => h.toLowerCase() === normalizedTag) ||
          r.caption.toLowerCase().includes(normalizedTag),
      );
    }

    if (q) {
      enriched = enriched.filter(
        (r) =>
          r.caption.toLowerCase().includes(q) ||
          r.actorDisplayName.toLowerCase().includes(q) ||
          r.audioTrack.toLowerCase().includes(q) ||
          r.category.toLowerCase().includes(q) ||
          r.hashtags.some((h) => h.toLowerCase().includes(q)),
      );
    }

    if (tab === 'following') {
      if (!viewerId) {
        return res.json({ success: true, data: { reels: [], nextCursor: null, hasMore: false } });
      }
      enriched = enriched.filter((r) => r.isFollowingAuthor || r.isOwn);
    } else if (tab === 'saved') {
      if (!viewerId) {
        return res.json({ success: true, data: { reels: [], nextCursor: null, hasMore: false } });
      }
      enriched = enriched.filter((r) => r.isSaved);
    } else if (tab === 'my_reels') {
      if (!viewerId) {
        return res.json({ success: true, data: { reels: [], nextCursor: null, hasMore: false } });
      }
      enriched = enriched.filter((r) => r.isOwn);
    } else if (tab === 'trending') {
      enriched = [...enriched].sort((a, b) => {
        const scoreA = a.viewCount + a.totalReactions * 12 + a.commentCount * 20 + a.shareCount * 30;
        const scoreB = b.viewCount + b.totalReactions * 12 + b.commentCount * 20 + b.shareCount * 30;
        if (scoreB !== scoreA) return scoreB - scoreA;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
    } else {
      // 'for_you': chronological feed prioritizing followed creators first, deterministic ordering
      enriched = [...enriched].sort((a, b) => {
        const tDiff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        if (a.isFollowingAuthor !== b.isFollowingAuthor) {
          return a.isFollowingAuthor ? -1 : 1;
        }
        return tDiff !== 0 ? tDiff : b.id - a.id;
      });
    }

    const page = enriched.slice(offset, offset + limit);
    const hasMore = offset + limit < enriched.length;
    const nextCursor = hasMore ? encodeCursor(offset + page.length, snapshotMs) : null;

    return res.json({
      success: true,
      data: {
        reels: page,
        nextCursor,
        hasMore,
      },
    });
  } catch (err) {
    console.error('Get reels error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load reels.' });
  }
});

// 2b. Get Single Reel by ID (Direct URL access with visibility & safety enforcement)
reelsRouter.get('/reels/:id', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const reelId = Number(req.params.id);
    if (!Number.isFinite(reelId) || reelId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid reel id.' });
    }
    const viewerId = req.dbUser?.id ?? null;
    const [{ excludedUserIds, connectedUserIds }, [reelRow]] = await Promise.all([
      getViewerSafetyAndNetwork(viewerId),
      db.select().from(reels).where(eq(reels.id, reelId)).limit(1),
    ]);

    if (!reelRow || reelRow.status !== 'PUBLISHED') {
      return res.status(404).json({ success: false, error: 'Reel not found or removed.' });
    }

    if (!canViewerAccessReel(reelRow, viewerId, excludedUserIds, connectedUserIds)) {
      return res.status(403).json({
        success: false,
        error: 'You do not have permission to view this Reel.',
      });
    }

    const [enriched] = await enrichReels([reelRow], viewerId);
    return res.json({ success: true, data: { reel: enriched } });
  } catch (err) {
    console.error('Get single reel error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load reel.' });
  }
});

// 3. Create Reel (with audience visibility, hashtags, video/thumbnail validation)
const createReelSchema = z.object({
  caption: z.string().trim().max(1200).default(''),
  hashtags: z.array(z.string().trim().max(42)).max(12).optional(),
  category: z.string().trim().min(1).max(40).default('Lifestyle'),
  audioTrack: z.string().trim().max(120).default('Original Audio'),
  mediaType: z.enum(['VIDEO', 'PHOTO_REEL']).default('VIDEO'),
  videoUrl: z.string().trim().max(2048).default(''),
  thumbnailUrl: z.string().trim().max(2048).default(''),
  durationSec: z.number().int().min(1).max(180).default(15),
  visibility: z.enum(['PUBLIC', 'CONNECTIONS', 'ONLY_ME']).default('PUBLIC'),
  actorType: z.enum(['PERSONAL', 'PROFESSIONAL', 'BUSINESS']).optional(),
  actorId: z.number().int().optional(),
});

reelsRouter.post('/reels', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = createReelSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid reel payload.',
      });
    }

    const cleanVideo = normalizeMediaUrl(parsed.data.videoUrl);
    const cleanThumb = normalizeMediaUrl(parsed.data.thumbnailUrl);

    if (!cleanVideo && !cleanThumb) {
      return res.status(400).json({
        success: false,
        error: 'Upload a vertical video or select a valid media source.',
      });
    }

    const mediaType: 'VIDEO' | 'PHOTO_REEL' = cleanVideo ? 'VIDEO' : 'PHOTO_REEL';
    const hashtags = extractHashtags(parsed.data.caption, parsed.data.hashtags);
    const actor = await resolveActorForReel(
      req.dbUser!.id,
      parsed.data.actorType,
      parsed.data.actorId,
    );

    const [created] = await db
      .insert(reels)
      .values({
        authorUserId: req.dbUser!.id,
        actorType: actor.actorType,
        actorId: actor.actorId,
        actorDisplayName: actor.displayName,
        caption: parsed.data.caption,
        hashtags,
        category: parsed.data.category,
        audioTrack: parsed.data.audioTrack || 'Original Audio',
        mediaType,
        videoUrl: cleanVideo,
        thumbnailUrl: cleanThumb,
        durationSec: parsed.data.durationSec,
        visibility: parsed.data.visibility,
      })
      .returning();

    const [enriched] = await enrichReels([created], req.dbUser!.id);
    return res.status(201).json({ success: true, data: { reel: enriched } });
  } catch (err) {
    console.error('Create reel error:', err);
    return res.status(500).json({ success: false, error: 'Failed to create reel.' });
  }
});

// 4. Increment Reel view count
reelsRouter.post('/reels/:id/view', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const reelId = Number(req.params.id);
    if (!Number.isFinite(reelId)) {
      return res.status(400).json({ success: false, error: 'Invalid reel id.' });
    }
    const [updated] = await db
      .update(reels)
      .set({ viewCount: sql`${reels.viewCount} + 1` })
      .where(and(eq(reels.id, reelId), eq(reels.status, 'PUBLISHED')))
      .returning({ id: reels.id, viewCount: reels.viewCount });

    if (!updated) {
      return res.status(404).json({ success: false, error: 'Reel not found.' });
    }
    return res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Reel view error:', err);
    return res.status(500).json({ success: false, error: 'Failed to record view.' });
  }
});

// 5. React to Reel (like | love | care | haha | wow | sad | angry — one per user)
const reactSchema = z.object({
  reactionType: z.enum(REEL_REACTION_KEYS).default('like'),
});

reelsRouter.post('/reels/:id/react', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const reelId = Number(req.params.id);
    const parsed = reactSchema.safeParse(req.body ?? {});
    if (!Number.isFinite(reelId) || !parsed.success) {
      return res.status(400).json({ success: false, error: 'Invalid reaction request.' });
    }

    const userId = req.dbUser!.id;
    const [{ excludedUserIds, connectedUserIds }, [reel]] = await Promise.all([
      getViewerSafetyAndNetwork(userId),
      db.select().from(reels).where(eq(reels.id, reelId)).limit(1),
    ]);

    if (!reel || !canViewerAccessReel(reel, userId, excludedUserIds, connectedUserIds)) {
      return res.status(404).json({ success: false, error: 'Reel not found or restricted.' });
    }

    const nextReaction = parsed.data.reactionType;
    const [existing] = await db
      .select()
      .from(reelReactions)
      .where(and(eq(reelReactions.reelId, reelId), eq(reelReactions.userId, userId)))
      .limit(1);

    const counts: Record<ReelReactionKey, number> = {
      like: reel.reactionCounts?.like ?? 0,
      love: reel.reactionCounts?.love ?? 0,
      care: reel.reactionCounts?.care ?? 0,
      haha: reel.reactionCounts?.haha ?? 0,
      wow: reel.reactionCounts?.wow ?? 0,
      sad: reel.reactionCounts?.sad ?? 0,
      angry: reel.reactionCounts?.angry ?? 0,
    };

    if (existing) {
      const prevType = (REEL_REACTION_KEYS.includes(existing.reactionType as ReelReactionKey)
        ? existing.reactionType
        : 'like') as ReelReactionKey;

      if (prevType === nextReaction) {
        await db.delete(reelReactions).where(eq(reelReactions.id, existing.id));
        counts[prevType] = Math.max(0, counts[prevType] - 1);
      } else {
        await db
          .update(reelReactions)
          .set({ reactionType: nextReaction })
          .where(eq(reelReactions.id, existing.id));
        counts[prevType] = Math.max(0, counts[prevType] - 1);
        counts[nextReaction] = counts[nextReaction] + 1;
      }
    } else {
      await db.insert(reelReactions).values({
        reelId,
        userId,
        reactionType: nextReaction,
      });
      counts[nextReaction] = counts[nextReaction] + 1;
    }

    const [updated] = await db
      .update(reels)
      .set({ reactionCounts: counts })
      .where(eq(reels.id, reelId))
      .returning();

    const [enriched] = await enrichReels([updated], userId);
    return res.json({ success: true, data: { reel: enriched } });
  } catch (err) {
    console.error('Reel react error:', err);
    return res.status(500).json({ success: false, error: 'Failed to react to reel.' });
  }
});

// Helper to enrich comments with nested replies and reactions
async function buildEnrichedReelComments(
  reelId: number,
  reelAuthorUserId: number,
  viewerId: number | null,
  excludedUserIds: Set<number>,
) {
  const rows = await db
    .select()
    .from(reelComments)
    .where(eq(reelComments.reelId, reelId))
    .orderBy(asc(reelComments.createdAt), asc(reelComments.id));

  const visibleRows = rows.filter(
    (c) => viewerId === null || !excludedUserIds.has(c.authorUserId),
  );
  if (visibleRows.length === 0) return [];

  const userIds = Array.from(new Set(visibleRows.map((r) => r.authorUserId)));
  const commentIds = visibleRows.map((r) => r.id);

  const [profs, myCommentReacts] = await Promise.all([
    db
      .select({
        userId: personalProfiles.userId,
        avatarUrl: personalProfiles.avatarUrl,
        handle: personalProfiles.handle,
        verified: personalProfiles.verified,
      })
      .from(personalProfiles)
      .where(inArray(personalProfiles.userId, userIds)),
    viewerId
      ? db
          .select({
            commentId: reelCommentReactions.commentId,
            reactionType: reelCommentReactions.reactionType,
          })
          .from(reelCommentReactions)
          .where(
            and(
              eq(reelCommentReactions.userId, viewerId),
              inArray(reelCommentReactions.commentId, commentIds),
            ),
          )
      : Promise.resolve([]),
  ]);

  const profMap = new Map(profs.map((p) => [p.userId, p]));
  const myReactMap = new Map(myCommentReacts.map((r) => [r.commentId, r.reactionType]));

  type EnrichedComment = {
    id: number;
    reelId: number;
    parentCommentId: number | null;
    replyToCommentId: number | null;
    replyToAuthorName: string;
    authorUserId: number;
    actorType: 'PERSONAL' | 'PROFESSIONAL' | 'BUSINESS';
    actorId: number;
    authorDisplayName: string;
    authorAvatarUrl: string;
    authorHandle: string;
    authorVerified: boolean;
    isReelAuthor: boolean;
    body: string;
    reactionCounts: ReturnType<typeof emptyReactions>;
    totalReactions: number;
    myReaction: ReelReactionKey | null;
    createdAt: string;
    replies: EnrichedComment[];
  };

  const mapped: EnrichedComment[] = visibleRows.map((c) => {
    const p = profMap.get(c.authorUserId);
    const counts = {
      ...emptyReactions(),
      ...(c.reactionCounts ?? {}),
    };
    return {
      id: c.id,
      reelId: c.reelId,
      parentCommentId: c.parentCommentId ?? null,
      replyToCommentId: c.replyToCommentId ?? null,
      replyToAuthorName: c.replyToAuthorName ?? '',
      authorUserId: c.authorUserId,
      actorType: c.actorType as 'PERSONAL' | 'PROFESSIONAL' | 'BUSINESS',
      actorId: c.actorId,
      authorDisplayName: c.authorDisplayName,
      authorAvatarUrl: p?.avatarUrl ?? '',
      authorHandle: p?.handle ?? '',
      authorVerified: Boolean(p?.verified),
      isReelAuthor: c.authorUserId === reelAuthorUserId,
      body: c.body,
      reactionCounts: counts,
      totalReactions: sumReactions(counts),
      myReaction: (myReactMap.get(c.id) as ReelReactionKey | undefined) ?? null,
      createdAt: c.createdAt.toISOString(),
      replies: [],
    };
  });

  const byId = new Map(mapped.map((c) => [c.id, c]));
  const roots: EnrichedComment[] = [];

  for (const item of mapped) {
    if (item.parentCommentId && byId.has(item.parentCommentId)) {
      byId.get(item.parentCommentId)!.replies.push(item);
    } else {
      roots.push(item);
    }
  }

  // Newest top-level comments first; chronological replies inside each thread
  return roots.reverse();
}

// 6. Get Reel Comments (with replies & reactions)
reelsRouter.get('/reels/:id/comments', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const reelId = Number(req.params.id);
    if (!Number.isFinite(reelId)) {
      return res.status(400).json({ success: false, error: 'Invalid reel id.' });
    }

    const viewerId = req.dbUser?.id ?? null;
    const [{ excludedUserIds, connectedUserIds }, [reel]] = await Promise.all([
      getViewerSafetyAndNetwork(viewerId),
      db.select().from(reels).where(eq(reels.id, reelId)).limit(1),
    ]);

    if (!reel || !canViewerAccessReel(reel, viewerId, excludedUserIds, connectedUserIds)) {
      return res.status(404).json({ success: false, error: 'Reel not found or restricted.' });
    }

    const comments = await buildEnrichedReelComments(
      reelId,
      reel.authorUserId,
      viewerId,
      excludedUserIds,
    );
    return res.json({ success: true, data: { comments } });
  } catch (err) {
    console.error('Reel comments fetch error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load comments.' });
  }
});

// 7. Create Reel Comment or Reply
const commentSchema = z.object({
  body: z.string().trim().min(1).max(800),
  parentCommentId: z.number().int().positive().nullable().optional(),
  replyToCommentId: z.number().int().positive().nullable().optional(),
  replyToAuthorName: z.string().trim().max(120).optional(),
  actorType: z.enum(['PERSONAL', 'PROFESSIONAL', 'BUSINESS']).optional(),
  actorId: z.number().int().optional(),
});

reelsRouter.post('/reels/:id/comments', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const reelId = Number(req.params.id);
    const parsed = commentSchema.safeParse(req.body);
    if (!Number.isFinite(reelId) || !parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.success ? 'Invalid reel id.' : parsed.error.issues[0]?.message || 'Comment cannot be empty.',
      });
    }

    const userId = req.dbUser!.id;
    const [{ excludedUserIds, connectedUserIds }, [reel]] = await Promise.all([
      getViewerSafetyAndNetwork(userId),
      db.select().from(reels).where(eq(reels.id, reelId)).limit(1),
    ]);
    if (!reel || !canViewerAccessReel(reel, userId, excludedUserIds, connectedUserIds)) {
      return res.status(404).json({ success: false, error: 'Reel not found or restricted.' });
    }

    let resolvedParentId: number | null = parsed.data.parentCommentId ?? null;
    const resolvedReplyToId: number | null = parsed.data.replyToCommentId ?? resolvedParentId;
    let resolvedReplyToAuthor = parsed.data.replyToAuthorName ?? '';

    if (resolvedParentId) {
      const [parentRow] = await db
        .select()
        .from(reelComments)
        .where(and(eq(reelComments.id, resolvedParentId), eq(reelComments.reelId, reelId)))
        .limit(1);
      if (!parentRow) {
        return res.status(400).json({ success: false, error: 'Parent comment not found.' });
      }
      // Flatten nesting to 1 reply level (Facebook style)
      resolvedParentId = parentRow.parentCommentId ?? parentRow.id;
      if (!resolvedReplyToAuthor) {
        resolvedReplyToAuthor = parentRow.authorDisplayName;
      }
    }

    const actor = await resolveActorForReel(
      userId,
      parsed.data.actorType,
      parsed.data.actorId,
    );

    const [inserted] = await db
      .insert(reelComments)
      .values({
        reelId,
        parentCommentId: resolvedParentId,
        replyToCommentId: resolvedReplyToId,
        replyToAuthorName: resolvedReplyToAuthor,
        authorUserId: userId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        authorDisplayName: actor.displayName,
        body: parsed.data.body,
      })
      .returning();

    const [updatedReel] = await db
      .update(reels)
      .set({ commentCount: sql`${reels.commentCount} + 1` })
      .where(eq(reels.id, reelId))
      .returning();

    const [prof] = await db
      .select({
        avatarUrl: personalProfiles.avatarUrl,
        handle: personalProfiles.handle,
        verified: personalProfiles.verified,
      })
      .from(personalProfiles)
      .where(eq(personalProfiles.userId, userId))
      .limit(1);

    return res.status(201).json({
      success: true,
      data: {
        comment: {
          id: inserted.id,
          reelId: inserted.reelId,
          parentCommentId: inserted.parentCommentId ?? null,
          replyToCommentId: inserted.replyToCommentId ?? null,
          replyToAuthorName: inserted.replyToAuthorName ?? '',
          authorUserId: inserted.authorUserId,
          actorType: inserted.actorType,
          actorId: inserted.actorId,
          authorDisplayName: inserted.authorDisplayName,
          authorAvatarUrl: prof?.avatarUrl ?? '',
          authorHandle: prof?.handle ?? '',
          authorVerified: Boolean(prof?.verified),
          isReelAuthor: inserted.authorUserId === reel.authorUserId,
          body: inserted.body,
          reactionCounts: emptyReactions(),
          totalReactions: 0,
          myReaction: null,
          createdAt: inserted.createdAt.toISOString(),
          replies: [],
        },
        commentCount: updatedReel.commentCount,
      },
    });
  } catch (err) {
    console.error('Create reel comment error:', err);
    return res.status(500).json({ success: false, error: 'Failed to post comment.' });
  }
});

// 7b. React to a Reel Comment (like | love | care | haha | wow | sad | angry)
reelsRouter.post(
  '/reels/comments/:commentId/react',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const commentId = Number(req.params.commentId);
      const parsed = reactSchema.safeParse(req.body ?? {});
      if (!Number.isFinite(commentId) || !parsed.success) {
        return res.status(400).json({ success: false, error: 'Invalid comment reaction.' });
      }

      const [comment] = await db
        .select()
        .from(reelComments)
        .where(eq(reelComments.id, commentId))
        .limit(1);
      if (!comment) {
        return res.status(404).json({ success: false, error: 'Comment not found.' });
      }

      const userId = req.dbUser!.id;
      const nextReaction = parsed.data.reactionType;
      const [existing] = await db
        .select()
        .from(reelCommentReactions)
        .where(
          and(
            eq(reelCommentReactions.commentId, commentId),
            eq(reelCommentReactions.userId, userId),
          ),
        )
        .limit(1);

      const counts: Record<ReelReactionKey, number> = {
        like: comment.reactionCounts?.like ?? 0,
        love: comment.reactionCounts?.love ?? 0,
        care: comment.reactionCounts?.care ?? 0,
        haha: comment.reactionCounts?.haha ?? 0,
        wow: comment.reactionCounts?.wow ?? 0,
        sad: comment.reactionCounts?.sad ?? 0,
        angry: comment.reactionCounts?.angry ?? 0,
      };

      let finalMyReaction: ReelReactionKey | null = nextReaction;

      if (existing) {
        const prevType = (REEL_REACTION_KEYS.includes(existing.reactionType as ReelReactionKey)
          ? existing.reactionType
          : 'like') as ReelReactionKey;

        if (prevType === nextReaction) {
          await db.delete(reelCommentReactions).where(eq(reelCommentReactions.id, existing.id));
          counts[prevType] = Math.max(0, counts[prevType] - 1);
          finalMyReaction = null;
        } else {
          await db
            .update(reelCommentReactions)
            .set({ reactionType: nextReaction })
            .where(eq(reelCommentReactions.id, existing.id));
          counts[prevType] = Math.max(0, counts[prevType] - 1);
          counts[nextReaction] = counts[nextReaction] + 1;
        }
      } else {
        await db.insert(reelCommentReactions).values({
          commentId,
          userId,
          reactionType: nextReaction,
        });
        counts[nextReaction] = counts[nextReaction] + 1;
      }

      await db
        .update(reelComments)
        .set({ reactionCounts: counts })
        .where(eq(reelComments.id, commentId));

      return res.json({
        success: true,
        data: {
          commentId,
          reactionCounts: counts,
          totalReactions: sumReactions(counts),
          myReaction: finalMyReaction,
        },
      });
    } catch (err) {
      console.error('Reel comment react error:', err);
      return res.status(500).json({ success: false, error: 'Failed to react to comment.' });
    }
  },
);

// 8. Save / Unsave Reel
reelsRouter.post('/reels/:id/save', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const reelId = Number(req.params.id);
    if (!Number.isFinite(reelId)) {
      return res.status(400).json({ success: false, error: 'Invalid reel id.' });
    }

    const userId = req.dbUser!.id;
    const [{ excludedUserIds, connectedUserIds }, [reel]] = await Promise.all([
      getViewerSafetyAndNetwork(userId),
      db.select().from(reels).where(eq(reels.id, reelId)).limit(1),
    ]);
    if (!reel || !canViewerAccessReel(reel, userId, excludedUserIds, connectedUserIds)) {
      return res.status(404).json({ success: false, error: 'Reel not found or restricted.' });
    }

    const [existing] = await db
      .select()
      .from(reelSaves)
      .where(and(eq(reelSaves.reelId, reelId), eq(reelSaves.userId, userId)))
      .limit(1);

    if (existing) {
      await db.delete(reelSaves).where(eq(reelSaves.id, existing.id));
      return res.json({ success: true, data: { isSaved: false } });
    }

    await db.insert(reelSaves).values({ reelId, userId });
    return res.json({ success: true, data: { isSaved: true } });
  } catch (err) {
    console.error('Reel save error:', err);
    return res.status(500).json({ success: false, error: 'Failed to toggle save.' });
  }
});

// 9. Share Reel (Feed, Messenger, Copy Link)
reelsRouter.post('/reels/:id/share', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const reelId = Number(req.params.id);
    if (!Number.isFinite(reelId)) {
      return res.status(400).json({ success: false, error: 'Invalid reel id.' });
    }

    const mode = String(req.body?.mode || (req.body?.shareToFeed ? 'TIMELINE' : 'COPY_LINK'));
    const shareToFeed = mode === 'TIMELINE' || Boolean(req.body?.shareToFeed);
    const visibilityInput = String(req.body?.visibility || 'PUBLIC');
    const feedVisibility: 'PUBLIC' | 'CONNECTIONS' =
      visibilityInput === 'CONNECTIONS' ? 'CONNECTIONS' : 'PUBLIC';

    const userId = req.dbUser!.id;
    const [{ excludedUserIds, connectedUserIds }, [reel]] = await Promise.all([
      getViewerSafetyAndNetwork(userId),
      db.select().from(reels).where(eq(reels.id, reelId)).limit(1),
    ]);

    if (!reel || !canViewerAccessReel(reel, userId, excludedUserIds, connectedUserIds)) {
      return res.status(404).json({ success: false, error: 'Reel not found or restricted.' });
    }

    const [updated] = await db
      .update(reels)
      .set({ shareCount: sql`${reels.shareCount} + 1` })
      .where(eq(reels.id, reelId))
      .returning();

    if (shareToFeed) {
      const actor = await resolveActorForReel(userId);
      const reelNote = String(req.body?.note || '').trim();
      const bodyParts = [
        reelNote,
        `🎬 Shared Reel by ${reel.actorDisplayName}: ${reel.caption}`,
      ].filter(Boolean);

      await db.insert(posts).values({
        authorUserId: userId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        actorDisplayName: actor.displayName,
        postType: 'normal',
        normalFormat: reel.videoUrl ? 'video' : 'photo',
        kind: 'REEL_SHARE',
        sourceLocale: 'bn',
        title: `Reel · ${reel.category}`,
        body: bodyParts.join('\n\n'),
        mediaUrls: reel.thumbnailUrl ? [reel.thumbnailUrl] : [],
        videoUrl: reel.videoUrl,
        visibility: feedVisibility,
      });
    }

    const [enriched] = await enrichReels([updated], userId);
    return res.json({ success: true, data: { reel: enriched, mode } });
  } catch (err) {
    console.error('Reel share error:', err);
    return res.status(500).json({ success: false, error: 'Failed to share reel.' });
  }
});

// 10. Delete Reel
reelsRouter.delete('/reels/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const reelId = Number(req.params.id);
    if (!Number.isFinite(reelId)) {
      return res.status(400).json({ success: false, error: 'Invalid reel id.' });
    }

    const [reel] = await db.select().from(reels).where(eq(reels.id, reelId)).limit(1);
    if (!reel) {
      return res.status(404).json({ success: false, error: 'Reel not found.' });
    }

    const isAdmin = req.dbUser!.platformRole === 'ADMIN';
    if (reel.authorUserId !== req.dbUser!.id && !isAdmin) {
      return res.status(403).json({ success: false, error: 'Not authorized to delete this reel.' });
    }

    await db.delete(reels).where(eq(reels.id, reelId));
    return res.json({ success: true, data: { deletedId: reelId } });
  } catch (err) {
    console.error('Delete reel error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete reel.' });
  }
});
