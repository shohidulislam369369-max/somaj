import { Router, Response } from 'express';
import { and, desc, eq, gte, ilike, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import crypto from 'node:crypto';
import { db } from '../db/index.ts';
import {
  adCampaigns,
  auditLogs,
  businesses,
  contributionLedger,
  conversationMembers,
  conversations,
  courses,
  ideaCollaborationRequests,
  ideas,
  marketplaceCoupons,
  marketplaceListings,
  marketplaceOrders,
  marketplaceReviews,
  marketplaceSavedItems,
  messages,
  moderationReports,
  notifications,
  pageFollows,
  pages,
  personalProfiles,
  postCommentReactions,
  postComments,
  postHides,
  postPollVotes,
  postReactions,
  postSaves,
  postShares,
  posts,
  professionalProfiles,
  profileFollows,
  projectMilestones,
  projects,
  userConnections,
  userSafetyControls,
  userWallets,
  users,
  volunteerOpportunities,
  volunteerSignups,
  walletTransactions,
  worldMembers,
  worlds,
} from '../db/schema.ts';
import { ensureSeeded } from '../db/seed.ts';
import { AuthRequest, ensureProfilesForUser, optionalAuth, requireAuth } from '../middleware/auth.ts';
import { authRateLimiter } from '../middleware/security.ts';
import {
  createSessionToken,
  createTwoFactorChallengeToken,
  hashPassword,
  verifyPassword,
  verifyTwoFactorChallengeToken,
} from '../lib/session-auth.ts';
import { consumeRecoveryCode, verifyTotpCode } from '../lib/totp.ts';
import {
  isValidPhoneNumber,
  looksLikePhoneInput,
  normalizePhoneNumber,
} from '../lib/phone.ts';
import { validateUsername } from '../lib/username.ts';
import { hasPermission } from '../lib/rbac.ts';
import {
  canViewerAccessPost,
  filterPostsForDestination,
  sanitizePostForViewer,
  ViewerContext,
} from '../lib/post-filters.ts';
import {
  canViewProfile,
  filterArrayField,
  filterStringField,
  isPostHiddenBySafety,
  ProfileAccessContext,
  ProfileFieldVisibility,
} from '../lib/profile-privacy.ts';
import { IDEA_CATEGORIES, PROBLEM_CATEGORIES } from '../lib/taxonomy.ts';
import { runPersonalSocialAI, translateWithBridge } from '../lib/gemini.ts';
import {
  broadcastConversationMessage,
  broadcastEcosystemEvent,
  broadcastNotification,
} from './realtime.ts';
import { messengerRouter } from './messenger-routes.ts';
import { communitiesPagesRouter } from './communities-pages-routes.ts';
import { attachSharedPosts, enrichPostsWithAuthorMeta, getViewerHiddenPostIds } from './post-helpers.ts';
import {
  ensureUserSettings,
  ensureUserWallet,
  ensureVerificationSync,
  settingsWalletRouter,
} from './settings-wallet-routes.ts';
import { reelsRouter } from './reels-routes.ts';
import { storiesRouter } from './stories-routes.ts';
import { problemsRouter } from './problems-routes.ts';
import { recordUserSession, securityPaymentRouter } from './security-payment-routes.ts';

async function buildViewerContext(req: AuthRequest): Promise<ViewerContext> {
  if (!req.dbUser) {
    return {
      userId: null,
      joinedWorldIds: new Set<number>(),
      isPlatformModerator: false,
      hasActiveSession: false,
    };
  }
  const worldRows = await db
    .select({ worldId: worldMembers.worldId })
    .from(worldMembers)
    .where(eq(worldMembers.userId, req.dbUser.id));

  return {
    userId: req.dbUser.id,
    joinedWorldIds: new Set(worldRows.map((w) => w.worldId)),
    isPlatformModerator:
      req.dbUser.platformRole === 'ADMIN' || req.dbUser.platformRole === 'MODERATOR',
    hasActiveSession: true,
  };
}

function normalizeVariantList(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim().slice(0, 32);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= 20) break;
  }
  return out;
}

function normalizeColorImages(raw: unknown, allowedColors: string[]): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries = Object.entries(raw as Record<string, unknown>);
  const allowedLookup = new Map(allowedColors.map((c) => [c.toLowerCase(), c]));
  const out: Record<string, string> = {};
  for (const [k, v] of entries) {
    if (typeof v !== 'string') continue;
    const url = v.trim();
    if (!url || url.length > 1500000) continue;
    const cleanKey = k.trim().slice(0, 32);
    if (!cleanKey) continue;
    if (allowedColors.length > 0) {
      const canonical = allowedLookup.get(cleanKey.toLowerCase());
      if (!canonical) continue;
      out[canonical] = url;
    } else {
      out[cleanKey] = url;
      if (Object.keys(out).length >= 20) break;
    }
  }
  return out;
}

function computeDiscountedUnitPriceBdt(basePriceBdt: number, discountPercent: number): number {
  const safeBase = Math.max(0, Math.round(basePriceBdt || 0));
  const safeDiscount = Math.min(95, Math.max(0, Math.round(discountPercent || 0)));
  if (safeDiscount <= 0) return safeBase;
  return Math.max(1, Math.round(safeBase * (1 - safeDiscount / 100)));
}

async function validateMarketplaceCouponForOrder(
  couponCodeRaw: string | undefined,
  sellerUserIds: number[],
  subtotalBdt: number,
): Promise<{
  coupon: typeof marketplaceCoupons.$inferSelect | null;
  discountBdt: number;
  error?: string;
}> {
  const code = String(couponCodeRaw || '').trim().toUpperCase();
  if (!code) return { coupon: null, discountBdt: 0 };
  const [coupon] = await db
    .select()
    .from(marketplaceCoupons)
    .where(eq(marketplaceCoupons.code, code))
    .limit(1);
  if (!coupon || !coupon.isActive) {
    return { coupon: null, discountBdt: 0, error: 'Invalid or inactive promo code.' };
  }
  if (coupon.expiresAt && coupon.expiresAt.getTime() < Date.now()) {
    return { coupon: null, discountBdt: 0, error: 'This promo code has expired.' };
  }
  if (coupon.usedCount >= coupon.maxUses) {
    return { coupon: null, discountBdt: 0, error: 'This promo code has reached its usage limit.' };
  }
  if (sellerUserIds.length > 0 && !sellerUserIds.includes(coupon.sellerUserId)) {
    return { coupon: null, discountBdt: 0, error: 'Promo code does not apply to this seller.' };
  }
  if (subtotalBdt < coupon.minOrderBdt) {
    return {
      coupon: null,
      discountBdt: 0,
      error: `Minimum order of ৳${coupon.minOrderBdt.toLocaleString()} required for this coupon.`,
    };
  }
  const rawDiscount =
    coupon.discountType === 'FLAT_BDT'
      ? coupon.discountValue
      : Math.round((subtotalBdt * coupon.discountValue) / 100);
  const discountBdt = Math.max(0, Math.min(Math.max(0, subtotalBdt - 1), rawDiscount));
  return { coupon, discountBdt };
}

async function enrichMarketplaceListings(
  rows: Array<typeof marketplaceListings.$inferSelect>,
  viewerUserId: number | null,
) {
  if (rows.length === 0) return [];
  const listingIds = rows.map((r) => r.id);
  const sellerIds = Array.from(
    new Set(rows.map((r) => r.sellerUserId).filter((x): x is number => typeof x === 'number')),
  );
  const [sellerProfiles, savedRows, reviewStats] = await Promise.all([
    sellerIds.length > 0
      ? db
          .select({
            userId: personalProfiles.userId,
            handle: personalProfiles.handle,
            avatarUrl: personalProfiles.avatarUrl,
            verified: personalProfiles.verified,
          })
          .from(personalProfiles)
          .where(inArray(personalProfiles.userId, sellerIds))
      : Promise.resolve([]),
    viewerUserId
      ? db
          .select({ listingId: marketplaceSavedItems.listingId })
          .from(marketplaceSavedItems)
          .where(eq(marketplaceSavedItems.userId, viewerUserId))
      : Promise.resolve([]),
    db
      .select({
        listingId: marketplaceReviews.listingId,
        reviewCount: sql<number>`count(*)::int`,
        avgRating: sql<number>`ROUND(AVG(${marketplaceReviews.rating})::numeric, 1)::double precision`,
      })
      .from(marketplaceReviews)
      .where(inArray(marketplaceReviews.listingId, listingIds))
      .groupBy(marketplaceReviews.listingId),
  ]);

  const sellerMap = new Map(sellerProfiles.map((p) => [p.userId, p]));
  const savedSet = new Set(savedRows.map((s) => s.listingId));
  const reviewMap = new Map(
    reviewStats.map((r) => [
      r.listingId,
      { reviewCount: Number(r.reviewCount) || 0, avgRating: Number(r.avgRating) || 0 },
    ]),
  );
  const now = Date.now();

  return rows.map((row) => {
    const seller = row.sellerUserId ? sellerMap.get(row.sellerUserId) : undefined;
    const rev = reviewMap.get(row.id);
    const isActivelyPromoted = Boolean(
      row.isPromoted && (!row.promotedUntil || row.promotedUntil.getTime() > now),
    );
    const effectiveBdt =
      row.priceBdt && row.priceBdt > 0
        ? row.priceBdt
        : Math.max(0, Math.round((row.priceUsd || 0) * 110));
    const effectiveUsd =
      row.priceUsd && row.priceUsd > 0
        ? row.priceUsd
        : Math.max(1, Math.round(effectiveBdt / 110));
    const discountPercent = Math.min(95, Math.max(0, Number(row.discountPercent ?? 0)));
    const finalPriceBdt = computeDiscountedUnitPriceBdt(effectiveBdt, discountPercent);
    const stockQuantity = Math.max(0, Number(row.stockQuantity ?? 10));
    const colors = normalizeVariantList(row.colors);
    const sizes = normalizeVariantList(row.sizes);
    const colorImages = normalizeColorImages(row.colorImages, colors);
    const deliveryChargeInsideDhaka = Math.max(0, Number(row.deliveryChargeInsideDhaka ?? 60));
    const deliveryChargeOutsideDhaka = Math.max(0, Number(row.deliveryChargeOutsideDhaka ?? 120));
    return {
      ...row,
      priceBdt: effectiveBdt,
      priceUsd: effectiveUsd,
      discountPercent,
      finalPriceBdt,
      stockQuantity,
      colors,
      sizes,
      colorImages,
      deliveryChargeInsideDhaka,
      deliveryChargeOutsideDhaka,
      avgRating: rev?.avgRating ?? 0,
      reviewCount: rev?.reviewCount ?? 0,
      isPromoted: isActivelyPromoted,
      sellerHandle: seller?.handle ?? '',
      sellerAvatarUrl: seller?.avatarUrl ?? '',
      sellerVerified: Boolean(seller?.verified),
      isSaved: savedSet.has(row.id),
    };
  });
}

export const apiRouter = Router();

async function writeAudit(params: {
  userId: number;
  actorType: string;
  actorId: number;
  action: string;
  resourceType: string;
  resourceId: string;
  details?: Record<string, unknown>;
}) {
  try {
    await db.insert(auditLogs).values({
      userId: params.userId,
      actorType: params.actorType,
      actorId: params.actorId,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId,
      details: params.details ?? {},
    });
  } catch (err) {
    console.error('Audit log insert failed:', err);
  }
}

// ---------------------------------------------------------------------------
// 1. BOOTSTRAP & LIVING IDENTITY
// ---------------------------------------------------------------------------
apiRouter.get('/bootstrap', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();

    const viewer = await buildViewerContext(req);

    const [
      worldsList,
      allPostsList,
      ideasList,
      collabRequestsList,
      projectsList,
      milestonesList,
      coursesList,
      listingsList,
      volunteerList,
      conversationsList,
      ledgerList,
      publicPeopleList,
      popularPagesList,
    ] = await Promise.all([
      db.select().from(worlds).orderBy(desc(worlds.memberCount)),
      db
        .select()
        .from(posts)
        .where(eq(posts.moderationStatus, 'PUBLISHED'))
        .orderBy(desc(posts.createdAt))
        .limit(120),
      db.select().from(ideas).orderBy(desc(ideas.validationVotes), desc(ideas.createdAt)),
      db.select().from(ideaCollaborationRequests).orderBy(desc(ideaCollaborationRequests.createdAt)),
      db.select().from(projects).orderBy(desc(projects.createdAt)),
      db.select().from(projectMilestones).orderBy(projectMilestones.id),
      db.select().from(courses).orderBy(desc(courses.enrolledCount)),
      db.select().from(marketplaceListings).orderBy(desc(marketplaceListings.createdAt)),
      db.select().from(volunteerOpportunities).orderBy(volunteerOpportunities.startsAt),
      req.dbUser
        ? db
            .select({ conv: conversations })
            .from(conversationMembers)
            .innerJoin(conversations, eq(conversationMembers.conversationId, conversations.id))
            .where(
              and(
                eq(conversationMembers.userId, req.dbUser.id),
                isNull(conversationMembers.leftAt),
                isNull(conversationMembers.deletedAt),
              ),
            )
            .orderBy(desc(conversations.lastMessageAt))
            .then((rows) => rows.map((r) => r.conv))
        : Promise.resolve([]),
      db.select().from(contributionLedger).orderBy(desc(contributionLedger.issuedAt)).limit(25),
      db
        .select({
          id: personalProfiles.id,
          userId: personalProfiles.userId,
          handle: personalProfiles.handle,
          displayName: personalProfiles.displayName,
          avatarUrl: personalProfiles.avatarUrl,
          location: personalProfiles.location,
          workplace: personalProfiles.workplace,
          verified: personalProfiles.verified,
          updatedAt: personalProfiles.updatedAt,
        })
        .from(personalProfiles)
        .orderBy(desc(personalProfiles.updatedAt))
        .limit(40),
      db.select().from(pages).orderBy(desc(pages.followerCount), desc(pages.createdAt)).limit(12),
    ]);

    // Safety filter: exclude blocked or muted authors when viewer is signed in
    let blockedOrMutedAuthorIds = new Set<number>();
    if (req.dbUser) {
      const safetyRows = await db
        .select()
        .from(userSafetyControls)
        .where(
          or(
            eq(userSafetyControls.ownerUserId, req.dbUser.id),
            and(
              eq(userSafetyControls.targetUserId, req.dbUser.id),
              eq(userSafetyControls.relationType, 'BLOCKED'),
            ),
          ),
        );
      for (const s of safetyRows) {
        if (s.ownerUserId === req.dbUser.id && (s.relationType === 'BLOCKED' || s.relationType === 'MUTED')) {
          blockedOrMutedAuthorIds.add(s.targetUserId);
        }
        if (s.targetUserId === req.dbUser.id && s.relationType === 'BLOCKED') {
          blockedOrMutedAuthorIds.add(s.ownerUserId);
        }
      }
    }

    const hiddenPostIds = await getViewerHiddenPostIds(req.dbUser?.id ?? null);
    const visiblePostsPool = allPostsList.filter(
      (p) =>
        !p.problemIsDraft &&
        !hiddenPostIds.has(p.id) &&
        !isPostHiddenBySafety(p.authorUserId, blockedOrMutedAuthorIds, new Set()),
    );
    const enrichedPostsPool = await enrichPostsWithAuthorMeta(visiblePostsPool);

    // Strict server-side destination separation (never cross-contaminate)
    const [feedPosts, problemPosts, ideaPosts] = await Promise.all([
      attachSharedPosts(filterPostsForDestination(enrichedPostsPool, 'feed', viewer), viewer),
      attachSharedPosts(filterPostsForDestination(enrichedPostsPool, 'problems', viewer), viewer),
      attachSharedPosts(filterPostsForDestination(enrichedPostsPool, 'ideas', viewer), viewer),
    ]);

    let account = null;
    if (req.dbUser) {
      const uid = req.dbUser.id;
      const [personal] = await db
        .select()
        .from(personalProfiles)
        .where(eq(personalProfiles.userId, uid))
        .limit(1);

      const [
        myNotifications,
        myOrders,
        reactionRows,
        pollVoteRows,
        saveRows,
        savedMarketRows,
        wallet,
        settings,
        verification,
      ] = await Promise.all([
          db
            .select()
            .from(notifications)
            .where(eq(notifications.recipientUserId, uid))
            .orderBy(desc(notifications.createdAt))
            .limit(20),
          db
            .select()
            .from(marketplaceOrders)
            .where(eq(marketplaceOrders.buyerUserId, uid))
            .orderBy(desc(marketplaceOrders.createdAt)),
          db.select().from(postReactions).where(eq(postReactions.userId, uid)),
          db.select().from(postPollVotes).where(eq(postPollVotes.userId, uid)),
          db.select().from(postSaves).where(eq(postSaves.userId, uid)),
          db
            .select({ listingId: marketplaceSavedItems.listingId })
            .from(marketplaceSavedItems)
            .where(eq(marketplaceSavedItems.userId, uid)),
          ensureUserWallet(uid),
          ensureUserSettings(uid),
          ensureVerificationSync(uid),
        ]);

      const myReactions: Record<number, string> = {};
      for (const r of reactionRows) {
        myReactions[r.postId] = r.reactionType;
      }

      const myPollVotes: Record<number, string> = {};
      for (const pv of pollVoteRows) {
        myPollVotes[pv.postId] = pv.optionId;
      }

      account = {
        user: {
          id: req.dbUser.id,
          uid: req.dbUser.uid,
          email: req.dbUser.email,
          phone: req.dbUser.phone ?? '',
          displayName: req.dbUser.displayName,
          preferredLocale: req.dbUser.preferredLocale,
          platformRole: req.dbUser.platformRole,
          status: req.dbUser.status,
          createdAt: req.dbUser.createdAt,
          hasPassword: Boolean(req.dbUser.passwordHash),
          hasWalletPin: Boolean(req.dbUser.walletPinHash),
          twoFactorEnabled: Boolean(settings?.twoFactorEnabled),
        },
        personalProfile: personal ?? null,
        notifications: myNotifications,
        orders: myOrders,
        myReactions,
        myPollVotes,
        savedPostIds: saveRows.map((s) => s.postId),
        savedListingIds: savedMarketRows.map((s) => s.listingId),
        joinedWorldIds: Array.from(viewer.joinedWorldIds),
        wallet,
        settings,
        verification,
      };
    }

    const enrichedListings = await enrichMarketplaceListings(
      listingsList.filter((l) => l.status === 'ACTIVE'),
      req.dbUser?.id ?? null,
    );

    res.json({
      success: true,
      data: {
        account,
        worlds: worldsList,
        popularPages: popularPagesList,
        publicPeople: publicPeopleList,
        feedPosts,
        problemPosts,
        ideaPosts,
        ideas: ideasList,
        collaborationRequests: collabRequestsList,
        projects: projectsList.map((p) => ({
          ...p,
          milestones: milestonesList.filter((m) => m.projectId === p.id),
        })),
        courses: coursesList,
        marketplaceListings: enrichedListings,
        volunteerOpportunities: volunteerList,
        conversations: conversationsList,
        contributionLedger: ledgerList,
      },
    });
  } catch (err) {
    console.error('Bootstrap error:', err);
    res.status(500).json({ success: false, error: 'Failed to load SOMAJ ecosystem state.' });
  }
});

// Dedicated Server-Side Destination Endpoints (Strict post_type Isolation)
apiRouter.get('/feed', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const viewer = await buildViewerContext(req);
    const formatFilter = typeof req.query.format === 'string' ? req.query.format : '';
    const worldIdFilter = Number(req.query.worldId || 0);

    const rows = await db
      .select()
      .from(posts)
      .where(and(eq(posts.postType, 'normal'), eq(posts.moderationStatus, 'PUBLISHED')))
      .orderBy(desc(posts.createdAt))
      .limit(60);

    const hiddenPostIds = await getViewerHiddenPostIds(req.dbUser?.id ?? null);
    let filtered = filterPostsForDestination(
      rows.filter((r) => !hiddenPostIds.has(r.id)),
      'feed',
      viewer,
    );
    if (formatFilter && formatFilter !== 'ALL') {
      filtered = filtered.filter((p) => p.normalFormat === formatFilter);
    }
    if (worldIdFilter > 0) {
      filtered = filtered.filter((p) => p.worldId === worldIdFilter);
    }

    const enriched = await attachSharedPosts(filtered, viewer);
    res.json({ success: true, data: enriched });
  } catch (err) {
    console.error('Feed query error:', err);
    res.status(500).json({ success: false, error: 'Failed to load feed.' });
  }
});

// Dedicated /problems endpoints are handled by problemsRouter mounted below.

apiRouter.get('/ideas', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const viewer = await buildViewerContext(req);
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const linkedProblemId = Number(req.query.linkedProblemId || 0);

    const [rows, engineRows, collabRows] = await Promise.all([
      db
        .select()
        .from(posts)
        .where(and(eq(posts.postType, 'idea'), eq(posts.moderationStatus, 'PUBLISHED')))
        .orderBy(desc(posts.createdAt))
        .limit(80),
      db.select().from(ideas).orderBy(desc(ideas.validationVotes), desc(ideas.createdAt)),
      db.select().from(ideaCollaborationRequests).orderBy(desc(ideaCollaborationRequests.createdAt)),
    ]);

    let filtered = filterPostsForDestination(rows, 'ideas', viewer);
    if (category && category !== 'ALL') {
      filtered = filtered.filter((p) => p.ideaCategory === category);
    }
    if (linkedProblemId > 0) {
      filtered = filtered.filter((p) => p.linkedProblemPostId === linkedProblemId);
    }

    res.json({
      success: true,
      data: {
        ideaPosts: filtered,
        ideas: engineRows,
        collaborationRequests: collabRows,
      },
    });
  } catch (err) {
    console.error('Ideas query error:', err);
    res.status(500).json({ success: false, error: 'Failed to load ideas.' });
  }
});

// Update Personal Profile (supports Facebook-style header, cover/avatar, structured About & field-level privacy)
const fieldPrivacyEnum = z.enum(['PUBLIC', 'CONNECTIONS', 'ONLY_ME']);

async function createProfilePicturePost(params: {
  userId: number;
  actorType: 'PERSONAL' | 'PROFESSIONAL' | 'BUSINESS';
  actorId: number;
  actorDisplayName: string;
  avatarUrl: string;
  visibility: string;
  locale: string;
  caption?: string;
}) {
  const safeVisibility =
    params.visibility === 'PRIVATE' || params.visibility === 'CONNECTIONS'
      ? 'CONNECTIONS'
      : 'PUBLIC';

  const [postRow] = await db
    .insert(posts)
    .values({
      authorUserId: params.userId,
      actorType: params.actorType,
      actorId: params.actorId,
      actorDisplayName: params.actorDisplayName,
      postType: 'normal',
      normalFormat: 'photo',
      kind: 'PROFILE_PICTURE',
      sourceLocale: params.locale === 'bn' ? 'bn' : 'en',
      title: '',
      body: (params.caption ?? '').trim(),
      mediaUrls: [params.avatarUrl],
      activityText: 'updated profile picture',
      visibility: safeVisibility,
      moderationStatus: 'PUBLISHED',
    })
    .returning();

  return postRow;
}

const personalProfileSchema = z.object({
  username: z.string().max(40).optional(),
  handle: z.string().max(40).optional(),
  displayName: z.string().min(2).max(80),
  avatarUrl: z.string().max(1500000).optional(),
  coverUrl: z.string().max(1500000).optional(),
  coverPositionY: z.number().int().min(0).max(100).optional(),
  shareAvatarPost: z.boolean().optional(),
  avatarCaption: z.string().max(500).optional(),
  bio: z.string().max(400),
  location: z.string().max(120),
  hometown: z.string().max(120).optional(),
  placesLived: z.array(z.string().max(80)).max(10).optional(),
  workplace: z.string().max(140).optional(),
  education: z.string().max(140).optional(),
  website: z.string().max(240).optional(),
  contactEmail: z.string().max(140).optional(),
  contactPhone: z.string().max(40).optional(),
  languages: z.array(z.string().max(40)).max(10).optional(),
  socialLinks: z.array(z.object({ label: z.string().max(40), url: z.string().max(240) })).max(8).optional(),
  privacyLevel: z.enum(['PUBLIC', 'CONNECTIONS', 'PRIVATE']),
  interests: z.array(z.string().max(40)).max(12),
  fieldPrivacy: z.record(z.string(), fieldPrivacyEnum).optional(),
});

apiRouter.patch('/profiles/personal', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = personalProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }
    const [existing] = await db
      .select()
      .from(personalProfiles)
      .where(eq(personalProfiles.userId, req.dbUser!.id))
      .limit(1);

    const {
      username: rawUsername,
      handle: rawHandle,
      shareAvatarPost,
      avatarCaption,
      ...profileFields
    } = parsed.data;
    const requestedUsername = rawUsername ?? rawHandle;
    let nextHandle = existing?.handle;

    if (typeof requestedUsername === 'string' && requestedUsername.trim().length > 0) {
      const valid = validateUsername(requestedUsername);
      if (!valid.ok) {
        return res.status(400).json({ success: false, error: valid.error });
      }
      if (!existing || valid.username !== existing.handle.toLowerCase()) {
        const [conflict] = await db
          .select({ id: personalProfiles.id })
          .from(personalProfiles)
          .where(
            and(
              sql`lower(${personalProfiles.handle}) = ${valid.username}`,
              ne(personalProfiles.userId, req.dbUser!.id),
            ),
          )
          .limit(1);
        if (conflict) {
          return res.status(409).json({
            success: false,
            error: `Username "@${valid.username}" is already taken.`,
          });
        }
      }
      nextHandle = valid.username;
    }

    const [updated] = await db
      .update(personalProfiles)
      .set({
        ...profileFields,
        ...(nextHandle ? { handle: nextHandle } : {}),
        fieldPrivacy: profileFields.fieldPrivacy
          ? { ...(existing?.fieldPrivacy ?? {}), ...profileFields.fieldPrivacy }
          : existing?.fieldPrivacy,
        updatedAt: new Date(),
      })
      .where(eq(personalProfiles.userId, req.dbUser!.id))
      .returning();

    if (profileFields.displayName && profileFields.displayName !== req.dbUser!.displayName) {
      await db
        .update(users)
        .set({ displayName: profileFields.displayName })
        .where(eq(users.id, req.dbUser!.id));
    }

    if (typeof profileFields.contactPhone === 'string' && profileFields.contactPhone.trim()) {
      const normalized = normalizePhoneNumber(profileFields.contactPhone);
      if (isValidPhoneNumber(normalized)) {
        const [phoneConflict] = await db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.phone, normalized), ne(users.id, req.dbUser!.id)))
          .limit(1);
        if (!phoneConflict) {
          await db
            .update(users)
            .set({ phone: normalized })
            .where(eq(users.id, req.dbUser!.id));
        }
      }
    }

    const nextAvatar = (profileFields.avatarUrl ?? '').trim();
    const prevAvatar = (existing?.avatarUrl ?? '').trim();
    let createdAvatarPostId: number | null = null;
    if (shareAvatarPost !== false && nextAvatar.length > 0 && nextAvatar !== prevAvatar) {
      const postRow = await createProfilePicturePost({
        userId: req.dbUser!.id,
        actorType: 'PERSONAL',
        actorId: updated.id,
        actorDisplayName: updated.displayName,
        avatarUrl: nextAvatar,
        visibility: updated.privacyLevel,
        locale: String(req.headers['accept-language'] ?? 'en').toLowerCase().startsWith('bn')
          ? 'bn'
          : 'en',
        caption: avatarCaption,
      });
      createdAvatarPostId = postRow.id;
    }

    await writeAudit({
      userId: req.dbUser!.id,
      actorType: 'PERSONAL',
      actorId: updated.id,
      action: 'PROFILE_PERSONAL_UPDATED',
      resourceType: 'personal_profiles',
      resourceId: String(updated.id),
      details:
        existing && updated.handle !== existing.handle
          ? { usernameFrom: existing.handle, usernameTo: updated.handle }
          : undefined,
    });

    res.json({ success: true, data: { ...updated, createdAvatarPostId } });
  } catch (err) {
    console.error('Update personal profile failed:', err);
    res.status(500).json({ success: false, error: 'Failed to update personal profile.' });
  }
});

apiRouter.patch('/profiles/personal/username', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const valid = validateUsername(String(req.body.username ?? req.body.handle ?? ''));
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
      return res.json({ success: true, data: { handle: existing.handle } });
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

    await writeAudit({
      userId: selfId,
      actorType: 'PERSONAL',
      actorId: existing.id,
      action: 'PROFILE_USERNAME_CHANGED',
      resourceType: 'personal_profiles',
      resourceId: String(existing.id),
      details: { from: existing.handle, to: valid.username },
    });

    res.json({ success: true, data: { handle: updated.handle } });
  } catch (err) {
    console.error('Update username failed:', err);
    res.status(500).json({ success: false, error: 'Failed to update username.' });
  }
});

const singleProfileOnlyError = {
  success: false,
  error: 'Only a single personal profile is supported.',
};

apiRouter.patch('/profiles/professional', requireAuth, (_req: AuthRequest, res: Response) => {
  res.status(410).json(singleProfileOnlyError);
});

apiRouter.post('/businesses', requireAuth, (_req: AuthRequest, res: Response) => {
  res.status(410).json(singleProfileOnlyError);
});

apiRouter.get('/businesses/:id/governance', requireAuth, (_req: AuthRequest, res: Response) => {
  res.status(410).json(singleProfileOnlyError);
});

apiRouter.post('/businesses/:id/roles', requireAuth, (_req: AuthRequest, res: Response) => {
  res.status(410).json(singleProfileOnlyError);
});

apiRouter.post('/businesses/:id/members', requireAuth, (_req: AuthRequest, res: Response) => {
  res.status(410).json(singleProfileOnlyError);
});

apiRouter.patch('/businesses/:id/members/:targetUserId', requireAuth, (_req: AuthRequest, res: Response) => {
  res.status(410).json(singleProfileOnlyError);
});

apiRouter.post('/businesses/:id/transfer-ownership', requireAuth, (_req: AuthRequest, res: Response) => {
  res.status(410).json(singleProfileOnlyError);
});

// ---------------------------------------------------------------------------
// 3. COMMUNITIES, PAGES, WORLDS & SOCIAL FEED
// ---------------------------------------------------------------------------
apiRouter.use('/', communitiesPagesRouter);
apiRouter.use('/', settingsWalletRouter);
apiRouter.use('/', reelsRouter);
apiRouter.use('/', storiesRouter);
apiRouter.use('/', problemsRouter);
apiRouter.use('/', securityPaymentRouter);

apiRouter.post('/worlds/:id/join', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const worldId = Number(req.params.id);
    const existing = await db
      .select()
      .from(worldMembers)
      .where(and(eq(worldMembers.worldId, worldId), eq(worldMembers.userId, req.dbUser!.id)))
      .limit(1);

    if (existing.length === 0) {
      await db.insert(worldMembers).values({
        worldId,
        userId: req.dbUser!.id,
        role: 'MEMBER',
      });
      await db
        .update(worlds)
        .set({ memberCount: sql`${worlds.memberCount} + 1` })
        .where(eq(worlds.id, worldId));
    }
    res.json({ success: true, data: { worldId, joined: true } });
  } catch (err) {
    console.error('Join world error:', err);
    res.status(500).json({ success: false, error: 'Failed to join World.' });
  }
});

const PROBLEM_CATEGORY_IDS = new Set(PROBLEM_CATEGORIES.map((c) => c.id));
const IDEA_CATEGORY_IDS = new Set(IDEA_CATEGORIES.map((c) => c.id));

const createPostSchema = z.object({
  worldId: z.number().int().positive().nullable().optional(),
  postType: z.enum(['normal', 'problem', 'idea']).default('normal'),
  normalFormat: z
    .enum(['status', 'photo', 'video', 'poll', 'question', 'activity', 'checkin', 'link'])
    .optional()
    .default('status'),
  sourceLocale: z.enum(['en', 'bn']).default('en'),
  title: z.string().max(180).optional().default(''),
  body: z.string().max(5000).optional().default(''),
  mediaUrls: z.array(z.string().max(2_500_000)).max(4).optional().default([]),
  videoUrl: z.string().max(1000).optional().default(''),
  feeling: z.string().max(60).optional().default(''),
  activityText: z.string().max(100).optional().default(''),
  checkinLocation: z.string().max(160).optional().default(''),
  sharedLinkUrl: z.string().max(1000).optional().default(''),
  sharedLinkTitle: z.string().max(200).optional().default(''),
  pollOptions: z.array(z.string().min(1).max(120)).max(6).optional().default([]),
  // Problem fields
  problemCategory: z.string().max(80).optional().default(''),
  problemSubcategory: z.string().max(80).optional().default(''),
  problemLocation: z.string().max(160).optional().default(''),
  problemCountry: z.string().max(80).optional().default('Bangladesh'),
  problemDivision: z.string().max(80).optional().default(''),
  problemDistrict: z.string().max(80).optional().default(''),
  problemArea: z.string().max(120).optional().default(''),
  problemPreciseLocation: z.string().max(240).optional().default(''),
  problemSharePreciseLocation: z.boolean().optional().default(false),
  problemUrgency: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional().default('MEDIUM'),
  problemSuggestedSolution: z.string().max(2000).optional().default(''),
  problemTags: z.array(z.string().max(40)).max(8).optional().default([]),
  problemAttachments: z
    .array(
      z.object({
        url: z.string().max(2_500_000),
        type: z.enum(['image', 'video', 'document']),
        name: z.string().max(200).optional().default('attachment'),
        mimeType: z.string().max(120).optional().default('application/octet-stream'),
        sizeBytes: z.number().int().nonnegative().optional().default(0),
      }),
    )
    .max(6)
    .optional()
    .default([]),
  problemIsDraft: z.boolean().optional().default(false),
  isSensitive: z.boolean().optional().default(false),
  isAnonymous: z.boolean().optional().default(false),
  // Idea fields
  ideaCategory: z.string().max(80).optional().default(''),
  problemStatement: z.string().max(1500).optional().default(''),
  proposedSolution: z.string().max(1500).optional().default(''),
  targetImpact: z.string().max(500).optional().default(''),
  linkedProblemPostId: z.number().int().positive().nullable().optional(),
  visibility: z
    .enum(['PUBLIC', 'CONNECTIONS', 'WORLD_ONLY', 'ONLY_ME'])
    .optional()
    .default('PUBLIC'),
});

apiRouter.post('/posts', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = createPostSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }

    const ctx = req.actorContext!;
    if (
      ctx.actorType === 'BUSINESS' &&
      !hasPermission(ctx.businessPermissions, 'posts:publish', ctx.isBusinessOwner)
    ) {
      return res
        .status(403)
        .json({ success: false, error: 'Your Business role does not allow publishing posts.' });
    }

    const data = parsed.data;
    const bodyTrimmed = data.body.trim();
    const composedProblemLocation =
      data.problemLocation.trim() ||
      [data.problemArea.trim(), data.problemDistrict.trim(), data.problemDivision.trim()]
        .filter(Boolean)
        .join(', ');

    if (data.postType === 'normal') {
      if (
        !bodyTrimmed &&
        data.mediaUrls.length === 0 &&
        !data.videoUrl.trim() &&
        !data.sharedLinkUrl.trim() &&
        !data.checkinLocation.trim()
      ) {
        return res.status(400).json({
          success: false,
          error: 'Write something, create a poll, check in, or attach media to post.',
        });
      }
      if (data.normalFormat === 'poll' && data.pollOptions.filter((o) => o.trim()).length < 2) {
        return res.status(400).json({
          success: false,
          error: 'Polls require at least 2 options.',
        });
      }
    } else if (data.postType === 'problem') {
      if (!PROBLEM_CATEGORY_IDS.has(data.problemCategory)) {
        return res.status(400).json({ success: false, error: 'Select a valid Problem category.' });
      }
      if (!data.problemIsDraft) {
        if (!data.title.trim() || !bodyTrimmed || !composedProblemLocation) {
          return res.status(400).json({
            success: false,
            error: 'Problem reports require a title, description, and location.',
          });
        }
        // Rate limit & duplicate submission guard for non-draft problem reports
        const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000);
        const recentProblems = await db
          .select({ id: posts.id, title: posts.title, body: posts.body, createdAt: posts.createdAt })
          .from(posts)
          .where(
            and(
              eq(posts.postType, 'problem'),
              eq(posts.authorUserId, req.dbUser!.id),
              eq(posts.problemIsDraft, false),
              gte(posts.createdAt, tenMinAgo),
            ),
          );
        if (recentProblems.length >= 5) {
          return res.status(429).json({
            success: false,
            error: 'Too many problem reports submitted recently. Please wait a few minutes.',
          });
        }
        const fiveMinAgo = Date.now() - 5 * 60 * 1000;
        const normalizedTitle = data.title.trim().toLowerCase();
        const normalizedBody = bodyTrimmed.toLowerCase();
        const isDuplicate = recentProblems.some(
          (rp) =>
            rp.createdAt.getTime() >= fiveMinAgo &&
            rp.title.trim().toLowerCase() === normalizedTitle &&
            rp.body.trim().toLowerCase() === normalizedBody,
        );
        if (isDuplicate) {
          return res.status(409).json({
            success: false,
            error: 'A similar problem report was already submitted just now.',
          });
        }
      }
    } else if (data.postType === 'idea') {
      if (!IDEA_CATEGORY_IDS.has(data.ideaCategory)) {
        return res.status(400).json({ success: false, error: 'Select a valid Idea category.' });
      }
      if (!data.title.trim() || !(data.proposedSolution.trim() || bodyTrimmed)) {
        return res.status(400).json({
          success: false,
          error: 'Ideas require a clear title and proposed solution.',
        });
      }
    }

    const normalizedPollOptions =
      data.postType === 'normal' && data.normalFormat === 'poll'
        ? data.pollOptions
            .map((label) => label.trim())
            .filter(Boolean)
            .slice(0, 6)
            .map((label, idx) => ({ id: `opt_${idx + 1}`, label, votes: 0 }))
        : [];

    let linkedIdeaEngineId: number | null = null;
    if (data.postType === 'idea') {
      const [createdEngineIdea] = await db
        .insert(ideas)
        .values({
          creatorUserId: req.dbUser!.id,
          actorType: ctx.actorType,
          actorId: ctx.actorId,
          actorDisplayName: ctx.displayName,
          worldId: data.worldId ?? null,
          category: data.ideaCategory,
          linkedProblemPostId: data.linkedProblemPostId ?? null,
          title: data.title.trim(),
          problemStatement:
            data.problemStatement.trim() ||
            'Community-identified opportunity for positive transformation.',
          proposedSolution: data.proposedSolution.trim() || bodyTrimmed,
          targetImpact: data.targetImpact.trim() || 'Measurable civic or social improvement.',
          sourceLocale: data.sourceLocale,
          stage: 'SEED',
        })
        .returning();
      linkedIdeaEngineId = createdEngineIdea.id;
    }

    const problemAttachmentImageUrls =
      data.postType === 'problem'
        ? data.problemAttachments
            .filter((a) => a.type === 'image')
            .map((a) => a.url)
        : [];
    const mergedMediaUrls = Array.from(
      new Set([...data.mediaUrls, ...problemAttachmentImageUrls]),
    ).slice(0, 4);

    const [created] = await db
      .insert(posts)
      .values({
        authorUserId: req.dbUser!.id,
        actorType: ctx.actorType,
        actorId: ctx.actorId,
        actorDisplayName: ctx.displayName,
        worldId: data.worldId ?? null,
        postType: data.postType,
        normalFormat: data.postType === 'normal' ? data.normalFormat : 'status',
        kind: data.postType.toUpperCase(),
        sourceLocale: data.sourceLocale,
        title: data.title.trim(),
        body:
          data.postType === 'idea'
            ? data.proposedSolution.trim() || bodyTrimmed
            : bodyTrimmed,
        mediaUrls: mergedMediaUrls,
        videoUrl: data.postType === 'normal' ? data.videoUrl.trim() : '',
        feeling: data.postType === 'normal' ? data.feeling.trim() : '',
        activityText: data.postType === 'normal' ? data.activityText.trim() : '',
        checkinLocation: data.postType === 'normal' ? data.checkinLocation.trim() : '',
        sharedLinkUrl: data.postType === 'normal' ? data.sharedLinkUrl.trim() : '',
        sharedLinkTitle: data.postType === 'normal' ? data.sharedLinkTitle.trim() : '',
        pollOptions: normalizedPollOptions,
        problemCategory: data.postType === 'problem' ? data.problemCategory : '',
        problemSubcategory: data.postType === 'problem' ? data.problemSubcategory : '',
        problemLocation: data.postType === 'problem' ? composedProblemLocation : '',
        problemCountry: data.postType === 'problem' ? data.problemCountry.trim() || 'Bangladesh' : '',
        problemDivision: data.postType === 'problem' ? data.problemDivision.trim() : '',
        problemDistrict: data.postType === 'problem' ? data.problemDistrict.trim() : '',
        problemArea: data.postType === 'problem' ? data.problemArea.trim() : '',
        problemPreciseLocation:
          data.postType === 'problem' ? data.problemPreciseLocation.trim() : '',
        problemSharePreciseLocation:
          data.postType === 'problem' ? data.problemSharePreciseLocation : false,
        problemUrgency: data.postType === 'problem' ? data.problemUrgency : 'MEDIUM',
        problemSuggestedSolution:
          data.postType === 'problem' ? data.problemSuggestedSolution.trim() : '',
        problemTags:
          data.postType === 'problem'
            ? data.problemTags.map((t) => t.trim()).filter(Boolean).slice(0, 8)
            : [],
        problemAttachments: data.postType === 'problem' ? data.problemAttachments : [],
        problemIsDraft: data.postType === 'problem' ? data.problemIsDraft : false,
        problemStatus: 'PENDING_REVIEW',
        verificationStatus: 'UNVERIFIED',
        resolutionStatus: 'REPORTED',
        isSensitive: data.postType === 'problem' ? data.isSensitive : false,
        isAnonymous: data.postType === 'problem' ? data.isAnonymous : false,
        ideaCategory: data.postType === 'idea' ? data.ideaCategory : '',
        linkedProblemPostId: data.postType === 'idea' ? data.linkedProblemPostId ?? null : null,
        linkedIdeaEngineId,
        visibility: data.visibility,
      })
      .returning();

    const viewer = await buildViewerContext(req);
    const [enriched] = await enrichPostsWithAuthorMeta([created]);
    const authorView = sanitizePostForViewer(enriched, viewer);
    // Never broadcast drafts or private ONLY_ME reports over WebSocket
    if (!created.problemIsDraft && created.visibility !== 'ONLY_ME') {
      const publicBroadcastView = sanitizePostForViewer(enriched, {
        userId: null,
        joinedWorldIds: new Set(),
        isPlatformModerator: false,
        hasActiveSession: false,
      });
      broadcastEcosystemEvent('post:created', publicBroadcastView);
    }

    res.status(201).json({ success: true, data: authorView });
  } catch (err) {
    console.error('Create post error:', err);
    res.status(500).json({ success: false, error: 'Failed to publish post.' });
  }
});

// Poll Voting on Normal Posts
apiRouter.post('/posts/:id/poll-vote', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const postId = Number(req.params.id);
    const optionId = String(req.body.optionId || '').trim();
    const [post] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!post || post.postType !== 'normal' || post.normalFormat !== 'poll') {
      return res.status(404).json({ success: false, error: 'Poll post not found.' });
    }
    if (!post.pollOptions.some((o) => o.id === optionId)) {
      return res.status(400).json({ success: false, error: 'Invalid poll option.' });
    }

    const uid = req.dbUser!.id;
    const [existingVote] = await db
      .select()
      .from(postPollVotes)
      .where(and(eq(postPollVotes.postId, postId), eq(postPollVotes.userId, uid)))
      .limit(1);

    const updatedOptions = post.pollOptions.map((opt) => ({ ...opt }));
    if (existingVote) {
      if (existingVote.optionId === optionId) {
        return res.json({ success: true, data: { post, selectedOptionId: optionId } });
      }
      const prevOpt = updatedOptions.find((o) => o.id === existingVote.optionId);
      if (prevOpt && prevOpt.votes > 0) prevOpt.votes -= 1;
      const nextOpt = updatedOptions.find((o) => o.id === optionId);
      if (nextOpt) nextOpt.votes += 1;
      await db
        .update(postPollVotes)
        .set({ optionId })
        .where(eq(postPollVotes.id, existingVote.id));
    } else {
      const nextOpt = updatedOptions.find((o) => o.id === optionId);
      if (nextOpt) nextOpt.votes += 1;
      await db.insert(postPollVotes).values({ postId, userId: uid, optionId });
    }

    const [updatedPost] = await db
      .update(posts)
      .set({ pollOptions: updatedOptions })
      .where(eq(posts.id, postId))
      .returning();

    res.json({ success: true, data: { post: updatedPost, selectedOptionId: optionId } });
  } catch (err) {
    console.error('Poll vote error:', err);
    res.status(500).json({ success: false, error: 'Failed to submit poll vote.' });
  }
});

// Problem status updates are handled by problemsRouter (/problems/:id/status).

const editPostSchema = z.object({
  title: z.string().max(180).optional(),
  body: z.string().min(1).max(5000),
  feeling: z.string().max(60).optional(),
  visibility: z.enum(['PUBLIC', 'CONNECTIONS', 'WORLD_ONLY', 'ONLY_ME']).optional(),
});

apiRouter.patch('/posts/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const postId = Number(req.params.id);
    const [existing] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!existing) return res.status(404).json({ success: false, error: 'Post not found.' });
    if (existing.authorUserId !== req.dbUser!.id) {
      return res.status(403).json({ success: false, error: 'You can only edit your own posts.' });
    }

    const parsed = editPostSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }

    const [updated] = await db
      .update(posts)
      .set({
        title: parsed.data.title !== undefined ? parsed.data.title.trim() : existing.title,
        body: parsed.data.body.trim(),
        feeling: parsed.data.feeling !== undefined ? parsed.data.feeling.trim() : existing.feeling,
        visibility: parsed.data.visibility ?? existing.visibility,
      })
      .where(eq(posts.id, postId))
      .returning();

    const viewer = await buildViewerContext(req);
    res.json({ success: true, data: sanitizePostForViewer(updated, viewer) });
  } catch (err) {
    console.error('Edit post error:', err);
    res.status(500).json({ success: false, error: 'Failed to update post.' });
  }
});

apiRouter.delete('/posts/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const postId = Number(req.params.id);
    const [existing] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!existing) return res.status(404).json({ success: false, error: 'Post not found.' });
    if (existing.authorUserId !== req.dbUser!.id) {
      return res.status(403).json({ success: false, error: 'You can only delete your own posts.' });
    }

    await db.delete(posts).where(eq(posts.id, postId));
    broadcastEcosystemEvent('post:deleted', { id: postId });
    res.json({ success: true, data: { deletedId: postId } });
  } catch (err) {
    console.error('Delete post error:', err);
    res.status(500).json({ success: false, error: 'Failed to delete post.' });
  }
});

const reactSchema = z.object({
  reactionType: z.enum([
    'like',
    'love',
    'care',
    'haha',
    'wow',
    'sad',
    'angry',
    'insightful',
    'celebrate',
  ]),
});

apiRouter.post('/posts/:id/react', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const postId = Number(req.params.id);
    const parsed = reactSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: 'Invalid reaction type.' });
    }

    const [post] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!post) return res.status(404).json({ success: false, error: 'Post not found.' });

    const uid = req.dbUser!.id;
    const [existing] = await db
      .select()
      .from(postReactions)
      .where(and(eq(postReactions.postId, postId), eq(postReactions.userId, uid)))
      .limit(1);

    const counts = {
      like: post.reactionCounts?.like ?? 0,
      love: post.reactionCounts?.love ?? 0,
      care: post.reactionCounts?.care ?? 0,
      haha: post.reactionCounts?.haha ?? 0,
      wow: post.reactionCounts?.wow ?? 0,
      sad: post.reactionCounts?.sad ?? 0,
      angry: post.reactionCounts?.angry ?? 0,
      insightful: post.reactionCounts?.insightful ?? 0,
      celebrate: post.reactionCounts?.celebrate ?? 0,
    };

    let activeReaction: string | null = parsed.data.reactionType;

    if (existing) {
      const prevType = existing.reactionType as keyof typeof counts;
      if (prevType in counts && counts[prevType] > 0) {
        counts[prevType] -= 1;
      }
      if (existing.reactionType === parsed.data.reactionType) {
        await db.delete(postReactions).where(eq(postReactions.id, existing.id));
        activeReaction = null;
      } else {
        await db
          .update(postReactions)
          .set({ reactionType: parsed.data.reactionType })
          .where(eq(postReactions.id, existing.id));
        counts[parsed.data.reactionType] += 1;
      }
    } else {
      await db.insert(postReactions).values({
        postId,
        userId: uid,
        reactionType: parsed.data.reactionType,
      });
      counts[parsed.data.reactionType] += 1;
    }

    const totalReactions = Object.values(counts).reduce((sum, n) => sum + (Number(n) || 0), 0);

    const [updated] = await db
      .update(posts)
      .set({
        reactionCounts: counts,
        endorsementCount: totalReactions,
      })
      .where(eq(posts.id, postId))
      .returning();

    const viewer = await buildViewerContext(req);
    res.json({ success: true, data: { post: sanitizePostForViewer(updated, viewer), activeReaction } });
  } catch (err) {
    console.error('React post error:', err);
    res.status(500).json({ success: false, error: 'Failed to react to post.' });
  }
});

apiRouter.post('/posts/:id/endorse', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const postId = Number(req.params.id);
    const [updated] = await db
      .update(posts)
      .set({ endorsementCount: sql`${posts.endorsementCount} + 1` })
      .where(eq(posts.id, postId))
      .returning();

    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Endorse post error:', err);
    res.status(500).json({ success: false, error: 'Failed to endorse post.' });
  }
});

const COMMENT_REACTION_TYPES = ['like', 'love', 'care', 'haha', 'wow', 'sad', 'angry'] as const;

type CommentReactionKey = (typeof COMMENT_REACTION_TYPES)[number];

function normalizeCommentReactionCounts(raw: unknown): Record<CommentReactionKey, number> {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    like: Number(obj.like ?? 0) || 0,
    love: Number(obj.love ?? 0) || 0,
    care: Number(obj.care ?? 0) || 0,
    haha: Number(obj.haha ?? 0) || 0,
    wow: Number(obj.wow ?? 0) || 0,
    sad: Number(obj.sad ?? 0) || 0,
    angry: Number(obj.angry ?? 0) || 0,
  };
}

async function enrichAndTreeComments(
  post: typeof posts.$inferSelect,
  rows: Array<typeof postComments.$inferSelect>,
  viewerUserId: number | null,
  sortMode: 'relevant' | 'newest' | 'all' = 'relevant',
) {
  if (rows.length === 0) return [];

  const personalIds = Array.from(
    new Set(rows.filter((r) => r.actorType === 'PERSONAL').map((r) => r.actorId)),
  );
  const userIds = Array.from(new Set(rows.map((r) => r.authorUserId)));
  const commentIds = rows.map((r) => r.id);

  const [personalRows, personalByUserRows, myReactionRows] = await Promise.all([
    personalIds.length > 0
      ? db.select().from(personalProfiles).where(inArray(personalProfiles.id, personalIds))
      : Promise.resolve([]),
    userIds.length > 0
      ? db.select().from(personalProfiles).where(inArray(personalProfiles.userId, userIds))
      : Promise.resolve([]),
    viewerUserId && commentIds.length > 0
      ? db
          .select()
          .from(postCommentReactions)
          .where(
            and(
              eq(postCommentReactions.userId, viewerUserId),
              inArray(postCommentReactions.commentId, commentIds),
            ),
          )
      : Promise.resolve([]),
  ]);

  const personalById = new Map(personalRows.map((p) => [p.id, p]));
  const personalByUserId = new Map(personalByUserRows.map((p) => [p.userId, p]));
  const myReactionByCommentId = new Map(myReactionRows.map((r) => [r.commentId, r.reactionType]));

  const mapped = rows.map((row) => {
    const isAnonAuthor = post.isAnonymous && row.authorUserId === post.authorUserId;
    const isPostAuthor = row.authorUserId === post.authorUserId;
    const isAuthorViewer = viewerUserId !== null && row.authorUserId === viewerUserId;
    const canDelete =
      viewerUserId !== null && (isAuthorViewer || post.authorUserId === viewerUserId);

    let authorAvatarUrl = '';
    let authorHandle = '';
    let authorVerified = false;
    let displayName = row.actorDisplayName;

    if (isAnonAuthor) {
      displayName = isAuthorViewer ? `${row.actorDisplayName} (Anonymous)` : 'Anonymous Reporter';
    } else {
      const p = personalByUserId.get(row.authorUserId) ?? personalById.get(row.actorId);
      if (p) {
        authorAvatarUrl = p.avatarUrl;
        authorHandle = p.handle;
        authorVerified = p.verified;
      }
    }

    const reactionCounts = normalizeCommentReactionCounts(row.reactionCounts);
    const totalReactions = Object.values(reactionCounts).reduce((sum, n) => sum + n, 0);

    return {
      id: row.id,
      postId: row.postId,
      parentCommentId: row.parentCommentId ?? null,
      replyToCommentId: row.replyToCommentId ?? null,
      replyToAuthorName: row.replyToAuthorName ?? '',
      authorUserId: isAnonAuthor && !isAuthorViewer ? 0 : row.authorUserId,
      actorType: row.actorType,
      actorId: isAnonAuthor && !isAuthorViewer ? 0 : row.actorId,
      actorDisplayName: displayName,
      authorAvatarUrl,
      authorHandle,
      authorVerified,
      isPostAuthor,
      isAuthorViewer,
      canDelete,
      sourceLocale: row.sourceLocale,
      body: row.body,
      mediaUrl: row.mediaUrl ?? '',
      reactionCounts,
      totalReactions,
      myReaction: myReactionByCommentId.get(row.id) ?? null,
      editedAt: row.editedAt ? row.editedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      replies: [] as Array<unknown>,
    };
  });

  type MappedComment = (typeof mapped)[number];
  const topLevel: MappedComment[] = [];
  const repliesByParent = new Map<number, MappedComment[]>();

  for (const item of mapped) {
    if (item.parentCommentId) {
      const arr = repliesByParent.get(item.parentCommentId) ?? [];
      arr.push(item);
      repliesByParent.set(item.parentCommentId, arr);
    } else {
      topLevel.push(item);
    }
  }

  for (const item of topLevel) {
    const childReplies = repliesByParent.get(item.id) ?? [];
    childReplies.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    item.replies = childReplies;
  }

  if (sortMode === 'newest') {
    topLevel.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } else if (sortMode === 'all') {
    topLevel.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  } else {
    topLevel.sort((a, b) => {
      const scoreA = a.totalReactions * 2 + a.replies.length * 3 + (a.isPostAuthor ? 2 : 0);
      const scoreB = b.totalReactions * 2 + b.replies.length * 3 + (b.isPostAuthor ? 2 : 0);
      if (scoreB !== scoreA) return scoreB - scoreA;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }

  return topLevel;
}

apiRouter.get('/posts/:id/comments', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const postId = Number(req.params.id);
    if (!Number.isFinite(postId) || postId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid post id.' });
    }
    const [post] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!post) {
      return res.status(404).json({ success: false, error: 'Post not found.' });
    }

    const viewer = await buildViewerContext(req);
    if (!canViewerAccessPost(post, viewer)) {
      return res.status(403).json({ success: false, error: 'You do not have access to this post.' });
    }

    const sortParam = String(req.query.sort ?? 'relevant').toLowerCase();
    const sortMode: 'relevant' | 'newest' | 'all' =
      sortParam === 'newest' || sortParam === 'all' ? sortParam : 'relevant';

    const rows = await db
      .select()
      .from(postComments)
      .where(eq(postComments.postId, postId))
      .orderBy(postComments.createdAt);

    const enriched = await enrichAndTreeComments(post, rows, req.dbUser?.id ?? null, sortMode);
    res.json({ success: true, data: enriched });
  } catch (err) {
    console.error('Comments load error:', err);
    res.status(500).json({ success: false, error: 'Failed to load comments.' });
  }
});

const createCommentSchema = z.object({
  body: z.string().max(2000).optional().default(''),
  sourceLocale: z.enum(['en', 'bn']).default('en'),
  parentCommentId: z.number().int().positive().nullable().optional(),
  replyToCommentId: z.number().int().positive().nullable().optional(),
  mediaUrl: z.string().max(2_500_000).optional().default(''),
});

apiRouter.post('/posts/:id/comments', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const postId = Number(req.params.id);
    if (!Number.isFinite(postId) || postId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid post id.' });
    }

    const parsed = createCommentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }

    const body = parsed.data.body.trim();
    const mediaUrl = parsed.data.mediaUrl.trim();
    if (!body && !mediaUrl) {
      return res.status(400).json({ success: false, error: 'Comment cannot be empty.' });
    }
    if (
      mediaUrl &&
      !mediaUrl.startsWith('data:image/') &&
      !mediaUrl.startsWith('https://') &&
      !mediaUrl.startsWith('/uploads/')
    ) {
      return res.status(400).json({ success: false, error: 'Unsupported comment image format.' });
    }

    const [post] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!post) return res.status(404).json({ success: false, error: 'Post not found.' });

    const viewer = await buildViewerContext(req);
    if (!canViewerAccessPost(post, viewer)) {
      return res.status(403).json({ success: false, error: 'You cannot comment on this post.' });
    }

    let rootParentId: number | null = null;
    let replyToCommentId: number | null = null;
    let replyToAuthorName = '';
    let replyTargetUserId: number | null = null;

    const targetRefId = parsed.data.replyToCommentId ?? parsed.data.parentCommentId ?? null;
    if (targetRefId) {
      const [targetComment] = await db
        .select()
        .from(postComments)
        .where(and(eq(postComments.id, targetRefId), eq(postComments.postId, postId)))
        .limit(1);
      if (!targetComment) {
        return res.status(404).json({ success: false, error: 'Parent comment not found.' });
      }
      rootParentId = targetComment.parentCommentId ?? targetComment.id;
      replyToCommentId = targetComment.id;
      replyTargetUserId = targetComment.authorUserId;
      const isAnonTarget = post.isAnonymous && targetComment.authorUserId === post.authorUserId;
      replyToAuthorName = isAnonTarget ? 'Anonymous Reporter' : targetComment.actorDisplayName;
    }

    const ctx = req.actorContext!;
    const uid = req.dbUser!.id;
    const [comment] = await db
      .insert(postComments)
      .values({
        postId,
        parentCommentId: rootParentId,
        replyToCommentId,
        replyToAuthorName,
        authorUserId: uid,
        actorType: ctx.actorType,
        actorId: ctx.actorId,
        actorDisplayName: ctx.displayName,
        sourceLocale: parsed.data.sourceLocale,
        body,
        mediaUrl,
      })
      .returning();

    await db
      .update(posts)
      .set({ commentCount: sql`${posts.commentCount} + 1` })
      .where(eq(posts.id, postId));

    const actorLabel =
      post.isAnonymous && uid === post.authorUserId ? 'Anonymous Reporter' : ctx.displayName;
    const snippet = (body || '📷 Photo').slice(0, 100);

    if (replyTargetUserId && replyTargetUserId !== uid) {
      const [notif] = await db
        .insert(notifications)
        .values({
          recipientUserId: replyTargetUserId,
          actorType: ctx.actorType,
          actorId: ctx.actorId,
          eventType: 'COMMENT_REPLY',
          title: `${actorLabel} replied to your comment`,
          body: snippet,
        })
        .returning();
      broadcastNotification(replyTargetUserId, notif);
    }

    if (post.authorUserId !== uid && post.authorUserId !== replyTargetUserId) {
      const [notif] = await db
        .insert(notifications)
        .values({
          recipientUserId: post.authorUserId,
          actorType: ctx.actorType,
          actorId: ctx.actorId,
          eventType: 'POST_COMMENT',
          title: `${actorLabel} commented on your post`,
          body: snippet,
        })
        .returning();
      broadcastNotification(post.authorUserId, notif);
    }

    const [enriched] = await enrichAndTreeComments(post, [comment], uid, 'all');
    // For replies, enrichAndTreeComments puts items with parentCommentId into repliesByParent;
    // build single flat item cleanly if it's a reply
    let responseItem = enriched;
    if (!responseItem) {
      const standalone = await enrichAndTreeComments(
        post,
        [{ ...comment, parentCommentId: null }],
        uid,
        'all',
      );
      responseItem = {
        ...standalone[0],
        parentCommentId: comment.parentCommentId ?? null,
        replyToCommentId: comment.replyToCommentId ?? null,
        replyToAuthorName: comment.replyToAuthorName ?? '',
      };
    }

    broadcastEcosystemEvent('post:commented', { postId, commentId: comment.id });
    res.status(201).json({ success: true, data: responseItem });
  } catch (err) {
    console.error('Create comment error:', err);
    res.status(500).json({ success: false, error: 'Failed to add comment.' });
  }
});

const editCommentSchema = z.object({
  body: z.string().min(1).max(2000),
});

apiRouter.patch('/comments/:commentId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const commentId = Number(req.params.commentId);
    if (!Number.isFinite(commentId) || commentId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid comment id.' });
    }
    const parsed = editCommentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }

    const [existing] = await db
      .select()
      .from(postComments)
      .where(eq(postComments.id, commentId))
      .limit(1);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Comment not found.' });
    }
    if (existing.authorUserId !== req.dbUser!.id) {
      return res.status(403).json({ success: false, error: 'You can only edit your own comments.' });
    }

    const [updated] = await db
      .update(postComments)
      .set({
        body: parsed.data.body.trim(),
        editedAt: new Date(),
      })
      .where(eq(postComments.id, commentId))
      .returning();

    const [post] = await db.select().from(posts).where(eq(posts.id, existing.postId)).limit(1);
    if (!post) return res.status(404).json({ success: false, error: 'Post not found.' });

    const standalone = await enrichAndTreeComments(
      post,
      [{ ...updated, parentCommentId: null }],
      req.dbUser!.id,
      'all',
    );
    const responseItem = {
      ...standalone[0],
      parentCommentId: updated.parentCommentId ?? null,
      replyToCommentId: updated.replyToCommentId ?? null,
      replyToAuthorName: updated.replyToAuthorName ?? '',
    };

    res.json({ success: true, data: responseItem });
  } catch (err) {
    console.error('Edit comment error:', err);
    res.status(500).json({ success: false, error: 'Failed to update comment.' });
  }
});

apiRouter.delete('/comments/:commentId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const commentId = Number(req.params.commentId);
    if (!Number.isFinite(commentId) || commentId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid comment id.' });
    }

    const [existing] = await db
      .select()
      .from(postComments)
      .where(eq(postComments.id, commentId))
      .limit(1);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Comment not found.' });
    }

    const [post] = await db.select().from(posts).where(eq(posts.id, existing.postId)).limit(1);
    if (!post) {
      return res.status(404).json({ success: false, error: 'Post not found.' });
    }

    const uid = req.dbUser!.id;
    if (existing.authorUserId !== uid && post.authorUserId !== uid) {
      return res.status(403).json({
        success: false,
        error: 'You can only delete your own comments or comments on your posts.',
      });
    }

    let deletedCount = 1;
    if (!existing.parentCommentId) {
      const deletedChildren = await db
        .delete(postComments)
        .where(eq(postComments.parentCommentId, commentId))
        .returning({ id: postComments.id });
      deletedCount += deletedChildren.length;
    }

    await db.delete(postComments).where(eq(postComments.id, commentId));

    await db
      .update(posts)
      .set({
        commentCount: sql`GREATEST(${posts.commentCount} - ${deletedCount}, 0)`,
      })
      .where(eq(posts.id, existing.postId));

    res.json({
      success: true,
      data: {
        deletedId: commentId,
        postId: existing.postId,
        parentCommentId: existing.parentCommentId ?? null,
        deletedCount,
      },
    });
  } catch (err) {
    console.error('Delete comment error:', err);
    res.status(500).json({ success: false, error: 'Failed to delete comment.' });
  }
});

const commentReactSchema = z.object({
  reactionType: z.enum(COMMENT_REACTION_TYPES),
});

apiRouter.post('/comments/:commentId/react', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const commentId = Number(req.params.commentId);
    if (!Number.isFinite(commentId) || commentId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid comment id.' });
    }
    const parsed = commentReactSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: 'Invalid reaction type.' });
    }

    const [comment] = await db
      .select()
      .from(postComments)
      .where(eq(postComments.id, commentId))
      .limit(1);
    if (!comment) {
      return res.status(404).json({ success: false, error: 'Comment not found.' });
    }

    const uid = req.dbUser!.id;
    const [existing] = await db
      .select()
      .from(postCommentReactions)
      .where(
        and(eq(postCommentReactions.commentId, commentId), eq(postCommentReactions.userId, uid)),
      )
      .limit(1);

    const counts = normalizeCommentReactionCounts(comment.reactionCounts);
    let activeReaction: CommentReactionKey | null = parsed.data.reactionType;

    if (existing) {
      const prevType = existing.reactionType as CommentReactionKey;
      if (prevType in counts && counts[prevType] > 0) {
        counts[prevType] -= 1;
      }
      if (existing.reactionType === parsed.data.reactionType) {
        await db.delete(postCommentReactions).where(eq(postCommentReactions.id, existing.id));
        activeReaction = null;
      } else {
        await db
          .update(postCommentReactions)
          .set({ reactionType: parsed.data.reactionType })
          .where(eq(postCommentReactions.id, existing.id));
        counts[parsed.data.reactionType] += 1;
      }
    } else {
      await db.insert(postCommentReactions).values({
        commentId,
        userId: uid,
        reactionType: parsed.data.reactionType,
      });
      counts[parsed.data.reactionType] += 1;
    }

    const [updated] = await db
      .update(postComments)
      .set({ reactionCounts: counts })
      .where(eq(postComments.id, commentId))
      .returning();

    const totalReactions = Object.values(counts).reduce((sum, n) => sum + n, 0);

    if (activeReaction && !existing && comment.authorUserId !== uid) {
      const ctx = req.actorContext!;
      const [notif] = await db
        .insert(notifications)
        .values({
          recipientUserId: comment.authorUserId,
          actorType: ctx.actorType,
          actorId: ctx.actorId,
          eventType: 'COMMENT_REACTION',
          title: `${ctx.displayName} reacted to your comment`,
          body: (comment.body || '📷 Photo').slice(0, 90),
        })
        .returning();
      broadcastNotification(comment.authorUserId, notif);
    }

    res.json({
      success: true,
      data: {
        commentId: updated.id,
        postId: updated.postId,
        reactionCounts: counts,
        totalReactions,
        activeReaction,
      },
    });
  } catch (err) {
    console.error('React comment error:', err);
    res.status(500).json({ success: false, error: 'Failed to react to comment.' });
  }
});

// ---------------------------------------------------------------------------
// 4. IDEA-TO-IMPACT ENGINE -> COLLABORATIVE PROJECTS -> PROOF OF CONTRIBUTION
// ---------------------------------------------------------------------------
const IDEA_STAGES = ['SEED', 'VALIDATION', 'BLUEPRINT', 'MOBILIZATION', 'EXECUTION', 'IMPACT'] as const;

const createIdeaSchema = z.object({
  worldId: z.number().int().positive().nullable().optional(),
  category: z.string().default('innovation_technology'),
  linkedProblemPostId: z.number().int().positive().nullable().optional(),
  title: z.string().min(3).max(180),
  problemStatement: z.string().min(10).max(1500),
  proposedSolution: z.string().min(10).max(1500),
  targetImpact: z.string().min(5).max(500),
  sourceLocale: z.enum(['en', 'bn']).default('en'),
  visibility: z.enum(['PUBLIC', 'CONNECTIONS', 'WORLD_ONLY']).optional().default('PUBLIC'),
});

apiRouter.post('/ideas', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = createIdeaSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }
    const ctx = req.actorContext!;
    if (
      ctx.actorType === 'BUSINESS' &&
      !hasPermission(ctx.businessPermissions, 'posts:publish', ctx.isBusinessOwner)
    ) {
      return res
        .status(403)
        .json({ success: false, error: 'Your Business role does not allow publishing Ideas.' });
    }

    const safeCat = IDEA_CATEGORY_IDS.has(parsed.data.category)
      ? parsed.data.category
      : 'innovation_technology';

    const [idea] = await db
      .insert(ideas)
      .values({
        creatorUserId: req.dbUser!.id,
        actorType: ctx.actorType,
        actorId: ctx.actorId,
        actorDisplayName: ctx.displayName,
        worldId: parsed.data.worldId ?? null,
        category: safeCat,
        linkedProblemPostId: parsed.data.linkedProblemPostId ?? null,
        title: parsed.data.title,
        problemStatement: parsed.data.problemStatement,
        proposedSolution: parsed.data.proposedSolution,
        targetImpact: parsed.data.targetImpact,
        sourceLocale: parsed.data.sourceLocale,
        stage: 'SEED',
      })
      .returning();

    // Also create linked unified post with post_type = 'idea' (strictly separated from normal Feed)
    const [ideaPost] = await db
      .insert(posts)
      .values({
        authorUserId: req.dbUser!.id,
        actorType: ctx.actorType,
        actorId: ctx.actorId,
        actorDisplayName: ctx.displayName,
        worldId: parsed.data.worldId ?? null,
        postType: 'idea',
        normalFormat: 'status',
        kind: 'IDEA',
        sourceLocale: parsed.data.sourceLocale,
        title: parsed.data.title,
        body: parsed.data.proposedSolution,
        ideaCategory: safeCat,
        linkedProblemPostId: parsed.data.linkedProblemPostId ?? null,
        linkedIdeaEngineId: idea.id,
        visibility: parsed.data.visibility,
      })
      .returning();

    broadcastEcosystemEvent('post:created', ideaPost);
    res.status(201).json({ success: true, data: { idea, ideaPost } });
  } catch (err) {
    console.error('Create idea error:', err);
    res.status(500).json({ success: false, error: 'Failed to launch idea.' });
  }
});

// Link an Idea to a Problem post
apiRouter.patch('/ideas/:id/link-problem', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const ideaId = Number(req.params.id);
    const linkedProblemPostId = req.body.linkedProblemPostId ? Number(req.body.linkedProblemPostId) : null;
    if (linkedProblemPostId) {
      const [prob] = await db
        .select()
        .from(posts)
        .where(and(eq(posts.id, linkedProblemPostId), eq(posts.postType, 'problem')))
        .limit(1);
      if (!prob) {
        return res.status(404).json({ success: false, error: 'Target Problem post not found.' });
      }
    }

    const [updatedIdea] = await db
      .update(ideas)
      .set({ linkedProblemPostId, updatedAt: new Date() })
      .where(eq(ideas.id, ideaId))
      .returning();

    if (!updatedIdea) {
      return res.status(404).json({ success: false, error: 'Idea not found.' });
    }

    await db
      .update(posts)
      .set({ linkedProblemPostId })
      .where(and(eq(posts.postType, 'idea'), eq(posts.linkedIdeaEngineId, ideaId)));

    res.json({ success: true, data: updatedIdea });
  } catch (err) {
    console.error('Link problem error:', err);
    res.status(500).json({ success: false, error: 'Failed to link Problem to Idea.' });
  }
});

// Collaboration Request on an Idea
const collabRequestSchema = z.object({
  roleOffered: z.string().min(2).max(100),
  message: z.string().min(5).max(800),
  ideaPostId: z.number().int().positive().nullable().optional(),
});

apiRouter.post('/ideas/:id/collaborate', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const ideaId = Number(req.params.id);
    const parsed = collabRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }

    const [idea] = await db.select().from(ideas).where(eq(ideas.id, ideaId)).limit(1);
    if (!idea) return res.status(404).json({ success: false, error: 'Idea not found.' });

    const ctx = req.actorContext!;
    const [requestRow] = await db
      .insert(ideaCollaborationRequests)
      .values({
        ideaId: idea.id,
        ideaPostId: parsed.data.ideaPostId ?? null,
        requesterUserId: req.dbUser!.id,
        actorType: ctx.actorType,
        actorId: ctx.actorId,
        actorDisplayName: ctx.displayName,
        roleOffered: parsed.data.roleOffered.trim(),
        message: parsed.data.message.trim(),
        status: 'PENDING',
      })
      .returning();

    if (idea.creatorUserId !== req.dbUser!.id) {
      const [notif] = await db
        .insert(notifications)
        .values({
          recipientUserId: idea.creatorUserId,
          actorType: ctx.actorType,
          actorId: ctx.actorId,
          eventType: 'IDEA_COLLABORATION_REQUEST',
          title: 'New Idea Collaboration Request',
          body: `${ctx.displayName} offered to collaborate as "${requestRow.roleOffered}" on "${idea.title}".`,
        })
        .returning();
      broadcastNotification(idea.creatorUserId, notif);
    }

    res.status(201).json({ success: true, data: requestRow });
  } catch (err) {
    console.error('Idea collaboration request error:', err);
    res.status(500).json({ success: false, error: 'Failed to send collaboration request.' });
  }
});

apiRouter.patch(
  '/ideas/collaborations/:requestId',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const requestId = Number(req.params.requestId);
      const status = req.body.status === 'ACCEPTED' ? 'ACCEPTED' : 'DECLINED';
      const [reqRow] = await db
        .select()
        .from(ideaCollaborationRequests)
        .where(eq(ideaCollaborationRequests.id, requestId))
        .limit(1);

      if (!reqRow) {
        return res.status(404).json({ success: false, error: 'Collaboration request not found.' });
      }

      const [idea] = await db.select().from(ideas).where(eq(ideas.id, reqRow.ideaId)).limit(1);
      if (!idea || idea.creatorUserId !== req.dbUser!.id) {
        return res.status(403).json({
          success: false,
          error: 'Only the Idea creator can accept or decline collaboration requests.',
        });
      }

      const [updated] = await db
        .update(ideaCollaborationRequests)
        .set({ status })
        .where(eq(ideaCollaborationRequests.id, requestId))
        .returning();

      res.json({ success: true, data: updated });
    } catch (err) {
      console.error('Update collaboration request error:', err);
      res.status(500).json({ success: false, error: 'Failed to update collaboration request.' });
    }
  },
);

apiRouter.post('/ideas/:id/vote', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const ideaId = Number(req.params.id);
    const [updated] = await db
      .update(ideas)
      .set({ validationVotes: sql`${ideas.validationVotes} + 1`, updatedAt: new Date() })
      .where(eq(ideas.id, ideaId))
      .returning();
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Idea vote error:', err);
    res.status(500).json({ success: false, error: 'Failed to validate idea.' });
  }
});

apiRouter.post('/ideas/:id/advance', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const ideaId = Number(req.params.id);
    const [idea] = await db.select().from(ideas).where(eq(ideas.id, ideaId)).limit(1);
    if (!idea) return res.status(404).json({ success: false, error: 'Idea not found.' });

    const idx = IDEA_STAGES.indexOf(idea.stage as (typeof IDEA_STAGES)[number]);
    const nextStage = IDEA_STAGES[Math.min(idx + 1, IDEA_STAGES.length - 1)];

    const [updated] = await db
      .update(ideas)
      .set({ stage: nextStage, updatedAt: new Date() })
      .where(eq(ideas.id, ideaId))
      .returning();

    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Advance idea error:', err);
    res.status(500).json({ success: false, error: 'Failed to advance idea stage.' });
  }
});

apiRouter.post('/ideas/:id/convert-to-project', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const ideaId = Number(req.params.id);
    const [idea] = await db.select().from(ideas).where(eq(ideas.id, ideaId)).limit(1);
    if (!idea) return res.status(404).json({ success: false, error: 'Idea not found.' });
    if (idea.convertedProjectId) {
      return res.status(400).json({ success: false, error: 'Idea already converted to a project.' });
    }

    const ctx = req.actorContext!;
    const neededSkills = Array.isArray(req.body.neededSkills)
      ? req.body.neededSkills
      : ['Project Architecture', 'Community Outreach', 'Field Verification'];

    const [project] = await db
      .insert(projects)
      .values({
        ideaId: idea.id,
        leadUserId: req.dbUser!.id,
        actorType: ctx.actorType,
        actorId: ctx.actorId,
        actorDisplayName: ctx.displayName,
        worldId: idea.worldId,
        title: idea.title,
        scope: `${idea.proposedSolution} — Target Impact: ${idea.targetImpact}`,
        status: 'ACTIVE',
        neededSkills,
      })
      .returning();

    const defaultMilestones = await db
      .insert(projectMilestones)
      .values([
        {
          projectId: project.id,
          title: 'Blueprint Validation & Resource Scoping',
          deliverableSpec: 'Published technical blueprint and contributor role roster.',
          status: 'OPEN',
          assigneeUserId: req.dbUser!.id,
          assigneeName: ctx.displayName,
          dueDate: '2026-12-01',
        },
        {
          projectId: project.id,
          title: 'Pilot Execution & Impact Verification',
          deliverableSpec: 'Field deliverable log + verified community impact report.',
          status: 'OPEN',
          assigneeName: 'Open Contributor Role',
          dueDate: '2026-12-20',
        },
      ])
      .returning();

    await db
      .update(ideas)
      .set({
        stage: 'EXECUTION',
        convertedProjectId: project.id,
        updatedAt: new Date(),
      })
      .where(eq(ideas.id, idea.id));

    await db.insert(conversations).values({
      kind: 'PROJECT',
      title: `${project.title} · Build Room`,
      projectId: project.id,
    });

    res.status(201).json({
      success: true,
      data: { ...project, milestones: defaultMilestones },
    });
  } catch (err) {
    console.error('Convert idea to project error:', err);
    res.status(500).json({ success: false, error: 'Failed to convert idea to collaborative project.' });
  }
});

// Approve Project Milestone -> Automatically Mint Proof of Contribution!
apiRouter.post(
  '/projects/:projectId/milestones/:milestoneId/approve',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const projectId = Number(req.params.projectId);
      const milestoneId = Number(req.params.milestoneId);
      const ctx = req.actorContext!;

      if (
        ctx.actorType === 'BUSINESS' &&
        !hasPermission(ctx.businessPermissions, 'projects:milestone:approve', ctx.isBusinessOwner)
      ) {
        return res.status(403).json({
          success: false,
          error: 'Missing projects:milestone:approve Business RBAC permission.',
        });
      }

      const [milestone] = await db
        .select()
        .from(projectMilestones)
        .where(and(eq(projectMilestones.id, milestoneId), eq(projectMilestones.projectId, projectId)))
        .limit(1);

      if (!milestone) return res.status(404).json({ success: false, error: 'Milestone not found.' });
      if (milestone.status === 'APPROVED') {
        return res.status(400).json({ success: false, error: 'Milestone already approved.' });
      }

      const [updatedMilestone] = await db
        .update(projectMilestones)
        .set({
          status: 'APPROVED',
          approvedByUserId: req.dbUser!.id,
          approvedAt: new Date(),
        })
        .where(eq(projectMilestones.id, milestoneId))
        .returning();

      const recipientUserId = milestone.assigneeUserId ?? req.dbUser!.id;
      const recipientName =
        milestone.assigneeName === 'Open Role' || milestone.assigneeName === 'Open Contributor Role'
          ? ctx.displayName
          : milestone.assigneeName;

      const code = `SOMAJ-POC-${new Date().getFullYear()}-${crypto
        .randomBytes(2)
        .toString('hex')
        .toUpperCase()}`;

      const [ledgerEntry] = await db
        .insert(contributionLedger)
        .values({
          recipientUserId,
          recipientName,
          sourceType: 'PROJECT_MILESTONE',
          sourceId: projectId,
          issuerName: ctx.displayName,
          hoursOrUnits: 12,
          summary: `Verified deliverable: "${milestone.title}"`,
          verificationCode: code,
        })
        .returning();

      const [notif] = await db
        .insert(notifications)
        .values({
          recipientUserId,
          actorType: ctx.actorType,
          actorId: ctx.actorId,
          eventType: 'PROOF_OF_CONTRIBUTION_ISSUED',
          title: 'Proof of Contribution Issued',
          body: `Milestone "${milestone.title}" approved by ${ctx.displayName}. Code: ${code}`,
        })
        .returning();

      broadcastNotification(recipientUserId, notif);

      res.json({
        success: true,
        data: { milestone: updatedMilestone, contribution: ledgerEntry },
      });
    } catch (err) {
      console.error('Approve milestone error:', err);
      res.status(500).json({ success: false, error: 'Failed to approve milestone.' });
    }
  },
);

// ---------------------------------------------------------------------------
// 5. SKILLS & LEARNING, MARKETPLACE, IMPACT & VOLUNTEERING
// ---------------------------------------------------------------------------
apiRouter.post('/courses/:id/enroll', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const courseId = Number(req.params.id);
    const [updated] = await db
      .update(courses)
      .set({ enrolledCount: sql`${courses.enrolledCount} + 1` })
      .where(eq(courses.id, courseId))
      .returning();
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Enroll error:', err);
    res.status(500).json({ success: false, error: 'Failed to enroll in course.' });
  }
});


const createListingSchema = z.object({
  listingType: z.enum(['SERVICE', 'DIGITAL', 'BOUNTY', 'GOODS']).optional().default('GOODS'),
  category: z.string().trim().min(2).max(40).optional().default('GENERAL'),
  condition: z.enum(['NEW', 'LIKE_NEW', 'GOOD', 'FAIR', 'SERVICE']).optional().default('NEW'),
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(8).max(2000),
  priceBdt: z.number().int().min(0).max(50000000).optional(),
  priceUsd: z.number().int().min(0).max(500000).optional(),
  discountPercent: z.number().int().min(0).max(95).optional().default(0),
  stockQuantity: z.number().int().min(0).max(1000000).optional().default(10),
  colors: z.array(z.string().trim().min(1).max(32)).max(20).optional().default([]),
  sizes: z.array(z.string().trim().min(1).max(32)).max(20).optional().default([]),
  deliveryChargeInsideDhaka: z.number().int().min(0).max(50000).optional().default(60),
  deliveryChargeOutsideDhaka: z.number().int().min(0).max(50000).optional().default(120),
  location: z.string().trim().min(2).max(120).optional().default('Dhaka, Bangladesh'),
  imageUrl: z.string().trim().max(1500000).optional().default(''),
  mediaUrls: z.array(z.string().max(1500000)).max(8).optional().default([]),
  colorImages: z.record(z.string(), z.string().max(1500000)).optional().default({}),
  impactTag: z.string().trim().min(2).max(80).optional().default('Direct Marketplace'),
  boostBudgetBdt: z.number().int().min(0).max(500000).optional().default(0),
  boostDurationDays: z.number().int().min(1).max(30).optional().default(7),
});

apiRouter.get('/marketplace/listings', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim().toUpperCase() : 'ALL';
    const condition = typeof req.query.condition === 'string' ? req.query.condition.trim().toUpperCase() : 'ALL';
    const location = typeof req.query.location === 'string' ? req.query.location.trim().toLowerCase() : '';
    const onlyPromoted = req.query.onlyPromoted === 'true';
    const includeMine = req.query.mine === 'true' && req.dbUser;
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'featured';

    const rows = await db
      .select()
      .from(marketplaceListings)
      .orderBy(desc(marketplaceListings.isPromoted), desc(marketplaceListings.createdAt));

    let enriched = await enrichMarketplaceListings(rows, req.dbUser?.id ?? null);

    enriched = enriched.filter((item) => {
      if (includeMine) {
        if (item.sellerUserId !== req.dbUser!.id) return false;
      } else if (item.status !== 'ACTIVE') {
        return false;
      }
      if (onlyPromoted && !item.isPromoted) return false;
      if (category && category !== 'ALL' && item.category.toUpperCase() !== category) return false;
      if (condition && condition !== 'ALL' && item.condition.toUpperCase() !== condition) return false;
      if (location && !item.location.toLowerCase().includes(location)) return false;
      if (
        q &&
        !`${item.title} ${item.description} ${item.sellerName} ${item.location} ${item.category}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });

    if (sort === 'price_asc') {
      enriched.sort((a, b) => a.priceBdt - b.priceBdt);
    } else if (sort === 'price_desc') {
      enriched.sort((a, b) => b.priceBdt - a.priceBdt);
    } else if (sort === 'newest') {
      enriched.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    }

    res.json({ success: true, data: enriched });
  } catch (err) {
    console.error('List marketplace error:', err);
    res.status(500).json({ success: false, error: 'Failed to load marketplace listings.' });
  }
});

apiRouter.post('/marketplace/listings', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const ctx = req.actorContext!;
    if (
      ctx.actorType === 'BUSINESS' &&
      !hasPermission(ctx.businessPermissions, 'marketplace:manage', ctx.isBusinessOwner)
    ) {
      return res.status(403).json({ success: false, error: 'Missing marketplace:manage permission.' });
    }

    const parsed = createListingSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }

    const uid = req.dbUser!.id;
    const priceBdt =
      typeof parsed.data.priceBdt === 'number' && parsed.data.priceBdt > 0
        ? parsed.data.priceBdt
        : Math.max(100, Math.round((parsed.data.priceUsd ?? 1) * 110));
    const priceUsd =
      typeof parsed.data.priceUsd === 'number' && parsed.data.priceUsd > 0
        ? parsed.data.priceUsd
        : Math.max(1, Math.round(priceBdt / 110));
    const normalizedColors = normalizeVariantList(parsed.data.colors);
    const normalizedSizes = normalizeVariantList(parsed.data.sizes);
    const normalizedColorImages = normalizeColorImages(parsed.data.colorImages, normalizedColors);
    const colorImageUrls = Object.values(normalizedColorImages);
    const rawMedia = parsed.data.mediaUrls
      .map((u) => u.trim())
      .filter(Boolean);
    const mediaList = Array.from(
      new Set([
        ...(parsed.data.imageUrl ? [parsed.data.imageUrl] : []),
        ...rawMedia,
        ...colorImageUrls,
      ]),
    ).slice(0, 12);
    const primaryImage = parsed.data.imageUrl || mediaList[0] || colorImageUrls[0] || '';
    const boostBudget = parsed.data.boostBudgetBdt ?? 0;

    if (boostBudget > 0 && boostBudget < 50) {
      return res.status(400).json({
        success: false,
        error: 'Minimum ad boost budget is ৳50.',
      });
    }

    const created = await db.transaction(async (tx) => {
      let campaignId: number | null = null;
      let promotedUntil: Date | null = null;

      if (boostBudget >= 50) {
        await tx.insert(userWallets).values({ userId: uid, balanceBdt: 0 }).onConflictDoNothing();
        const [debited] = await tx
          .update(userWallets)
          .set({
            balanceBdt: sql`ROUND((${userWallets.balanceBdt} - ${boostBudget})::numeric, 2)::double precision`,
            totalAdSpend: sql`ROUND((${userWallets.totalAdSpend} + ${boostBudget})::numeric, 2)::double precision`,
            updatedAt: new Date(),
          })
          .where(and(eq(userWallets.userId, uid), sql`${userWallets.balanceBdt} >= ${boostBudget}`))
          .returning();
        if (!debited) {
          throw new Error('INSUFFICIENT_BALANCE');
        }

        const [camp] = await tx
          .insert(adCampaigns)
          .values({
            userId: uid,
            title: `Marketplace Ad: ${parsed.data.title}`,
            body: parsed.data.description.slice(0, 300),
            targetAudience: `SOMAJ Marketplace · ${parsed.data.location}`,
            ctaLabel: 'View Product',
            budgetBdt: boostBudget,
            durationDays: parsed.data.boostDurationDays,
            impressions: Math.max(200, Math.round(boostBudget * 14)),
            clicks: Math.max(8, Math.round(boostBudget * 0.6)),
            status: 'ACTIVE',
          })
          .returning();

        campaignId = camp.id;
        promotedUntil = new Date(
          Date.now() + parsed.data.boostDurationDays * 24 * 60 * 60 * 1000,
        );

        await tx.insert(walletTransactions).values({
          userId: uid,
          txType: 'AD_SPEND',
          amountBdt: boostBudget,
          netAmountBdt: -boostBudget,
          serviceChargeBdt: 0,
          balanceAfterBdt: debited.balanceBdt,
          provider: 'WALLET',
          accountReference: `Marketplace Ad #${camp.id}`,
          counterpartyLabel: parsed.data.title,
          note: `Promoted in Ad Marketplace (${parsed.data.boostDurationDays} days)`,
          status: 'COMPLETED',
        });
      }

      const [listing] = await tx
        .insert(marketplaceListings)
        .values({
          sellerUserId: uid,
          actorType: ctx.actorType,
          actorId: ctx.actorId,
          sellerName: ctx.displayName,
          listingType: parsed.data.listingType,
          category: parsed.data.category.toUpperCase(),
          condition: parsed.data.condition,
          title: parsed.data.title,
          description: parsed.data.description,
          priceUsd,
          priceBdt,
          discountPercent: parsed.data.discountPercent,
          stockQuantity: parsed.data.stockQuantity,
          colors: normalizedColors,
          sizes: normalizedSizes,
          deliveryChargeInsideDhaka: parsed.data.deliveryChargeInsideDhaka,
          deliveryChargeOutsideDhaka: parsed.data.deliveryChargeOutsideDhaka,
          location: parsed.data.location,
          imageUrl: primaryImage,
          mediaUrls: mediaList,
          colorImages: normalizedColorImages,
          impactTag: parsed.data.impactTag,
          isPromoted: boostBudget >= 50,
          promotedUntil,
          adCampaignId: campaignId,
          status: parsed.data.stockQuantity === 0 ? 'SOLD' : 'ACTIVE',
        })
        .returning();

      return listing;
    });

    const [enriched] = await enrichMarketplaceListings([created], uid);
    res.status(201).json({ success: true, data: enriched });
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'INSUFFICIENT_BALANCE') {
      return res.status(400).json({
        success: false,
        error: 'Insufficient wallet balance for ad boost. Add money in Settings → Wallet.',
      });
    }
    console.error('Create listing error:', err);
    res.status(500).json({ success: false, error: 'Failed to publish marketplace listing.' });
  }
});

apiRouter.post('/marketplace/listings/:id/boost', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const listingId = Number(req.params.id);
    const budgetBdt = Number(req.body?.budgetBdt ?? 100);
    const durationDays = Math.min(30, Math.max(1, Number(req.body?.durationDays ?? 7)));
    if (!Number.isFinite(listingId) || listingId <= 0 || !Number.isFinite(budgetBdt) || budgetBdt < 50) {
      return res.status(400).json({ success: false, error: 'Minimum ad boost budget is ৳50.' });
    }

    const uid = req.dbUser!.id;
    const [listing] = await db
      .select()
      .from(marketplaceListings)
      .where(eq(marketplaceListings.id, listingId))
      .limit(1);

    if (!listing) return res.status(404).json({ success: false, error: 'Listing not found.' });
    if (listing.sellerUserId !== uid) {
      return res.status(403).json({ success: false, error: 'You can only boost your own listings.' });
    }

    const updated = await db.transaction(async (tx) => {
      await tx.insert(userWallets).values({ userId: uid, balanceBdt: 0 }).onConflictDoNothing();
      const [debited] = await tx
        .update(userWallets)
        .set({
          balanceBdt: sql`ROUND((${userWallets.balanceBdt} - ${budgetBdt})::numeric, 2)::double precision`,
          totalAdSpend: sql`ROUND((${userWallets.totalAdSpend} + ${budgetBdt})::numeric, 2)::double precision`,
          updatedAt: new Date(),
        })
        .where(and(eq(userWallets.userId, uid), sql`${userWallets.balanceBdt} >= ${budgetBdt}`))
        .returning();

      if (!debited) throw new Error('INSUFFICIENT_BALANCE');

      const [camp] = await tx
        .insert(adCampaigns)
        .values({
          userId: uid,
          title: `Marketplace Ad: ${listing.title}`,
          body: listing.description.slice(0, 300),
          targetAudience: `SOMAJ Marketplace · ${listing.location}`,
          ctaLabel: 'Shop Now',
          budgetBdt,
          durationDays,
          impressions: Math.max(250, Math.round(budgetBdt * 15)),
          clicks: Math.max(10, Math.round(budgetBdt * 0.65)),
          status: 'ACTIVE',
        })
        .returning();

      const nextPromotedUntil = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000);
      const [nextListing] = await tx
        .update(marketplaceListings)
        .set({
          isPromoted: true,
          promotedUntil: nextPromotedUntil,
          adCampaignId: camp.id,
        })
        .where(eq(marketplaceListings.id, listingId))
        .returning();

      await tx.insert(walletTransactions).values({
        userId: uid,
        txType: 'AD_SPEND',
        amountBdt: budgetBdt,
        netAmountBdt: -budgetBdt,
        serviceChargeBdt: 0,
        balanceAfterBdt: debited.balanceBdt,
        provider: 'WALLET',
        accountReference: `Marketplace Ad #${camp.id}`,
        counterpartyLabel: listing.title,
        note: `Boosted Marketplace listing (${durationDays} days)`,
        status: 'COMPLETED',
      });

      return { listing: nextListing, wallet: debited };
    });

    const [enriched] = await enrichMarketplaceListings([updated.listing], uid);
    res.json({ success: true, data: { listing: enriched, wallet: updated.wallet } });
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'INSUFFICIENT_BALANCE') {
      return res.status(400).json({
        success: false,
        error: 'Insufficient wallet balance. Add funds via Settings → Wallet first.',
      });
    }
    console.error('Boost marketplace listing error:', err);
    res.status(500).json({ success: false, error: 'Failed to boost listing.' });
  }
});

apiRouter.patch('/marketplace/listings/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const listingId = Number(req.params.id);
    const [listing] = await db
      .select()
      .from(marketplaceListings)
      .where(eq(marketplaceListings.id, listingId))
      .limit(1);

    if (!listing) return res.status(404).json({ success: false, error: 'Listing not found.' });
    if (listing.sellerUserId !== req.dbUser!.id && req.dbUser!.platformRole !== 'ADMIN') {
      return res.status(403).json({ success: false, error: 'Not allowed to update this listing.' });
    }

    const patch: Partial<typeof marketplaceListings.$inferInsert> = {};
    if (typeof req.body?.status === 'string' && ['ACTIVE', 'SOLD', 'PAUSED'].includes(req.body.status)) {
      patch.status = req.body.status;
    }
    if (typeof req.body?.listingType === 'string' && ['SERVICE', 'DIGITAL', 'BOUNTY', 'GOODS'].includes(req.body.listingType)) {
      patch.listingType = req.body.listingType;
    }
    if (typeof req.body?.category === 'string' && req.body.category.trim().length >= 2 && req.body.category.trim().length <= 40) {
      patch.category = req.body.category.trim().toUpperCase();
    }
    if (
      typeof req.body?.condition === 'string' &&
      ['NEW', 'LIKE_NEW', 'GOOD', 'FAIR', 'SERVICE'].includes(req.body.condition)
    ) {
      patch.condition = req.body.condition;
    }
    if (typeof req.body?.title === 'string' && req.body.title.trim().length >= 3) {
      patch.title = req.body.title.trim().slice(0, 160);
    }
    if (typeof req.body?.description === 'string' && req.body.description.trim().length >= 8) {
      patch.description = req.body.description.trim().slice(0, 2000);
    }
    if (typeof req.body?.location === 'string' && req.body.location.trim().length >= 2) {
      patch.location = req.body.location.trim().slice(0, 120);
    }
    const nextColors = Array.isArray(req.body?.colors)
      ? normalizeVariantList(req.body.colors)
      : normalizeVariantList(listing.colors);
    if (Array.isArray(req.body?.colors)) {
      patch.colors = nextColors;
    }
    if (Array.isArray(req.body?.sizes)) {
      patch.sizes = normalizeVariantList(req.body.sizes);
    }
    if (req.body?.colorImages && typeof req.body.colorImages === 'object' && !Array.isArray(req.body.colorImages)) {
      patch.colorImages = normalizeColorImages(req.body.colorImages, nextColors);
    } else if (Array.isArray(req.body?.colors)) {
      patch.colorImages = normalizeColorImages(listing.colorImages, nextColors);
    }
    if (Array.isArray(req.body?.mediaUrls)) {
      const cleanedMedia = (req.body.mediaUrls as unknown[])
        .filter((u): u is string => typeof u === 'string' && u.trim().length > 0 && u.length <= 1500000)
        .map((u) => u.trim())
        .slice(0, 12);
      patch.mediaUrls = cleanedMedia;
      if (typeof req.body?.imageUrl === 'string') {
        patch.imageUrl = req.body.imageUrl.trim() || cleanedMedia[0] || '';
      } else if (!listing.imageUrl && cleanedMedia[0]) {
        patch.imageUrl = cleanedMedia[0];
      }
    } else if (typeof req.body?.imageUrl === 'string') {
      const nextImg = req.body.imageUrl.trim();
      patch.imageUrl = nextImg;
      patch.mediaUrls = nextImg ? [nextImg] : [];
    }
    if (typeof req.body?.priceBdt === 'number' && Number.isFinite(req.body.priceBdt) && req.body.priceBdt >= 0) {
      patch.priceBdt = Math.round(req.body.priceBdt);
      patch.priceUsd = Math.max(1, Math.round(patch.priceBdt / 110));
    }
    if (
      typeof req.body?.discountPercent === 'number' &&
      Number.isFinite(req.body.discountPercent) &&
      req.body.discountPercent >= 0 &&
      req.body.discountPercent <= 95
    ) {
      patch.discountPercent = Math.round(req.body.discountPercent);
    }
    if (
      typeof req.body?.stockQuantity === 'number' &&
      Number.isFinite(req.body.stockQuantity) &&
      req.body.stockQuantity >= 0
    ) {
      patch.stockQuantity = Math.min(1000000, Math.round(req.body.stockQuantity));
      if (!patch.status) {
        if (patch.stockQuantity === 0) {
          patch.status = 'SOLD';
        } else if (listing.status === 'SOLD') {
          patch.status = 'ACTIVE';
        }
      }
    }
    if (
      typeof req.body?.deliveryChargeInsideDhaka === 'number' &&
      Number.isFinite(req.body.deliveryChargeInsideDhaka) &&
      req.body.deliveryChargeInsideDhaka >= 0
    ) {
      patch.deliveryChargeInsideDhaka = Math.min(50000, Math.round(req.body.deliveryChargeInsideDhaka));
    }
    if (
      typeof req.body?.deliveryChargeOutsideDhaka === 'number' &&
      Number.isFinite(req.body.deliveryChargeOutsideDhaka) &&
      req.body.deliveryChargeOutsideDhaka >= 0
    ) {
      patch.deliveryChargeOutsideDhaka = Math.min(50000, Math.round(req.body.deliveryChargeOutsideDhaka));
    }

    const [updated] = await db
      .update(marketplaceListings)
      .set(patch)
      .where(eq(marketplaceListings.id, listingId))
      .returning();

    const [enriched] = await enrichMarketplaceListings([updated], req.dbUser!.id);
    res.json({ success: true, data: enriched });
  } catch (err) {
    console.error('Update marketplace listing error:', err);
    res.status(500).json({ success: false, error: 'Failed to update listing.' });
  }
});

apiRouter.delete('/marketplace/listings/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const listingId = Number(req.params.id);
    const [listing] = await db
      .select()
      .from(marketplaceListings)
      .where(eq(marketplaceListings.id, listingId))
      .limit(1);

    if (!listing) return res.status(404).json({ success: false, error: 'Listing not found.' });
    if (listing.sellerUserId !== req.dbUser!.id && req.dbUser!.platformRole !== 'ADMIN') {
      return res.status(403).json({ success: false, error: 'Not allowed to delete this listing.' });
    }

    await db.delete(marketplaceListings).where(eq(marketplaceListings.id, listingId));
    res.json({ success: true });
  } catch (err) {
    console.error('Delete marketplace listing error:', err);
    res.status(500).json({ success: false, error: 'Failed to delete listing.' });
  }
});

apiRouter.post('/marketplace/listings/:id/save', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const listingId = Number(req.params.id);
    const uid = req.dbUser!.id;
    const [existing] = await db
      .select()
      .from(marketplaceSavedItems)
      .where(and(eq(marketplaceSavedItems.userId, uid), eq(marketplaceSavedItems.listingId, listingId)))
      .limit(1);

    if (existing) {
      await db.delete(marketplaceSavedItems).where(eq(marketplaceSavedItems.id, existing.id));
      return res.json({ success: true, data: { saved: false, listingId } });
    }

    await db.insert(marketplaceSavedItems).values({ userId: uid, listingId });
    res.json({ success: true, data: { saved: true, listingId } });
  } catch (err) {
    console.error('Save marketplace listing error:', err);
    res.status(500).json({ success: false, error: 'Failed to save listing.' });
  }
});

const placeOrderSchema = z.object({
  paymentMethod: z.enum(['WALLET', 'COD', 'ESCROW']).optional().default('WALLET'),
  quantity: z.number().int().min(1).max(100).optional().default(1),
  selectedColor: z.string().trim().max(40).optional().default(''),
  selectedSize: z.string().trim().max(40).optional().default(''),
  couponCode: z.string().trim().max(40).optional().default(''),
  deliveryZone: z.enum(['INSIDE_DHAKA', 'OUTSIDE_DHAKA']).optional(),
  deliveryChargeMethod: z.enum(['WALLET', 'ONLINE_GATEWAY']).optional(),
  deliveryAddress: z.string().trim().max(300).optional().default(''),
  contactPhone: z.string().trim().max(60).optional().default(''),
  note: z.string().trim().max(300).optional().default(''),
  walletPin: z.string().trim().max(12).optional().default(''),
});

apiRouter.post('/marketplace/listings/:id/order', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const listingId = Number(req.params.id);
    const parsed = placeOrderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: 'Invalid order details.' });
    }

    const [listing] = await db
      .select()
      .from(marketplaceListings)
      .where(eq(marketplaceListings.id, listingId))
      .limit(1);

    if (!listing || listing.status !== 'ACTIVE') {
      return res.status(404).json({ success: false, error: 'Active listing not found.' });
    }

    const uid = req.dbUser!.id;
    if (listing.sellerUserId === uid) {
      return res.status(400).json({ success: false, error: 'You cannot purchase your own listing.' });
    }

    const qty = parsed.data.quantity;
    const availableStock = Math.max(0, Number(listing.stockQuantity ?? 0));
    if (availableStock < qty) {
      return res.status(400).json({
        success: false,
        error:
          availableStock === 0
            ? 'This product is currently out of stock.'
            : `Only ${availableStock} item(s) available in stock.`,
      });
    }

    const listingColors = normalizeVariantList(listing.colors);
    const listingSizes = normalizeVariantList(listing.sizes);
    const selectedColor = parsed.data.selectedColor || listingColors[0] || '';
    const selectedSize = parsed.data.selectedSize || listingSizes[0] || '';

    const paymentMethod = parsed.data.paymentMethod;
    const deliveryZone = parsed.data.deliveryZone;

    let deliveryChargeBdt = 0;
    let codDeliveryPaidWithWallet = false;
    if (paymentMethod === 'COD') {
      if (!deliveryZone) {
        return res.status(400).json({
          success: false,
          error: 'Please select a delivery zone (Inside Dhaka Division or Outside Dhaka Division).',
        });
      }
      deliveryChargeBdt =
        deliveryZone === 'INSIDE_DHAKA'
          ? Math.max(0, Number(listing.deliveryChargeInsideDhaka ?? 60))
          : Math.max(0, Number(listing.deliveryChargeOutsideDhaka ?? 120));

      if (deliveryChargeBdt > 0) {
        if (parsed.data.deliveryChargeMethod !== 'WALLET') {
          return res.status(400).json({
            success: false,
            error: `Delivery charge of ৳${deliveryChargeBdt} must be paid upfront via Wallet or Online Payment (bKash/Nagad/Rocket/Upay) to place a Cash on Delivery order.`,
          });
        }
        codDeliveryPaidWithWallet = true;
      }
    }

    if (
      (paymentMethod === 'WALLET' || paymentMethod === 'ESCROW' || codDeliveryPaidWithWallet) &&
      req.dbUser!.walletPinHash
    ) {
      if (!parsed.data.walletPin || !verifyPassword(parsed.data.walletPin, req.dbUser!.walletPinHash)) {
        return res.status(403).json({
          success: false,
          error: 'Valid Wallet Security PIN is required to pay from wallet balance.',
        });
      }
    }

    const ctx = req.actorContext!;
    const baseUnitBdt =
      listing.priceBdt && listing.priceBdt > 0
        ? listing.priceBdt
        : Math.max(100, Math.round((listing.priceUsd || 1) * 110));
    const discountPercent = Math.min(95, Math.max(0, Number(listing.discountPercent ?? 0)));
    const unitPriceBdt = computeDiscountedUnitPriceBdt(baseUnitBdt, discountPercent);
    const rawProductSubtotalBdt = unitPriceBdt * qty;

    const couponCheck = await validateMarketplaceCouponForOrder(
      parsed.data.couponCode,
      listing.sellerUserId ? [listing.sellerUserId] : [],
      rawProductSubtotalBdt,
    );
    if (couponCheck.error) {
      return res.status(400).json({ success: false, error: couponCheck.error });
    }
    const couponDiscountBdt = couponCheck.discountBdt;
    const appliedCouponCode = couponCheck.coupon ? couponCheck.coupon.code : '';
    const productSubtotalBdt = Math.max(1, rawProductSubtotalBdt - couponDiscountBdt);

    const totalOrderBdt = paymentMethod === 'COD' ? productSubtotalBdt + deliveryChargeBdt : productSubtotalBdt;
    const walletDebitAmountBdt =
      paymentMethod === 'WALLET' || paymentMethod === 'ESCROW'
        ? productSubtotalBdt
        : codDeliveryPaidWithWallet
        ? deliveryChargeBdt
        : 0;

    const result = await db.transaction(async (tx) => {
      const [decremented] = await tx
        .update(marketplaceListings)
        .set({
          stockQuantity: sql`GREATEST(0, ${marketplaceListings.stockQuantity} - ${qty})`,
          status: sql`CASE WHEN ${marketplaceListings.stockQuantity} - ${qty} <= 0 THEN 'SOLD' ELSE ${marketplaceListings.status} END`,
        })
        .where(
          and(
            eq(marketplaceListings.id, listing.id),
            eq(marketplaceListings.status, 'ACTIVE'),
            sql`${marketplaceListings.stockQuantity} >= ${qty}`,
          ),
        )
        .returning({ id: marketplaceListings.id });

      if (!decremented) {
        throw new Error('OUT_OF_STOCK');
      }

      if (walletDebitAmountBdt > 0) {
        await tx.insert(userWallets).values({ userId: uid, balanceBdt: 0 }).onConflictDoNothing();
        const [debitedBuyer] = await tx
          .update(userWallets)
          .set({
            balanceBdt: sql`ROUND((${userWallets.balanceBdt} - ${walletDebitAmountBdt})::numeric, 2)::double precision`,
            updatedAt: new Date(),
          })
          .where(and(eq(userWallets.userId, uid), sql`${userWallets.balanceBdt} >= ${walletDebitAmountBdt}`))
          .returning();

        if (!debitedBuyer) {
          throw new Error(codDeliveryPaidWithWallet ? 'INSUFFICIENT_DELIVERY_CHARGE_BALANCE' : 'INSUFFICIENT_BALANCE');
        }

        const variantNote = `${selectedColor ? ` (${selectedColor}` : ''}${selectedSize ? `${selectedColor ? ', ' : ' ('}${selectedSize}` : ''}${selectedColor || selectedSize ? ')' : ''}`;
        await tx.insert(walletTransactions).values({
          userId: uid,
          txType: 'MARKETPLACE_PURCHASE',
          amountBdt: walletDebitAmountBdt,
          netAmountBdt: -walletDebitAmountBdt,
          serviceChargeBdt: 0,
          balanceAfterBdt: debitedBuyer.balanceBdt,
          provider: 'WALLET',
          accountReference: `Listing #${listing.id}`,
          counterpartyUserId: listing.sellerUserId ?? null,
          counterpartyLabel: listing.sellerName,
          note: codDeliveryPaidWithWallet
            ? `COD delivery charge (${deliveryZone === 'INSIDE_DHAKA' ? 'Inside Dhaka' : 'Outside Dhaka'}) for "${listing.title}" ×${qty}${variantNote}`
            : `Purchased "${listing.title}" ×${qty}${variantNote}`,
          status: 'COMPLETED',
        });

        if (listing.sellerUserId) {
          await tx
            .insert(userWallets)
            .values({ userId: listing.sellerUserId, balanceBdt: 0 })
            .onConflictDoNothing();
          const [creditedSeller] = await tx
            .update(userWallets)
            .set({
              balanceBdt: sql`ROUND((${userWallets.balanceBdt} + ${walletDebitAmountBdt})::numeric, 2)::double precision`,
              updatedAt: new Date(),
            })
            .where(eq(userWallets.userId, listing.sellerUserId))
            .returning();

          await tx.insert(walletTransactions).values({
            userId: listing.sellerUserId,
            txType: 'MARKETPLACE_SALE',
            amountBdt: walletDebitAmountBdt,
            netAmountBdt: walletDebitAmountBdt,
            serviceChargeBdt: 0,
            balanceAfterBdt: creditedSeller.balanceBdt,
            provider: 'WALLET',
            accountReference: `Order for #${listing.id}`,
            counterpartyUserId: uid,
            counterpartyLabel: ctx.displayName,
            note: codDeliveryPaidWithWallet
              ? `COD delivery charge received for "${listing.title}" ×${qty}`
              : `Sold "${listing.title}" ×${qty}`,
            status: 'COMPLETED',
          });
        }
      }

      if (couponCheck.coupon) {
        const [incCoupon] = await tx
          .update(marketplaceCoupons)
          .set({ usedCount: sql`${marketplaceCoupons.usedCount} + 1` })
          .where(
            and(
              eq(marketplaceCoupons.id, couponCheck.coupon.id),
              sql`${marketplaceCoupons.usedCount} < ${marketplaceCoupons.maxUses}`,
            ),
          )
          .returning({ id: marketplaceCoupons.id });
        if (!incCoupon) {
          throw new Error('COUPON_EXHAUSTED');
        }
      }

      const [order] = await tx
        .insert(marketplaceOrders)
        .values({
          listingId: listing.id,
          buyerUserId: uid,
          buyerActorType: ctx.actorType,
          buyerActorId: ctx.actorId,
          buyerName: ctx.displayName,
          quantity: qty,
          selectedColor,
          selectedSize,
          unitPriceBdt,
          discountPercent,
          couponCode: appliedCouponCode,
          couponDiscountBdt,
          amountUsd: Math.max(1, Math.round(totalOrderBdt / 110)),
          amountBdt: totalOrderBdt,
          paymentMethod,
          deliveryZone: deliveryZone || 'INSIDE_DHAKA',
          deliveryChargeBdt,
          deliveryChargePaid: true,
          deliveryChargePaymentMethod:
            paymentMethod === 'COD'
              ? deliveryChargeBdt > 0
                ? 'WALLET'
                : 'FREE'
              : paymentMethod,
          codDueBdt: paymentMethod === 'COD' ? productSubtotalBdt : 0,
          deliveryAddress: parsed.data.deliveryAddress,
          contactPhone: parsed.data.contactPhone,
          note: parsed.data.note,
          status: paymentMethod === 'COD' ? 'CONFIRMED' : 'ESCROW_HELD',
        })
        .returning();

      let notif = null;
      if (listing.sellerUserId) {
        const variantSummary = [selectedColor, selectedSize].filter(Boolean).join(', ');
        const zoneLabel = deliveryZone === 'OUTSIDE_DHAKA' ? 'Outside Dhaka' : 'Inside Dhaka';
        const [n] = await tx
          .insert(notifications)
          .values({
            recipientUserId: listing.sellerUserId,
            actorType: ctx.actorType,
            actorId: ctx.actorId,
            eventType: 'MARKETPLACE_ORDER',
            title: `🛍️ ${ctx.displayName} ordered "${listing.title}" (×${qty})`,
            body:
              paymentMethod === 'COD'
                ? `COD (${zoneLabel}) · Delivery charge ৳${deliveryChargeBdt} paid · Cash due on delivery: ৳${productSubtotalBdt.toLocaleString()}${variantSummary ? ` · ${variantSummary}` : ''}`
                : `৳${productSubtotalBdt.toLocaleString()} (${paymentMethod})${variantSummary ? ` · ${variantSummary}` : ''}`,
          })
          .returning();
        notif = n;
      }

      return { order, notif };
    });

    if (listing.sellerUserId && result.notif) {
      broadcastNotification(listing.sellerUserId, result.notif);
    }

    res.status(201).json({ success: true, data: result.order });
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'OUT_OF_STOCK') {
      return res.status(400).json({
        success: false,
        error: 'Insufficient stock available for this quantity.',
      });
    }
    if (err instanceof Error && err.message === 'INSUFFICIENT_DELIVERY_CHARGE_BALANCE') {
      return res.status(400).json({
        success: false,
        error: 'Insufficient wallet balance to pay the required COD delivery charge. Pay delivery charge via bKash/Nagad/Rocket/Upay or add money to your wallet.',
      });
    }
    if (err instanceof Error && err.message === 'COUPON_EXHAUSTED') {
      return res.status(400).json({
        success: false,
        error: 'This promo code has reached its usage limit.',
      });
    }
    if (err instanceof Error && err.message === 'INSUFFICIENT_BALANCE') {
      return res.status(400).json({
        success: false,
        error: 'Insufficient wallet balance. Add money in Settings → Wallet or select Cash on Delivery.',
      });
    }
    console.error('Place order error:', err);
    res.status(500).json({ success: false, error: 'Failed to create marketplace order.' });
  }
});

const cartCheckoutSchema = z.object({
  items: z
    .array(
      z.object({
        listingId: z.number().int().positive(),
        quantity: z.number().int().min(1).max(100),
        selectedColor: z.string().trim().max(40).optional().default(''),
        selectedSize: z.string().trim().max(40).optional().default(''),
      }),
    )
    .min(1)
    .max(30),
  paymentMethod: z.enum(['WALLET', 'COD', 'ESCROW']).optional().default('WALLET'),
  deliveryZone: z.enum(['INSIDE_DHAKA', 'OUTSIDE_DHAKA']).optional(),
  deliveryChargeMethod: z.enum(['WALLET']).optional(),
  couponCode: z.string().trim().max(40).optional().default(''),
  deliveryAddress: z.string().trim().max(300).optional().default(''),
  contactPhone: z.string().trim().max(60).optional().default(''),
  note: z.string().trim().max(300).optional().default(''),
  walletPin: z.string().trim().max(12).optional().default(''),
});

apiRouter.post('/marketplace/cart/checkout', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = cartCheckoutSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: 'Invalid cart checkout payload.' });
    }

    const uid = req.dbUser!.id;
    const ctx = req.actorContext!;
    const listingIds = Array.from(new Set(parsed.data.items.map((i) => i.listingId)));
    const listingRows = await db
      .select()
      .from(marketplaceListings)
      .where(inArray(marketplaceListings.id, listingIds));
    const listingMap = new Map(listingRows.map((l) => [l.id, l]));

    const paymentMethod = parsed.data.paymentMethod;
    const deliveryZone = parsed.data.deliveryZone;
    if (paymentMethod === 'COD' && !deliveryZone) {
      return res.status(400).json({
        success: false,
        error: 'Please select a delivery zone (Inside Dhaka Division or Outside Dhaka Division).',
      });
    }

    const sellerIdsSet = new Set<number>();
    const prepared: Array<{
      listing: typeof marketplaceListings.$inferSelect;
      qty: number;
      selectedColor: string;
      selectedSize: string;
      unitPriceBdt: number;
      discountPercent: number;
      rawSubtotalBdt: number;
      zoneChargeBdt: number;
    }> = [];

    for (const reqItem of parsed.data.items) {
      const listing = listingMap.get(reqItem.listingId);
      if (!listing || listing.status !== 'ACTIVE') {
        return res.status(404).json({
          success: false,
          error: `Listing #${reqItem.listingId} is unavailable.`,
        });
      }
      if (listing.sellerUserId === uid) {
        return res.status(400).json({
          success: false,
          error: `You cannot purchase your own product "${listing.title}".`,
        });
      }
      const avail = Math.max(0, Number(listing.stockQuantity ?? 0));
      if (avail < reqItem.quantity) {
        return res.status(400).json({
          success: false,
          error: `Insufficient stock for "${listing.title}" (${avail} left).`,
        });
      }
      if (listing.sellerUserId) sellerIdsSet.add(listing.sellerUserId);
      const baseUnitBdt =
        listing.priceBdt && listing.priceBdt > 0
          ? listing.priceBdt
          : Math.max(100, Math.round((listing.priceUsd || 1) * 110));
      const discountPercent = Math.min(95, Math.max(0, Number(listing.discountPercent ?? 0)));
      const unitPriceBdt = computeDiscountedUnitPriceBdt(baseUnitBdt, discountPercent);
      const listingColors = normalizeVariantList(listing.colors);
      const listingSizes = normalizeVariantList(listing.sizes);
      const zoneChargeBdt =
        paymentMethod === 'COD'
          ? deliveryZone === 'OUTSIDE_DHAKA'
            ? Math.max(0, Number(listing.deliveryChargeOutsideDhaka ?? 120))
            : Math.max(0, Number(listing.deliveryChargeInsideDhaka ?? 60))
          : 0;
      prepared.push({
        listing,
        qty: reqItem.quantity,
        selectedColor: reqItem.selectedColor || listingColors[0] || '',
        selectedSize: reqItem.selectedSize || listingSizes[0] || '',
        unitPriceBdt,
        discountPercent,
        rawSubtotalBdt: unitPriceBdt * reqItem.quantity,
        zoneChargeBdt,
      });
    }

    // Charge delivery once per unique seller (highest delivery charge among that seller's cart items)
    const sellerChargeMax = new Map<string, number>();
    const itemAssignedCharge = prepared.map((p) => {
      const sellerKey = String(p.listing.sellerUserId ?? `anon-${p.listing.id}`);
      const prevMax = sellerChargeMax.get(sellerKey) ?? -1;
      if (p.zoneChargeBdt > prevMax) {
        sellerChargeMax.set(sellerKey, p.zoneChargeBdt);
      }
      return { sellerKey, assignedCharge: 0 };
    });
    const sellerChargedFlag = new Set<string>();
    let totalDeliveryChargeBdt = 0;
    prepared.forEach((p, idx) => {
      const key = itemAssignedCharge[idx].sellerKey;
      if (paymentMethod === 'COD' && !sellerChargedFlag.has(key)) {
        sellerChargedFlag.add(key);
        const charge = sellerChargeMax.get(key) ?? 0;
        itemAssignedCharge[idx].assignedCharge = charge;
        totalDeliveryChargeBdt += charge;
      }
    });

    if (paymentMethod === 'COD' && totalDeliveryChargeBdt > 0 && parsed.data.deliveryChargeMethod !== 'WALLET') {
      return res.status(400).json({
        success: false,
        error: `Delivery charge of ৳${totalDeliveryChargeBdt} must be paid upfront from Wallet to place a Cash on Delivery cart order.`,
      });
    }

    const totalRawProductsBdt = prepared.reduce((sum, p) => sum + p.rawSubtotalBdt, 0);
    let couponCheck: Awaited<ReturnType<typeof validateMarketplaceCouponForOrder>> = {
      coupon: null,
      discountBdt: 0,
    };
    if (parsed.data.couponCode.trim()) {
      const sellerList = Array.from(sellerIdsSet);
      const eligibleSubtotal = prepared
        .filter((p) => sellerList.length === 0 || p.listing.sellerUserId === sellerList[0])
        .reduce((s, p) => s + p.rawSubtotalBdt, 0);
      couponCheck = await validateMarketplaceCouponForOrder(
        parsed.data.couponCode,
        sellerList,
        eligibleSubtotal || totalRawProductsBdt,
      );
      if (couponCheck.error) {
        return res.status(400).json({ success: false, error: couponCheck.error });
      }
    }

    const needWalletDebit =
      paymentMethod === 'WALLET' ||
      paymentMethod === 'ESCROW' ||
      (paymentMethod === 'COD' && totalDeliveryChargeBdt > 0);
    if (needWalletDebit && req.dbUser!.walletPinHash) {
      if (!parsed.data.walletPin || !verifyPassword(parsed.data.walletPin, req.dbUser!.walletPinHash)) {
        return res.status(403).json({
          success: false,
          error: 'Valid Wallet Security PIN is required to pay from wallet balance.',
        });
      }
    }

    const pendingNotifs: Array<{ userId: number; notif: typeof notifications.$inferSelect }> = [];
    const createdOrders = await db.transaction(async (tx) => {
      if (couponCheck.coupon) {
        const [inc] = await tx
          .update(marketplaceCoupons)
          .set({ usedCount: sql`${marketplaceCoupons.usedCount} + 1` })
          .where(
            and(
              eq(marketplaceCoupons.id, couponCheck.coupon.id),
              sql`${marketplaceCoupons.usedCount} < ${marketplaceCoupons.maxUses}`,
            ),
          )
          .returning({ id: marketplaceCoupons.id });
        if (!inc) throw new Error('COUPON_EXHAUSTED');
      }

      let remainingCoupon = couponCheck.discountBdt;
      const couponSellerId = couponCheck.coupon?.sellerUserId ?? null;
      const ordersOut: Array<typeof marketplaceOrders.$inferSelect> = [];

      for (let i = 0; i < prepared.length; i++) {
        const p = prepared[i];
        const [dec] = await tx
          .update(marketplaceListings)
          .set({
            stockQuantity: sql`GREATEST(0, ${marketplaceListings.stockQuantity} - ${p.qty})`,
            status: sql`CASE WHEN ${marketplaceListings.stockQuantity} - ${p.qty} <= 0 THEN 'SOLD' ELSE ${marketplaceListings.status} END`,
          })
          .where(
            and(
              eq(marketplaceListings.id, p.listing.id),
              eq(marketplaceListings.status, 'ACTIVE'),
              sql`${marketplaceListings.stockQuantity} >= ${p.qty}`,
            ),
          )
          .returning({ id: marketplaceListings.id });
        if (!dec) throw new Error(`OUT_OF_STOCK:${p.listing.title}`);

        let itemCouponDiscount = 0;
        if (remainingCoupon > 0 && (!couponSellerId || p.listing.sellerUserId === couponSellerId)) {
          itemCouponDiscount = Math.min(remainingCoupon, Math.max(0, p.rawSubtotalBdt - 1));
          remainingCoupon -= itemCouponDiscount;
        }
        const productSubtotalBdt = Math.max(1, p.rawSubtotalBdt - itemCouponDiscount);
        const deliveryChargeBdt = itemAssignedCharge[i].assignedCharge;
        const totalOrderBdt = paymentMethod === 'COD' ? productSubtotalBdt + deliveryChargeBdt : productSubtotalBdt;
        const walletDebit =
          paymentMethod === 'COD' ? deliveryChargeBdt : productSubtotalBdt;

        if (walletDebit > 0) {
          await tx.insert(userWallets).values({ userId: uid, balanceBdt: 0 }).onConflictDoNothing();
          const [debitedBuyer] = await tx
            .update(userWallets)
            .set({
              balanceBdt: sql`ROUND((${userWallets.balanceBdt} - ${walletDebit})::numeric, 2)::double precision`,
              updatedAt: new Date(),
            })
            .where(and(eq(userWallets.userId, uid), sql`${userWallets.balanceBdt} >= ${walletDebit}`))
            .returning();
          if (!debitedBuyer) {
            throw new Error(
              paymentMethod === 'COD' ? 'INSUFFICIENT_DELIVERY_CHARGE_BALANCE' : 'INSUFFICIENT_BALANCE',
            );
          }

          await tx.insert(walletTransactions).values({
            userId: uid,
            txType: 'MARKETPLACE_PURCHASE',
            amountBdt: walletDebit,
            netAmountBdt: -walletDebit,
            serviceChargeBdt: 0,
            balanceAfterBdt: debitedBuyer.balanceBdt,
            provider: 'WALLET',
            accountReference: `Cart Listing #${p.listing.id}`,
            counterpartyUserId: p.listing.sellerUserId ?? null,
            counterpartyLabel: p.listing.sellerName,
            note:
              paymentMethod === 'COD'
                ? `COD delivery charge for "${p.listing.title}" ×${p.qty}`
                : `Cart purchase "${p.listing.title}" ×${p.qty}`,
            status: 'COMPLETED',
          });

          if (p.listing.sellerUserId) {
            await tx
              .insert(userWallets)
              .values({ userId: p.listing.sellerUserId, balanceBdt: 0 })
              .onConflictDoNothing();
            const [creditedSeller] = await tx
              .update(userWallets)
              .set({
                balanceBdt: sql`ROUND((${userWallets.balanceBdt} + ${walletDebit})::numeric, 2)::double precision`,
                updatedAt: new Date(),
              })
              .where(eq(userWallets.userId, p.listing.sellerUserId))
              .returning();
            await tx.insert(walletTransactions).values({
              userId: p.listing.sellerUserId,
              txType: 'MARKETPLACE_SALE',
              amountBdt: walletDebit,
              netAmountBdt: walletDebit,
              serviceChargeBdt: 0,
              balanceAfterBdt: creditedSeller.balanceBdt,
              provider: 'WALLET',
              accountReference: `Cart Order #${p.listing.id}`,
              counterpartyUserId: uid,
              counterpartyLabel: ctx.displayName,
              note:
                paymentMethod === 'COD'
                  ? `COD delivery charge received for "${p.listing.title}" ×${p.qty}`
                  : `Cart sale "${p.listing.title}" ×${p.qty}`,
              status: 'COMPLETED',
            });
          }
        }

        const [order] = await tx
          .insert(marketplaceOrders)
          .values({
            listingId: p.listing.id,
            buyerUserId: uid,
            buyerActorType: ctx.actorType,
            buyerActorId: ctx.actorId,
            buyerName: ctx.displayName,
            quantity: p.qty,
            selectedColor: p.selectedColor,
            selectedSize: p.selectedSize,
            unitPriceBdt: p.unitPriceBdt,
            discountPercent: p.discountPercent,
            couponCode: itemCouponDiscount > 0 && couponCheck.coupon ? couponCheck.coupon.code : '',
            couponDiscountBdt: itemCouponDiscount,
            amountUsd: Math.max(1, Math.round(totalOrderBdt / 110)),
            amountBdt: totalOrderBdt,
            paymentMethod,
            deliveryZone: deliveryZone || 'INSIDE_DHAKA',
            deliveryChargeBdt,
            deliveryChargePaid: true,
            deliveryChargePaymentMethod:
              paymentMethod === 'COD' ? (deliveryChargeBdt > 0 ? 'WALLET' : 'FREE') : paymentMethod,
            codDueBdt: paymentMethod === 'COD' ? productSubtotalBdt : 0,
            deliveryAddress: parsed.data.deliveryAddress,
            contactPhone: parsed.data.contactPhone,
            note: parsed.data.note,
            status: paymentMethod === 'COD' ? 'CONFIRMED' : 'ESCROW_HELD',
          })
          .returning();
        ordersOut.push(order);

        if (p.listing.sellerUserId) {
          const [n] = await tx
            .insert(notifications)
            .values({
              recipientUserId: p.listing.sellerUserId,
              actorType: ctx.actorType,
              actorId: ctx.actorId,
              eventType: 'MARKETPLACE_ORDER',
              title: `🛒 ${ctx.displayName} ordered "${p.listing.title}" (×${p.qty})`,
              body:
                paymentMethod === 'COD'
                  ? `COD Cart Order · Delivery ৳${deliveryChargeBdt} paid · Cash due: ৳${productSubtotalBdt.toLocaleString()}`
                  : `৳${productSubtotalBdt.toLocaleString()} (${paymentMethod})`,
            })
            .returning();
          if (n) pendingNotifs.push({ userId: p.listing.sellerUserId, notif: n });
        }
      }

      return ordersOut;
    });

    for (const item of pendingNotifs) {
      broadcastNotification(item.userId, item.notif);
    }

    res.status(201).json({ success: true, data: createdOrders });
  } catch (err: unknown) {
    if (err instanceof Error && err.message.startsWith('OUT_OF_STOCK:')) {
      return res.status(400).json({
        success: false,
        error: `Insufficient stock for "${err.message.replace('OUT_OF_STOCK:', '')}".`,
      });
    }
    if (err instanceof Error && err.message === 'INSUFFICIENT_DELIVERY_CHARGE_BALANCE') {
      return res.status(400).json({
        success: false,
        error: 'Insufficient wallet balance to pay the required COD delivery charge.',
      });
    }
    if (err instanceof Error && err.message === 'INSUFFICIENT_BALANCE') {
      return res.status(400).json({
        success: false,
        error: 'Insufficient wallet balance for cart checkout.',
      });
    }
    if (err instanceof Error && err.message === 'COUPON_EXHAUSTED') {
      return res.status(400).json({
        success: false,
        error: 'Promo code usage limit reached.',
      });
    }
    console.error('Cart checkout error:', err);
    res.status(500).json({ success: false, error: 'Failed to complete cart checkout.' });
  }
});

apiRouter.get('/marketplace/orders', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = req.dbUser!.id;
    const rows = await db
      .select({
        order: marketplaceOrders,
        listingTitle: marketplaceListings.title,
        listingImageUrl: marketplaceListings.imageUrl,
        sellerUserId: marketplaceListings.sellerUserId,
        sellerName: marketplaceListings.sellerName,
      })
      .from(marketplaceOrders)
      .innerJoin(marketplaceListings, eq(marketplaceOrders.listingId, marketplaceListings.id))
      .where(
        or(eq(marketplaceOrders.buyerUserId, uid), eq(marketplaceListings.sellerUserId, uid)),
      )
      .orderBy(desc(marketplaceOrders.createdAt));

    const formatted = rows.map((r) => ({
      ...r.order,
      listingTitle: r.listingTitle,
      listingImageUrl: r.listingImageUrl,
      sellerUserId: r.sellerUserId,
      sellerName: r.sellerName,
    }));

    res.json({
      success: true,
      data: {
        buyerOrders: formatted.filter((o) => o.buyerUserId === uid),
        sellerOrders: formatted.filter((o) => o.sellerUserId === uid),
      },
    });
  } catch (err) {
    console.error('Load marketplace orders error:', err);
    res.status(500).json({ success: false, error: 'Failed to load orders.' });
  }
});

apiRouter.patch('/marketplace/orders/:id/status', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orderId = Number(req.params.id);
    const nextStatus = String(req.body?.status || '').toUpperCase();
    const courierName = typeof req.body?.courierName === 'string' ? req.body.courierName.trim().slice(0, 60) : '';
    const trackingCode = typeof req.body?.trackingCode === 'string' ? req.body.trackingCode.trim().slice(0, 80) : '';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 240) : '';

    if (!['CONFIRMED', 'DELIVERED', 'COMPLETED', 'CANCELLED'].includes(nextStatus)) {
      return res.status(400).json({ success: false, error: 'Invalid order status.' });
    }

    const [row] = await db
      .select({
        order: marketplaceOrders,
        sellerUserId: marketplaceListings.sellerUserId,
        listingTitle: marketplaceListings.title,
      })
      .from(marketplaceOrders)
      .innerJoin(marketplaceListings, eq(marketplaceOrders.listingId, marketplaceListings.id))
      .where(eq(marketplaceOrders.id, orderId))
      .limit(1);

    if (!row) return res.status(404).json({ success: false, error: 'Order not found.' });
    const uid = req.dbUser!.id;
    const isBuyer = row.order.buyerUserId === uid;
    const isSeller = row.sellerUserId === uid;
    if (!isBuyer && !isSeller) {
      return res.status(403).json({ success: false, error: 'Not authorized to update this order.' });
    }

    if ((nextStatus === 'CONFIRMED' || nextStatus === 'DELIVERED') && !isSeller) {
      return res.status(403).json({ success: false, error: 'Only the seller can confirm or mark delivered.' });
    }
    if (nextStatus === 'COMPLETED' && !isBuyer) {
      return res.status(403).json({ success: false, error: 'Only the buyer can confirm delivery completion.' });
    }
    if (nextStatus === 'CANCELLED') {
      if (['DELIVERED', 'COMPLETED', 'CANCELLED'].includes(row.order.status)) {
        return res.status(400).json({
          success: false,
          error: 'Orders that are already delivered, completed, or cancelled cannot be cancelled.',
        });
      }
    }

    const pendingNotifs: Array<{ userId: number; notif: typeof notifications.$inferSelect }> = [];
    const updated = await db.transaction(async (tx) => {
      const updatePatch: Partial<typeof marketplaceOrders.$inferInsert> = { status: nextStatus };
      if (nextStatus === 'DELIVERED') {
        if (courierName) updatePatch.courierName = courierName;
        if (trackingCode) updatePatch.trackingCode = trackingCode;
      }
      if (nextStatus === 'CANCELLED' && reason) {
        updatePatch.cancelledReason = reason;
      }

      const [ord] = await tx
        .update(marketplaceOrders)
        .set(updatePatch)
        .where(eq(marketplaceOrders.id, orderId))
        .returning();

      if (nextStatus === 'CANCELLED' && row.order.status !== 'CANCELLED') {
        await tx
          .update(marketplaceListings)
          .set({
            stockQuantity: sql`${marketplaceListings.stockQuantity} + ${Math.max(1, row.order.quantity)}`,
            status: 'ACTIVE',
          })
          .where(eq(marketplaceListings.id, row.order.listingId));

        const refundBdt =
          row.order.paymentMethod === 'COD'
            ? row.order.deliveryChargePaid && row.order.deliveryChargePaymentMethod !== 'FREE'
              ? Math.max(0, row.order.deliveryChargeBdt)
              : 0
            : Math.max(0, row.order.amountBdt);

        if (refundBdt > 0) {
          await tx
            .insert(userWallets)
            .values({ userId: row.order.buyerUserId, balanceBdt: 0 })
            .onConflictDoNothing();
          const [refundedBuyer] = await tx
            .update(userWallets)
            .set({
              balanceBdt: sql`ROUND((${userWallets.balanceBdt} + ${refundBdt})::numeric, 2)::double precision`,
              updatedAt: new Date(),
            })
            .where(eq(userWallets.userId, row.order.buyerUserId))
            .returning();

          await tx.insert(walletTransactions).values({
            userId: row.order.buyerUserId,
            txType: 'MARKETPLACE_REFUND',
            amountBdt: refundBdt,
            netAmountBdt: refundBdt,
            serviceChargeBdt: 0,
            balanceAfterBdt: refundedBuyer.balanceBdt,
            provider: 'WALLET',
            accountReference: `Order #${row.order.id}`,
            counterpartyUserId: row.sellerUserId ?? null,
            counterpartyLabel: row.listingTitle,
            note: `Order #${row.order.id} cancelled refund${reason ? `: ${reason}` : ''}`,
            status: 'COMPLETED',
          });

          if (row.sellerUserId) {
            await tx
              .insert(userWallets)
              .values({ userId: row.sellerUserId, balanceBdt: 0 })
              .onConflictDoNothing();
            const [debitedSeller] = await tx
              .update(userWallets)
              .set({
                balanceBdt: sql`GREATEST(0, ROUND((${userWallets.balanceBdt} - ${refundBdt})::numeric, 2))::double precision`,
                updatedAt: new Date(),
              })
              .where(eq(userWallets.userId, row.sellerUserId))
              .returning();
            await tx.insert(walletTransactions).values({
              userId: row.sellerUserId,
              txType: 'MARKETPLACE_REFUND',
              amountBdt: refundBdt,
              netAmountBdt: -refundBdt,
              serviceChargeBdt: 0,
              balanceAfterBdt: debitedSeller.balanceBdt,
              provider: 'WALLET',
              accountReference: `Order #${row.order.id}`,
              counterpartyUserId: row.order.buyerUserId,
              counterpartyLabel: row.order.buyerName,
              note: `Order #${row.order.id} cancelled refund deduction`,
              status: 'COMPLETED',
            });
          }
        }
      }

      const recipientId = isSeller ? row.order.buyerUserId : row.sellerUserId;
      if (recipientId) {
        const statusMsg =
          nextStatus === 'CONFIRMED'
            ? `Seller confirmed Order #${orderId} (${row.listingTitle})`
            : nextStatus === 'DELIVERED'
            ? `Order #${orderId} shipped${courierName ? ` via ${courierName}` : ''}${trackingCode ? ` · Tracking: ${trackingCode}` : ''}`
            : nextStatus === 'COMPLETED'
            ? `Buyer confirmed receipt for Order #${orderId} (${row.listingTitle})`
            : `Order #${orderId} was cancelled${reason ? `: ${reason}` : ''}`;
        const [n] = await tx
          .insert(notifications)
          .values({
            recipientUserId: recipientId,
            actorType: req.actorContext!.actorType,
            actorId: req.actorContext!.actorId,
            eventType: 'MARKETPLACE_ORDER_UPDATE',
            title: `📦 Order #${orderId} · ${nextStatus}`,
            body: statusMsg,
          })
          .returning();
        if (n) pendingNotifs.push({ userId: recipientId, notif: n });
      }

      return ord;
    });

    for (const item of pendingNotifs) {
      broadcastNotification(item.userId, item.notif);
    }

    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Update order status error:', err);
    res.status(500).json({ success: false, error: 'Failed to update order status.' });
  }
});

apiRouter.post('/marketplace/orders/:id/dispute', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orderId = Number(req.params.id);
    const reason = String(req.body?.reason || '').trim().slice(0, 400);
    if (reason.length < 5) {
      return res.status(400).json({
        success: false,
        error: 'Please enter a brief reason (at least 5 characters) for return/dispute.',
      });
    }

    const [row] = await db
      .select({
        order: marketplaceOrders,
        sellerUserId: marketplaceListings.sellerUserId,
        listingTitle: marketplaceListings.title,
      })
      .from(marketplaceOrders)
      .innerJoin(marketplaceListings, eq(marketplaceOrders.listingId, marketplaceListings.id))
      .where(eq(marketplaceOrders.id, orderId))
      .limit(1);

    if (!row) return res.status(404).json({ success: false, error: 'Order not found.' });
    if (row.order.buyerUserId !== req.dbUser!.id) {
      return res.status(403).json({ success: false, error: 'Only the buyer can open a return/dispute.' });
    }
    if (!['DELIVERED', 'COMPLETED'].includes(row.order.status)) {
      return res.status(400).json({
        success: false,
        error: 'Return or dispute requests are available after delivery.',
      });
    }

    const [updated] = await db
      .update(marketplaceOrders)
      .set({
        status: 'DISPUTED',
        disputeStatus: 'OPEN',
        disputeReason: reason,
      })
      .where(eq(marketplaceOrders.id, orderId))
      .returning();

    if (row.sellerUserId) {
      const [n] = await db
        .insert(notifications)
        .values({
          recipientUserId: row.sellerUserId,
          actorType: req.actorContext!.actorType,
          actorId: req.actorContext!.actorId,
          eventType: 'MARKETPLACE_DISPUTE',
          title: `⚠️ Return / Dispute on Order #${orderId}`,
          body: `${row.listingTitle}: ${reason}`,
        })
        .returning();
      if (n) broadcastNotification(row.sellerUserId, n);
    }

    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Dispute order error:', err);
    res.status(500).json({ success: false, error: 'Failed to submit return/dispute request.' });
  }
});

apiRouter.patch('/marketplace/orders/:id/dispute', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orderId = Number(req.params.id);
    const action = String(req.body?.action || '').toUpperCase();
    if (!['APPROVE_REFUND', 'RESOLVE'].includes(action)) {
      return res.status(400).json({ success: false, error: 'Invalid dispute resolution action.' });
    }

    const [row] = await db
      .select({
        order: marketplaceOrders,
        sellerUserId: marketplaceListings.sellerUserId,
        listingTitle: marketplaceListings.title,
      })
      .from(marketplaceOrders)
      .innerJoin(marketplaceListings, eq(marketplaceOrders.listingId, marketplaceListings.id))
      .where(eq(marketplaceOrders.id, orderId))
      .limit(1);

    if (!row) return res.status(404).json({ success: false, error: 'Order not found.' });
    if (row.sellerUserId !== req.dbUser!.id && req.dbUser!.platformRole !== 'ADMIN') {
      return res.status(403).json({ success: false, error: 'Only the seller can resolve this dispute.' });
    }
    if (row.order.status !== 'DISPUTED') {
      return res.status(400).json({ success: false, error: 'Order is not in disputed state.' });
    }

    let notif: typeof notifications.$inferSelect | null = null;
    const updated = await db.transaction(async (tx) => {
      const nextStatus = action === 'APPROVE_REFUND' ? 'CANCELLED' : 'COMPLETED';
      const nextDisputeStatus = action === 'APPROVE_REFUND' ? 'REFUNDED' : 'RESOLVED';

      const [ord] = await tx
        .update(marketplaceOrders)
        .set({ status: nextStatus, disputeStatus: nextDisputeStatus })
        .where(eq(marketplaceOrders.id, orderId))
        .returning();

      if (action === 'APPROVE_REFUND') {
        const refundBdt =
          row.order.paymentMethod === 'COD'
            ? Math.max(0, row.order.deliveryChargeBdt)
            : Math.max(0, row.order.amountBdt);
        if (refundBdt > 0) {
          await tx
            .insert(userWallets)
            .values({ userId: row.order.buyerUserId, balanceBdt: 0 })
            .onConflictDoNothing();
          const [refundedBuyer] = await tx
            .update(userWallets)
            .set({
              balanceBdt: sql`ROUND((${userWallets.balanceBdt} + ${refundBdt})::numeric, 2)::double precision`,
              updatedAt: new Date(),
            })
            .where(eq(userWallets.userId, row.order.buyerUserId))
            .returning();
          await tx.insert(walletTransactions).values({
            userId: row.order.buyerUserId,
            txType: 'MARKETPLACE_REFUND',
            amountBdt: refundBdt,
            netAmountBdt: refundBdt,
            serviceChargeBdt: 0,
            balanceAfterBdt: refundedBuyer.balanceBdt,
            provider: 'WALLET',
            accountReference: `Dispute Refund Order #${orderId}`,
            counterpartyUserId: row.sellerUserId ?? null,
            counterpartyLabel: row.listingTitle,
            note: `Return/Dispute refund for Order #${orderId}`,
            status: 'COMPLETED',
          });
          if (row.sellerUserId) {
            await tx
              .insert(userWallets)
              .values({ userId: row.sellerUserId, balanceBdt: 0 })
              .onConflictDoNothing();
            const [debitedSeller] = await tx
              .update(userWallets)
              .set({
                balanceBdt: sql`GREATEST(0, ROUND((${userWallets.balanceBdt} - ${refundBdt})::numeric, 2))::double precision`,
                updatedAt: new Date(),
              })
              .where(eq(userWallets.userId, row.sellerUserId))
              .returning();
            await tx.insert(walletTransactions).values({
              userId: row.sellerUserId,
              txType: 'MARKETPLACE_REFUND',
              amountBdt: refundBdt,
              netAmountBdt: -refundBdt,
              serviceChargeBdt: 0,
              balanceAfterBdt: debitedSeller.balanceBdt,
              provider: 'WALLET',
              accountReference: `Dispute Refund Order #${orderId}`,
              counterpartyUserId: row.order.buyerUserId,
              counterpartyLabel: row.order.buyerName,
              note: `Return/Dispute refund deduction for Order #${orderId}`,
              status: 'COMPLETED',
            });
          }
        }
      }

      const [n] = await tx
        .insert(notifications)
        .values({
          recipientUserId: row.order.buyerUserId,
          actorType: req.actorContext!.actorType,
          actorId: req.actorContext!.actorId,
          eventType: 'MARKETPLACE_DISPUTE_RESOLVED',
          title: `✅ Order #${orderId} Dispute ${nextDisputeStatus}`,
          body:
            action === 'APPROVE_REFUND'
              ? `Seller approved your refund request for "${row.listingTitle}".`
              : `Seller resolved the dispute on "${row.listingTitle}".`,
        })
        .returning();
      notif = n;
      return ord;
    });

    if (notif) broadcastNotification(row.order.buyerUserId, notif);
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Resolve dispute error:', err);
    res.status(500).json({ success: false, error: 'Failed to resolve dispute.' });
  }
});

// Marketplace Product Reviews & Ratings
apiRouter.get('/marketplace/listings/:id/reviews', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const listingId = Number(req.params.id);
    if (!Number.isFinite(listingId) || listingId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid listing ID.' });
    }
    const rows = await db
      .select()
      .from(marketplaceReviews)
      .where(eq(marketplaceReviews.listingId, listingId))
      .orderBy(desc(marketplaceReviews.createdAt))
      .limit(50);
    res.json({ success: true, data: rows });
  } catch (err) {
    console.error('Load listing reviews error:', err);
    res.status(500).json({ success: false, error: 'Failed to load reviews.' });
  }
});

apiRouter.post('/marketplace/listings/:id/reviews', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const listingId = Number(req.params.id);
    const rating = Math.round(Number(req.body?.rating || 0));
    const comment = String(req.body?.comment || '').trim().slice(0, 1000);
    const imageUrls = Array.isArray(req.body?.imageUrls)
      ? (req.body.imageUrls as unknown[])
          .filter((u): u is string => typeof u === 'string' && u.trim().length > 0 && u.length <= 1500000)
          .slice(0, 4)
      : [];

    if (!Number.isFinite(listingId) || listingId <= 0 || rating < 1 || rating > 5) {
      return res.status(400).json({ success: false, error: 'Please select a rating from 1 to 5 stars.' });
    }

    const uid = req.dbUser!.id;
    const [listing] = await db
      .select()
      .from(marketplaceListings)
      .where(eq(marketplaceListings.id, listingId))
      .limit(1);
    if (!listing) return res.status(404).json({ success: false, error: 'Product not found.' });
    if (listing.sellerUserId === uid) {
      return res.status(400).json({ success: false, error: 'You cannot review your own product.' });
    }

    const [verifiedOrder] = await db
      .select()
      .from(marketplaceOrders)
      .where(
        and(
          eq(marketplaceOrders.listingId, listingId),
          eq(marketplaceOrders.buyerUserId, uid),
          inArray(marketplaceOrders.status, ['DELIVERED', 'COMPLETED']),
        ),
      )
      .orderBy(desc(marketplaceOrders.createdAt))
      .limit(1);

    if (!verifiedOrder) {
      return res.status(403).json({
        success: false,
        error: 'You can review this product after your order has been delivered.',
      });
    }

    const [review] = await db
      .insert(marketplaceReviews)
      .values({
        listingId,
        orderId: verifiedOrder.id,
        reviewerUserId: uid,
        reviewerName: req.actorContext!.displayName,
        rating,
        comment,
        imageUrls,
      })
      .onConflictDoUpdate({
        target: [marketplaceReviews.listingId, marketplaceReviews.reviewerUserId],
        set: {
          orderId: verifiedOrder.id,
          reviewerName: req.actorContext!.displayName,
          rating,
          comment,
          imageUrls,
          createdAt: new Date(),
        },
      })
      .returning();

    if (listing.sellerUserId) {
      const [n] = await db
        .insert(notifications)
        .values({
          recipientUserId: listing.sellerUserId,
          actorType: req.actorContext!.actorType,
          actorId: req.actorContext!.actorId,
          eventType: 'MARKETPLACE_REVIEW',
          title: `⭐ ${rating}/5 review on "${listing.title}"`,
          body: comment ? comment.slice(0, 180) : `${req.actorContext!.displayName} rated your product ${rating} stars.`,
        })
        .returning();
      if (n) broadcastNotification(listing.sellerUserId, n);
    }

    res.status(201).json({ success: true, data: review });
  } catch (err) {
    console.error('Submit listing review error:', err);
    res.status(500).json({ success: false, error: 'Failed to submit review.' });
  }
});

// Seller Promo / Coupon Codes
apiRouter.get('/marketplace/coupons/mine', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(marketplaceCoupons)
      .where(eq(marketplaceCoupons.sellerUserId, req.dbUser!.id))
      .orderBy(desc(marketplaceCoupons.createdAt));
    res.json({ success: true, data: rows });
  } catch (err) {
    console.error('Load seller coupons error:', err);
    res.status(500).json({ success: false, error: 'Failed to load coupons.' });
  }
});

apiRouter.post('/marketplace/coupons', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const code = String(req.body?.code || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 24);
    const discountType = String(req.body?.discountType || 'PERCENT').toUpperCase();
    const discountValue = Math.round(Number(req.body?.discountValue || 0));
    const minOrderBdt = Math.max(0, Math.round(Number(req.body?.minOrderBdt || 0)));
    const maxUses = Math.min(10000, Math.max(1, Math.round(Number(req.body?.maxUses || 100))));

    if (code.length < 3) {
      return res.status(400).json({ success: false, error: 'Coupon code must be at least 3 alphanumeric characters.' });
    }
    if (!['PERCENT', 'FLAT_BDT'].includes(discountType)) {
      return res.status(400).json({ success: false, error: 'Invalid discount type.' });
    }
    if (discountType === 'PERCENT' && (discountValue < 1 || discountValue > 90)) {
      return res.status(400).json({ success: false, error: 'Percent coupon must be between 1% and 90%.' });
    }
    if (discountType === 'FLAT_BDT' && (discountValue < 10 || discountValue > 100000)) {
      return res.status(400).json({ success: false, error: 'Flat discount must be between ৳10 and ৳100,000.' });
    }

    const [created] = await db
      .insert(marketplaceCoupons)
      .values({
        sellerUserId: req.dbUser!.id,
        code,
        discountType,
        discountValue,
        minOrderBdt,
        maxUses,
        isActive: true,
      })
      .returning();

    res.status(201).json({ success: true, data: created });
  } catch (err: unknown) {
    if (err instanceof Error && err.message.toLowerCase().includes('unique')) {
      return res.status(400).json({ success: false, error: 'This coupon code already exists.' });
    }
    console.error('Create coupon error:', err);
    res.status(500).json({ success: false, error: 'Failed to create coupon.' });
  }
});

apiRouter.patch('/marketplace/coupons/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const couponId = Number(req.params.id);
    const [existing] = await db
      .select()
      .from(marketplaceCoupons)
      .where(eq(marketplaceCoupons.id, couponId))
      .limit(1);
    if (!existing) return res.status(404).json({ success: false, error: 'Coupon not found.' });
    if (existing.sellerUserId !== req.dbUser!.id) {
      return res.status(403).json({ success: false, error: 'Not authorized.' });
    }
    const [updated] = await db
      .update(marketplaceCoupons)
      .set({ isActive: typeof req.body?.isActive === 'boolean' ? req.body.isActive : !existing.isActive })
      .where(eq(marketplaceCoupons.id, couponId))
      .returning();
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Update coupon error:', err);
    res.status(500).json({ success: false, error: 'Failed to update coupon.' });
  }
});

apiRouter.delete('/marketplace/coupons/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const couponId = Number(req.params.id);
    const [existing] = await db
      .select()
      .from(marketplaceCoupons)
      .where(eq(marketplaceCoupons.id, couponId))
      .limit(1);
    if (!existing) return res.status(404).json({ success: false, error: 'Coupon not found.' });
    if (existing.sellerUserId !== req.dbUser!.id) {
      return res.status(403).json({ success: false, error: 'Not authorized.' });
    }
    await db.delete(marketplaceCoupons).where(eq(marketplaceCoupons.id, couponId));
    res.json({ success: true });
  } catch (err) {
    console.error('Delete coupon error:', err);
    res.status(500).json({ success: false, error: 'Failed to delete coupon.' });
  }
});

apiRouter.post('/marketplace/coupons/validate', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const sellerUserIds = Array.isArray(req.body?.sellerUserIds)
      ? (req.body.sellerUserIds as unknown[]).map(Number).filter((n) => Number.isFinite(n) && n > 0)
      : req.body?.sellerUserId
      ? [Number(req.body.sellerUserId)]
      : [];
    const subtotalBdt = Math.max(0, Math.round(Number(req.body?.subtotalBdt || 0)));

    const check = await validateMarketplaceCouponForOrder(code, sellerUserIds, subtotalBdt);
    if (check.error || !check.coupon) {
      return res.status(400).json({ success: false, error: check.error || 'Invalid coupon code.' });
    }

    res.json({
      success: true,
      data: {
        code: check.coupon.code,
        discountType: check.coupon.discountType,
        discountValue: check.coupon.discountValue,
        discountBdt: check.discountBdt,
        sellerUserId: check.coupon.sellerUserId,
      },
    });
  } catch (err) {
    console.error('Validate coupon error:', err);
    res.status(500).json({ success: false, error: 'Failed to validate coupon.' });
  }
});

apiRouter.post('/impact/opportunities/:id/signup', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const oppId = Number(req.params.id);
    const [opp] = await db
      .select()
      .from(volunteerOpportunities)
      .where(eq(volunteerOpportunities.id, oppId))
      .limit(1);

    if (!opp) return res.status(404).json({ success: false, error: 'Opportunity not found.' });

    const existing = await db
      .select()
      .from(volunteerSignups)
      .where(
        and(eq(volunteerSignups.opportunityId, oppId), eq(volunteerSignups.userId, req.dbUser!.id)),
      )
      .limit(1);

    if (existing.length > 0) {
      return res.json({ success: true, data: { signup: existing[0], alreadySignedUp: true } });
    }

    const [signup] = await db
      .insert(volunteerSignups)
      .values({
        opportunityId: oppId,
        userId: req.dbUser!.id,
        userName: req.actorContext!.displayName,
        status: 'VERIFIED',
        verifiedHours: opp.hoursCredit,
      })
      .returning();

    await db
      .update(volunteerOpportunities)
      .set({ spotsFilled: sql`${volunteerOpportunities.spotsFilled} + 1` })
      .where(eq(volunteerOpportunities.id, oppId));

    const code = `SOMAJ-VOL-${new Date().getFullYear()}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const [ledger] = await db
      .insert(contributionLedger)
      .values({
        recipientUserId: req.dbUser!.id,
        recipientName: req.actorContext!.displayName,
        sourceType: 'VOLUNTEERING',
        sourceId: opp.id,
        issuerName: opp.hostName,
        hoursOrUnits: opp.hoursCredit,
        summary: `Verified ${opp.hoursCredit}h volunteering commitment: ${opp.title}`,
        verificationCode: code,
      })
      .returning();

    res.status(201).json({ success: true, data: { signup, contribution: ledger } });
  } catch (err) {
    console.error('Volunteer signup error:', err);
    res.status(500).json({ success: false, error: 'Failed to register for volunteer drive.' });
  }
});

// ---------------------------------------------------------------------------
// 6. REAL-TIME MESSENGER & NOTIFICATIONS
// ---------------------------------------------------------------------------
apiRouter.use('/messenger', messengerRouter);

apiRouter.get('/conversations/:id/messages', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    const [member] = await db
      .select({ id: conversationMembers.id })
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, convId),
          eq(conversationMembers.userId, req.dbUser!.id),
          isNull(conversationMembers.leftAt),
        ),
      )
      .limit(1);
    if (!member) {
      return res.status(403).json({ success: false, error: 'Only conversation members can access messages.' });
    }
    const rows = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, convId))
      .orderBy(messages.createdAt);
    res.json({ success: true, data: rows });
  } catch (err) {
    console.error('Load messages error:', err);
    res.status(500).json({ success: false, error: 'Failed to load messages.' });
  }
});

apiRouter.post('/conversations/:id/messages', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    const [member] = await db
      .select({ id: conversationMembers.id })
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, convId),
          eq(conversationMembers.userId, req.dbUser!.id),
          isNull(conversationMembers.leftAt),
        ),
      )
      .limit(1);
    if (!member) {
      return res.status(403).json({ success: false, error: 'Only conversation members can send messages.' });
    }
    const body = String(req.body.body ?? '').trim();
    if (!body) return res.status(400).json({ success: false, error: 'Message cannot be empty.' });

    const [created] = await db
      .insert(messages)
      .values({
        conversationId: convId,
        senderUserId: req.dbUser!.id,
        senderActorType: 'PERSONAL',
        senderName: req.actorContext?.displayName || req.dbUser!.displayName,
        sourceLocale: req.body.sourceLocale === 'bn' ? 'bn' : 'en',
        body,
      })
      .returning();

    const memberRows = await db
      .select({ userId: conversationMembers.userId })
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, convId), isNull(conversationMembers.leftAt)));
    broadcastConversationMessage(
      convId,
      created,
      memberRows.map((m) => m.userId),
    );
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    console.error('Send message error:', err);
    res.status(500).json({ success: false, error: 'Failed to send message.' });
  }
});

apiRouter.post('/notifications/:id/read', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const notifId = Number(req.params.id);
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, notifId), eq(notifications.recipientUserId, req.dbUser!.id)));
    res.json({ success: true });
  } catch (err) {
    console.error('Read notification error:', err);
    res.status(500).json({ success: false, error: 'Failed to mark notification read.' });
  }
});

// ---------------------------------------------------------------------------
// 7. GLOBAL LANGUAGE BRIDGE & PERSONAL SOCIAL AI (SERVER-SIDE GEMINI)
// ---------------------------------------------------------------------------
const translateSchema = z.object({
  text: z.string().min(1).max(4000),
  targetLocale: z.enum(['en', 'bn', 'es', 'ar', 'hi']),
  sourceLocale: z.string().optional(),
});

apiRouter.post('/translate', async (req, res: Response) => {
  try {
    const parsed = translateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }
    const result = await translateWithBridge(parsed.data);
    res.json({ success: true, data: result });
  } catch (err) {
    console.error('Translation Bridge error:', err);
    res.status(500).json({
      success: false,
      error: 'Global Language Bridge is temporarily unavailable. Check server Gemini configuration.',
    });
  }
});

const aiAssistSchema = z.object({
  mode: z.enum(['structure_idea', 'draft_post', 'project_plan', 'summarize']),
  prompt: z.string().min(3).max(3000),
  locale: z.enum(['en', 'bn']).default('en'),
  contextData: z.string().max(4000).optional(),
});

apiRouter.post('/ai/assist', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = aiAssistSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }
    const ctx = req.actorContext!;
    const output = await runPersonalSocialAI({
      mode: parsed.data.mode,
      actorLabel: ctx.displayName,
      actorType: ctx.actorType,
      locale: parsed.data.locale,
      prompt: parsed.data.prompt,
      contextData: parsed.data.contextData,
    });
    res.json({ success: true, data: { output } });
  } catch (err) {
    console.error('AI Assistant error:', err);
    res.status(500).json({
      success: false,
      error: 'Personal Social AI could not complete this request.',
    });
  }
});

// ---------------------------------------------------------------------------
// 8. TRUST, SAFETY, MODERATION & PLATFORM ADMIN CONSOLE
// ---------------------------------------------------------------------------
const createReportSchema = z.object({
  targetType: z.enum(['POST', 'IDEA', 'LISTING', 'COMMENT']).default('POST'),
  targetId: z.number().int().positive(),
  category: z.string().trim().min(2).max(60).default('other'),
  subcategory: z.string().trim().max(120).optional().default(''),
  reason: z.string().trim().min(3).max(400),
  details: z.string().trim().max(1000).optional().default(''),
});

apiRouter.post('/moderation/reports', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = createReportSchema.safeParse({
      targetType: String(req.body.targetType || 'POST').toUpperCase(),
      targetId: Number(req.body.targetId),
      category: req.body.category || 'other',
      subcategory: req.body.subcategory || '',
      reason: req.body.reason || '',
      details: req.body.details || '',
    });
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.issues[0]?.message || 'Provide a clear reason for this report.',
      });
    }

    const uid = req.dbUser!.id;
    const { targetType, targetId, category, subcategory, reason, details } = parsed.data;

    const [existing] = await db
      .select()
      .from(moderationReports)
      .where(
        and(
          eq(moderationReports.reporterUserId, uid),
          eq(moderationReports.targetType, targetType),
          eq(moderationReports.targetId, targetId),
          eq(moderationReports.status, 'OPEN'),
        ),
      )
      .limit(1);

    if (existing) {
      const [updated] = await db
        .update(moderationReports)
        .set({ category, subcategory, reason, details })
        .where(eq(moderationReports.id, existing.id))
        .returning();
      return res.json({ success: true, data: { ...updated, alreadyReported: true } });
    }

    const [report] = await db
      .insert(moderationReports)
      .values({
        reporterUserId: uid,
        targetType,
        targetId,
        category,
        subcategory,
        reason,
        details,
      })
      .returning();

    await writeAudit({
      userId: uid,
      actorType: req.actorContext!.actorType,
      actorId: req.actorContext!.actorId,
      action: 'MODERATION_REPORT_SUBMITTED',
      resourceType: 'moderation_reports',
      resourceId: String(report.id),
      details: { targetType, targetId, category, subcategory },
    });

    res.status(201).json({ success: true, data: report });
  } catch (err) {
    console.error('Create report error:', err);
    res.status(500).json({ success: false, error: 'Failed to submit moderation report.' });
  }
});

apiRouter.get('/admin/overview', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const [reports, recentAudits, userCount, bizCount, postCount, ideaCount, projectCount, pocCount] =
      await Promise.all([
        db.select().from(moderationReports).orderBy(desc(moderationReports.createdAt)).limit(30),
        db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(30),
        db.select({ count: sql<number>`count(*)::int` }).from(users),
        db.select({ count: sql<number>`count(*)::int` }).from(businesses),
        db.select({ count: sql<number>`count(*)::int` }).from(posts),
        db.select({ count: sql<number>`count(*)::int` }).from(ideas),
        db.select({ count: sql<number>`count(*)::int` }).from(projects),
        db.select({ count: sql<number>`count(*)::int` }).from(contributionLedger),
      ]);

    res.json({
      success: true,
      data: {
        metrics: {
          users: userCount[0]?.count ?? 0,
          businesses: bizCount[0]?.count ?? 0,
          posts: postCount[0]?.count ?? 0,
          ideas: ideaCount[0]?.count ?? 0,
          projects: projectCount[0]?.count ?? 0,
          proofOfContributions: pocCount[0]?.count ?? 0,
        },
        reports,
        auditLogs: recentAudits,
      },
    });
  } catch (err) {
    console.error('Admin overview error:', err);
    res.status(500).json({ success: false, error: 'Failed to load governance metrics.' });
  }
});

apiRouter.post('/moderation/reports/:id/resolve', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const reportId = Number(req.params.id);
    const action = req.body.action === 'DISMISS' ? 'DISMISSED' : 'RESOLVED';
    const notes = String(req.body.notes ?? '');

    const [report] = await db
      .update(moderationReports)
      .set({ status: action, moderatorNotes: notes })
      .where(eq(moderationReports.id, reportId))
      .returning();

    if (report && action === 'RESOLVED' && report.targetType === 'POST') {
      await db
        .update(posts)
        .set({ moderationStatus: 'QUARANTINED' })
        .where(eq(posts.id, report.targetId));
    }

    await writeAudit({
      userId: req.dbUser!.id,
      actorType: req.actorContext!.actorType,
      actorId: req.actorContext!.actorId,
      action: `MODERATION_REPORT_${action}`,
      resourceType: 'moderation_reports',
      resourceId: String(reportId),
    });

    res.json({ success: true, data: report });
  } catch (err) {
    console.error('Resolve report error:', err);
    res.status(500).json({ success: false, error: 'Failed to resolve report.' });
  }
});

// ---------------------------------------------------------------------------
// 11. FACEBOOK-STYLE PROFILE SYSTEM APIs (DIRECTORY, VIEW, EDIT BUSINESS, FOLLOW, CONNECT, SAFETY, PIN, SAVE, SHARE, REVIEWS)
// ---------------------------------------------------------------------------
apiRouter.patch('/businesses/:id/profile', requireAuth, (_req: AuthRequest, res: Response) => {
  res.status(410).json(singleProfileOnlyError);
});

apiRouter.get('/profiles/directory', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const viewerId = req.dbUser?.id ?? null;

    const [perList, followRows, safetyRows] = await Promise.all([
      db.select().from(personalProfiles),
      db.select().from(profileFollows),
      viewerId
        ? db
            .select()
            .from(userSafetyControls)
            .where(
              or(
                eq(userSafetyControls.ownerUserId, viewerId),
                eq(userSafetyControls.targetUserId, viewerId),
              ),
            )
        : Promise.resolve([]),
    ]);

    const blockedIds = new Set<number>();
    for (const s of safetyRows) {
      if (s.relationType === 'BLOCKED') {
        if (s.ownerUserId === viewerId) blockedIds.add(s.targetUserId);
        if (s.targetUserId === viewerId) blockedIds.add(s.ownerUserId);
      }
    }

    const entries: Array<{
      actorType: 'PERSONAL' | 'PROFESSIONAL' | 'BUSINESS';
      actorId: number;
      ownerUserId: number;
      handleOrSlug: string;
      displayName: string;
      subtitle: string;
      avatarUrl: string;
      location: string;
      verified: boolean;
      followersCount: number;
      isFollowing: boolean;
      isOwn: boolean;
    }> = [];

    for (const p of perList) {
      if (blockedIds.has(p.userId)) continue;
      if (p.privacyLevel === 'PRIVATE' && p.userId !== viewerId) continue;
      const followers = followRows.filter(
        (f) => f.targetActorType === 'PERSONAL' && f.targetActorId === p.id,
      );
      entries.push({
        actorType: 'PERSONAL',
        actorId: p.id,
        ownerUserId: p.userId,
        handleOrSlug: p.handle,
        displayName: p.displayName,
        subtitle: p.workplace || p.bio.slice(0, 60) || `@${p.handle}`,
        avatarUrl: p.avatarUrl,
        location: p.location,
        verified: p.verified,
        followersCount: followers.length,
        isFollowing: Boolean(viewerId && followers.some((f) => f.followerUserId === viewerId)),
        isOwn: viewerId === p.userId,
      });
    }

    res.json({ success: true, data: entries });
  } catch (err) {
    console.error('Profile directory error:', err);
    res.status(500).json({ success: false, error: 'Failed to load profile directory.' });
  }
});

apiRouter.get('/profiles/view/:actorType/:actorId', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const requestedActorType = String(req.params.actorType || '').toUpperCase();
    const requestedActorId = Number(req.params.actorId);
    const offset = Math.max(0, Number(req.query.offset || 0));
    const limit = Math.min(30, Math.max(1, Number(req.query.limit || 10)));

    if (!['PERSONAL', 'PROFESSIONAL', 'BUSINESS'].includes(requestedActorType) || !requestedActorId) {
      return res.status(400).json({ success: false, error: 'Invalid profile target.' });
    }

    const viewer = await buildViewerContext(req);
    const viewerUserId = req.dbUser?.id ?? null;

    let personalRow: typeof personalProfiles.$inferSelect | null = null;
    if (requestedActorType === 'PERSONAL') {
      const [row] = await db
        .select()
        .from(personalProfiles)
        .where(eq(personalProfiles.id, requestedActorId))
        .limit(1);
      personalRow = row ?? null;
    } else if (requestedActorType === 'PROFESSIONAL') {
      const [pro] = await db
        .select()
        .from(professionalProfiles)
        .where(eq(professionalProfiles.id, requestedActorId))
        .limit(1);
      if (pro) {
        const [row] = await db
          .select()
          .from(personalProfiles)
          .where(eq(personalProfiles.userId, pro.userId))
          .limit(1);
        personalRow = row ?? null;
      }
    } else {
      const [biz] = await db
        .select()
        .from(businesses)
        .where(eq(businesses.id, requestedActorId))
        .limit(1);
      if (biz) {
        const [row] = await db
          .select()
          .from(personalProfiles)
          .where(eq(personalProfiles.userId, biz.ownerUserId))
          .limit(1);
        personalRow = row ?? null;
      }
    }

    if (!personalRow) {
      return res.status(404).json({ success: false, error: 'Profile not found.' });
    }

    const actorType = 'PERSONAL' as const;
    const actorId = personalRow.id;
    const ownerUserId = personalRow.userId;
    const privacyLevel = personalRow.privacyLevel;
    const fieldPrivacy: Record<string, ProfileFieldVisibility> = personalRow.fieldPrivacy ?? {};
    const isOwnerOrAuthorizedMember = viewerUserId === ownerUserId;
    const canEdit = isOwnerOrAuthorizedMember;
    const canPublish = isOwnerOrAuthorizedMember;
    const canManageProducts = false;
    const canViewAnalytics = false;

    // Load safety & connection state between viewer and profile owner
    const [safetyAll, connRows, followAll] = await Promise.all([
      viewerUserId
        ? db
            .select()
            .from(userSafetyControls)
            .where(
              or(
                and(eq(userSafetyControls.ownerUserId, viewerUserId), eq(userSafetyControls.targetUserId, ownerUserId)),
                and(eq(userSafetyControls.ownerUserId, ownerUserId), eq(userSafetyControls.targetUserId, viewerUserId)),
              ),
            )
        : Promise.resolve([]),
      db
        .select()
        .from(userConnections)
        .where(
          or(
            eq(userConnections.requesterUserId, ownerUserId),
            eq(userConnections.addresseeUserId, ownerUserId),
          ),
        ),
      db.select().from(profileFollows),
    ]);

    const isBlockedByViewer = Boolean(
      viewerUserId &&
        safetyAll.some(
          (s) => s.ownerUserId === viewerUserId && s.targetUserId === ownerUserId && s.relationType === 'BLOCKED',
        ),
    );
    const isBlockedByOwner = Boolean(
      viewerUserId &&
        safetyAll.some(
          (s) => s.ownerUserId === ownerUserId && s.targetUserId === viewerUserId && s.relationType === 'BLOCKED',
        ),
    );
    const isMuted = Boolean(
      viewerUserId &&
        safetyAll.some(
          (s) => s.ownerUserId === viewerUserId && s.targetUserId === ownerUserId && s.relationType === 'MUTED',
        ),
    );
    const isRestrictedByViewer = Boolean(
      viewerUserId &&
        safetyAll.some(
          (s) => s.ownerUserId === viewerUserId && s.targetUserId === ownerUserId && s.relationType === 'RESTRICTED',
        ),
    );
    const isRestrictedByOwner = Boolean(
      viewerUserId &&
        safetyAll.some(
          (s) => s.ownerUserId === ownerUserId && s.targetUserId === viewerUserId && s.relationType === 'RESTRICTED',
        ),
    );

    const activeConn = viewerUserId
      ? connRows.find(
          (c) =>
            (c.requesterUserId === viewerUserId && c.addresseeUserId === ownerUserId) ||
            (c.requesterUserId === ownerUserId && c.addresseeUserId === viewerUserId),
        )
      : undefined;

    const connectionStatus: 'NONE' | 'PENDING_SENT' | 'PENDING_RECEIVED' | 'CONNECTED' = !activeConn
      ? 'NONE'
      : activeConn.status === 'ACCEPTED'
      ? 'CONNECTED'
      : activeConn.requesterUserId === viewerUserId
      ? 'PENDING_SENT'
      : 'PENDING_RECEIVED';

    const accessCtx: ProfileAccessContext = {
      viewerUserId,
      isOwnerOrAuthorizedMember,
      isConnected: connectionStatus === 'CONNECTED',
      isBlockedEitherWay: isBlockedByViewer || isBlockedByOwner,
      isRestrictedByOwner,
    };

    const canView = canViewProfile(privacyLevel, accessCtx);
    const isFollowing = Boolean(
      viewerUserId &&
        followAll.some(
          (f) =>
            f.followerUserId === viewerUserId &&
            f.targetActorType === 'PERSONAL' &&
            f.targetActorId === actorId,
        ),
    );

    const followersForTarget = followAll.filter(
      (f) => f.targetActorType === 'PERSONAL' && f.targetActorId === actorId,
    );
    const followingForOwner = followAll.filter((f) => f.followerUserId === ownerUserId);
    const acceptedConns = connRows.filter((c) => c.status === 'ACCEPTED');

    if (!canView) {
      return res.json({
        success: true,
        data: {
          actorType,
          actorId,
          ownerUserId,
          handleOrSlug: personalRow.handle,
          displayName: personalRow.displayName,
          subtitle: 'Private Profile',
          avatarUrl: '',
          coverUrl: '',
          coverPositionY: 50,
          verified: false,
          bioOrDescription: '',
          location: '',
          website: '',
          workplaceOrCategory: '',
          educationOrHours: '',
          skillsOrInterests: [],
          privacyLevel,
          fieldPrivacy: {},
          stats: {
            followersCount: followersForTarget.length,
            followingCount: followingForOwner.length,
            connectionsCount: acceptedConns.length,
            postsCount: 0,
            problemsCount: 0,
            ideasCount: 0,
          },
          viewer: {
            canView: false,
            isOwnerOrAuthorizedMember,
            canEdit,
            canPublish,
            canManageProducts,
            canViewAnalytics,
            isFollowing,
            connectionStatus,
            isBlocked: isBlockedByViewer,
            isMuted,
            isRestricted: isRestrictedByViewer,
          },
          timelinePosts: [],
          hasMorePosts: false,
          totalTimelinePosts: 0,
          savedPosts: [],
          problemSummaries: [],
          ideaSummaries: [],
          photos: [],
          videos: [],
          connections: [],
          followers: [],
          following: [],
          products: [],
          reviews: [],
          team: [],
        },
      });
    }

    // Load all published posts authored by this user under their unified profile
    const rawUserPosts = await db
      .select()
      .from(posts)
      .where(and(eq(posts.authorUserId, ownerUserId), eq(posts.moderationStatus, 'PUBLISHED')))
      .orderBy(desc(posts.isPinned), desc(posts.createdAt));

    const allActorPosts = rawUserPosts.filter(
      (p) => !p.isAnonymous || viewerUserId === ownerUserId,
    );

    // Strict 3-destination separation:
    // Profile's default Posts timeline displays ONLY post_type = 'normal'
    const normalTimelineAll = filterPostsForDestination(allActorPosts, 'feed', viewer);
    const problemPostsOnly = filterPostsForDestination(allActorPosts, 'problems', viewer);
    const ideaPostsOnly = filterPostsForDestination(allActorPosts, 'ideas', viewer);

    const [pagedPosts, savedPostsRaw] = await Promise.all([
      attachSharedPosts(normalTimelineAll.slice(offset, offset + limit), viewer),
      (async () => {
        if (!isOwnerOrAuthorizedMember || !viewerUserId) return [];
        const saveRows = await db.select().from(postSaves).where(eq(postSaves.userId, viewerUserId));
        const savedSet = new Set(saveRows.map((s) => s.postId));
        if (savedSet.size === 0) return [];
        const allSavedRows = await db
          .select()
          .from(posts)
          .where(eq(posts.moderationStatus, 'PUBLISHED'))
          .orderBy(desc(posts.createdAt));
        return attachSharedPosts(
          allSavedRows
            .filter((p) => savedSet.has(p.id))
            .map((p) => sanitizePostForViewer(p, viewer)),
          viewer,
        );
      })(),
    ]);
    const savedPosts = savedPostsRaw;

    const photos = normalTimelineAll.flatMap((p) =>
      (p.mediaUrls ?? []).map((url) => ({
        url,
        postId: p.id,
        caption: p.body || p.title || '',
      })),
    );
    const videos = normalTimelineAll
      .filter((p) => Boolean(p.videoUrl))
      .map((p) => ({
        url: p.videoUrl,
        postId: p.id,
        caption: p.body || p.title || '',
      }));

    // Connections / Followers / Following summaries (single Personal identity)
    const [allPersonal, allProfessional, allBusinesses] = await Promise.all([
      db.select().from(personalProfiles),
      db.select().from(professionalProfiles),
      db.select().from(businesses),
    ]);

    const personRefFromUserId = (uid: number) => {
      const per = allPersonal.find((p) => p.userId === uid);
      return {
        userId: uid,
        actorType: 'PERSONAL' as const,
        actorId: per?.id ?? uid,
        displayName: per?.displayName ?? `Member #${uid}`,
        handle: per?.handle ?? `member-${uid}`,
        avatarUrl: per?.avatarUrl ?? '',
        subtitle: per?.workplace || per?.location || 'SOMAJ Member',
      };
    };

    const connections = acceptedConns.map((c) =>
      personRefFromUserId(c.requesterUserId === ownerUserId ? c.addresseeUserId : c.requesterUserId),
    );
    const followers = followersForTarget.map((f) => personRefFromUserId(f.followerUserId));
    const followingSeen = new Set<number>();
    const following = followingForOwner
      .map((f) => {
        let targetUserId = 0;
        if (f.targetActorType === 'BUSINESS') {
          targetUserId = allBusinesses.find((x) => x.id === f.targetActorId)?.ownerUserId ?? 0;
        } else if (f.targetActorType === 'PROFESSIONAL') {
          targetUserId = allProfessional.find((x) => x.id === f.targetActorId)?.userId ?? 0;
        } else {
          targetUserId = allPersonal.find((x) => x.id === f.targetActorId)?.userId ?? 0;
        }
        const per = targetUserId ? allPersonal.find((x) => x.userId === targetUserId) : undefined;
        return per ? personRefFromUserId(per.userId) : null;
      })
      .filter((entry): entry is ReturnType<typeof personRefFromUserId> => {
        if (!entry || followingSeen.has(entry.userId)) return false;
        followingSeen.add(entry.userId);
        return true;
      });

    // Build privacy-filtered Personal About payload
    const personalAbout = {
      ...personalRow,
      bio: filterStringField(personalRow.bio, 'bio', fieldPrivacy, accessCtx),
      location: filterStringField(personalRow.location, 'location', fieldPrivacy, accessCtx),
      hometown: filterStringField(personalRow.hometown, 'hometown', fieldPrivacy, accessCtx),
      placesLived: filterArrayField(personalRow.placesLived, 'placesLived', fieldPrivacy, accessCtx),
      workplace: filterStringField(personalRow.workplace, 'workplace', fieldPrivacy, accessCtx),
      education: filterStringField(personalRow.education, 'education', fieldPrivacy, accessCtx),
      website: filterStringField(personalRow.website, 'website', fieldPrivacy, accessCtx),
      contactEmail: filterStringField(
        personalRow.contactEmail,
        'contactEmail',
        fieldPrivacy,
        accessCtx,
        'ONLY_ME',
      ),
      contactPhone: filterStringField(
        personalRow.contactPhone,
        'contactPhone',
        fieldPrivacy,
        accessCtx,
        'ONLY_ME',
      ),
      languages: filterArrayField(personalRow.languages, 'languages', fieldPrivacy, accessCtx),
      socialLinks: filterArrayField(personalRow.socialLinks, 'socialLinks', fieldPrivacy, accessCtx),
      interests: filterArrayField(personalRow.interests, 'interests', fieldPrivacy, accessCtx),
    };

    res.json({
      success: true,
      data: {
        actorType,
        actorId,
        ownerUserId,
        handleOrSlug: personalRow.handle,
        displayName: personalRow.displayName,
        subtitle: personalAbout.workplace || personalAbout.location || '',
        avatarUrl: personalRow.avatarUrl,
        coverUrl: personalRow.coverUrl,
        coverPositionY: personalRow.coverPositionY ?? 50,
        verified: Boolean(personalRow.verified),
        bioOrDescription: personalAbout.bio,
        location: personalAbout.location,
        website: personalAbout.website,
        workplaceOrCategory: personalAbout.workplace,
        educationOrHours: personalAbout.education,
        skillsOrInterests: personalAbout.interests,
        privacyLevel,
        fieldPrivacy,
        stats: {
          followersCount: followersForTarget.length,
          followingCount: following.length,
          connectionsCount: acceptedConns.length,
          postsCount: normalTimelineAll.length,
          problemsCount: problemPostsOnly.length,
          ideasCount: ideaPostsOnly.length,
        },
        viewer: {
          canView: true,
          isOwnerOrAuthorizedMember,
          canEdit,
          canPublish,
          canManageProducts,
          canViewAnalytics,
          isFollowing,
          connectionStatus,
          isBlocked: isBlockedByViewer,
          isMuted,
          isRestricted: isRestrictedByViewer,
        },
        personalAbout,
        professionalAbout: null,
        businessAbout: null,
        timelinePosts: pagedPosts,
        hasMorePosts: offset + limit < normalTimelineAll.length,
        totalTimelinePosts: normalTimelineAll.length,
        savedPosts,
        problemSummaries: problemPostsOnly.slice(0, 4).map((p) => ({
          id: p.id,
          title: p.title,
          location: p.problemLocation,
          resolutionStatus: p.resolutionStatus,
        })),
        ideaSummaries: ideaPostsOnly.slice(0, 4).map((p) => ({
          id: p.id,
          title: p.title,
          ideaCategory: p.ideaCategory,
          createdAt: p.createdAt instanceof Date ? p.createdAt.toISOString() : String(p.createdAt),
        })),
        photos,
        videos,
        connections,
        followers,
        following,
        products: [],
        reviews: [],
        team: [],
      },
    });
  } catch (err) {
    console.error('Profile view error:', err);
    res.status(500).json({ success: false, error: 'Failed to load profile view.' });
  }
});

// Follow / Unfollow a User's Single Profile
apiRouter.post('/profiles/follow', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const requestedType = String(req.body.targetActorType || 'PERSONAL').toUpperCase();
    const targetActorId = Number(req.body.targetActorId);
    if (requestedType !== 'PERSONAL' || !targetActorId) {
      return res.status(400).json({ success: false, error: 'Invalid follow target.' });
    }

    const uid = req.dbUser!.id;
    const [existing] = await db
      .select()
      .from(profileFollows)
      .where(
        and(
          eq(profileFollows.followerUserId, uid),
          eq(profileFollows.targetActorType, 'PERSONAL'),
          eq(profileFollows.targetActorId, targetActorId),
        ),
      )
      .limit(1);

    if (existing) {
      await db.delete(profileFollows).where(eq(profileFollows.id, existing.id));
      return res.json({ success: true, data: { isFollowing: false } });
    }

    await db.insert(profileFollows).values({
      followerUserId: uid,
      targetActorType: 'PERSONAL',
      targetActorId,
    });
    res.json({ success: true, data: { isFollowing: true } });
  } catch (err) {
    console.error('Follow toggle error:', err);
    res.status(500).json({ success: false, error: 'Failed to update follow status.' });
  }
});

// Connect / Accept / Disconnect with another SOMAJ member
apiRouter.post('/profiles/connect', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const targetUserId = Number(req.body.targetUserId);
    const action = String(req.body.action || 'TOGGLE');
    const uid = req.dbUser!.id;
    if (!targetUserId || targetUserId === uid) {
      return res.status(400).json({ success: false, error: 'Valid target user required.' });
    }

    const [existing] = await db
      .select()
      .from(userConnections)
      .where(
        or(
          and(eq(userConnections.requesterUserId, uid), eq(userConnections.addresseeUserId, targetUserId)),
          and(eq(userConnections.requesterUserId, targetUserId), eq(userConnections.addresseeUserId, uid)),
        ),
      )
      .limit(1);

    if (existing) {
      if (action === 'ACCEPT' && existing.addresseeUserId === uid) {
        await db
          .update(userConnections)
          .set({ status: 'ACCEPTED' })
          .where(eq(userConnections.id, existing.id));
        return res.json({ success: true, data: { status: 'CONNECTED' } });
      }
      await db.delete(userConnections).where(eq(userConnections.id, existing.id));
      return res.json({ success: true, data: { status: 'NONE' } });
    }

    // Immediate connection or pending request; also notify target user
    await db.insert(userConnections).values({
      requesterUserId: uid,
      addresseeUserId: targetUserId,
      status: 'ACCEPTED',
    });

    const [notif] = await db
      .insert(notifications)
      .values({
        recipientUserId: targetUserId,
        actorType: req.actorContext!.actorType,
        actorId: req.actorContext!.actorId,
        eventType: 'CONNECTION_ADDED',
        title: `${req.actorContext!.displayName} connected with you`,
        body: 'You are now connected across SOMAJ Living Identities.',
      })
      .returning();
    broadcastNotification(targetUserId, notif);

    res.json({ success: true, data: { status: 'CONNECTED' } });
  } catch (err) {
    console.error('Connect error:', err);
    res.status(500).json({ success: false, error: 'Failed to update connection.' });
  }
});

// Safety controls: Block / Mute / Restrict user
apiRouter.post('/profiles/safety', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const targetUserId = Number(req.body.targetUserId);
    const relationType = String(req.body.relationType || '').toUpperCase();
    const uid = req.dbUser!.id;
    if (!targetUserId || targetUserId === uid) {
      return res.status(400).json({ success: false, error: 'Cannot apply safety control to yourself.' });
    }
    if (!['BLOCKED', 'MUTED', 'RESTRICTED'].includes(relationType)) {
      return res.status(400).json({ success: false, error: 'Invalid safety relation type.' });
    }

    const [existing] = await db
      .select()
      .from(userSafetyControls)
      .where(
        and(
          eq(userSafetyControls.ownerUserId, uid),
          eq(userSafetyControls.targetUserId, targetUserId),
          eq(userSafetyControls.relationType, relationType),
        ),
      )
      .limit(1);

    if (existing) {
      await db.delete(userSafetyControls).where(eq(userSafetyControls.id, existing.id));
      return res.json({ success: true, data: { active: false, relationType } });
    }

    await db.insert(userSafetyControls).values({
      ownerUserId: uid,
      targetUserId,
      relationType,
    });
    res.json({ success: true, data: { active: true, relationType } });
  } catch (err) {
    console.error('Safety control error:', err);
    res.status(500).json({ success: false, error: 'Failed to update safety control.' });
  }
});

// Pin / Unpin Post on Profile Timeline
apiRouter.post('/posts/:id/pin', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const postId = Number(req.params.id);
    const [post] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!post) return res.status(404).json({ success: false, error: 'Post not found.' });

    const uid = req.dbUser!.id;
    const authorized = post.authorUserId === uid;
    if (!authorized) {
      return res.status(403).json({ success: false, error: 'Only authorized owners may pin posts.' });
    }

    const nextPinned = !post.isPinned;
    if (nextPinned) {
      // Unpin other posts by same profile actor so 1 pinned post leads cleanly
      await db
        .update(posts)
        .set({ isPinned: false })
        .where(and(eq(posts.actorType, post.actorType), eq(posts.actorId, post.actorId)));
    }

    const [updated] = await db
      .update(posts)
      .set({ isPinned: nextPinned })
      .where(eq(posts.id, postId))
      .returning();

    const viewer = await buildViewerContext(req);
    res.json({ success: true, data: sanitizePostForViewer(updated, viewer) });
  } catch (err) {
    console.error('Pin post error:', err);
    res.status(500).json({ success: false, error: 'Failed to pin post.' });
  }
});

// Save / Unsave Post
apiRouter.post('/posts/:id/save', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const postId = Number(req.params.id);
    const uid = req.dbUser!.id;
    const [existing] = await db
      .select()
      .from(postSaves)
      .where(and(eq(postSaves.userId, uid), eq(postSaves.postId, postId)))
      .limit(1);

    if (existing) {
      await db.delete(postSaves).where(eq(postSaves.id, existing.id));
      return res.json({ success: true, data: { saved: false } });
    }
    await db.insert(postSaves).values({ userId: uid, postId });
    res.json({ success: true, data: { saved: true } });
  } catch (err) {
    console.error('Save post error:', err);
    res.status(500).json({ success: false, error: 'Failed to save post.' });
  }
});

// Hide / Unhide Post from viewer's feed
apiRouter.post('/posts/:id/hide', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const postId = Number(req.params.id);
    if (!Number.isFinite(postId) || postId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid post id.' });
    }
    const uid = req.dbUser!.id;
    const [existing] = await db
      .select()
      .from(postHides)
      .where(and(eq(postHides.userId, uid), eq(postHides.postId, postId)))
      .limit(1);

    if (existing) {
      await db.delete(postHides).where(eq(postHides.id, existing.id));
      return res.json({ success: true, data: { hidden: false, postId } });
    }
    await db.insert(postHides).values({ userId: uid, postId });
    res.json({ success: true, data: { hidden: true, postId } });
  } catch (err) {
    console.error('Hide post error:', err);
    res.status(500).json({ success: false, error: 'Failed to hide post.' });
  }
});

// Single Post Lookup (for shared post links)
apiRouter.get('/posts/:id', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const postId = Number(req.params.id);
    if (!Number.isFinite(postId) || postId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid post id.' });
    }
    const [post] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!post) return res.status(404).json({ success: false, error: 'Post not found.' });

    const viewer = await buildViewerContext(req);
    if (!canViewerAccessPost(post, viewer)) {
      return res.status(403).json({ success: false, error: 'You do not have access to this post.' });
    }

    const [enriched] = await attachSharedPosts([sanitizePostForViewer(post, viewer)], viewer);
    res.json({ success: true, data: enriched });
  } catch (err) {
    console.error('Get single post error:', err);
    res.status(500).json({ success: false, error: 'Failed to load post.' });
  }
});

// Facebook-style Share Post (Timeline Reshare, Messenger Share, or Copy Link)
const sharePostSchema = z.object({
  mode: z.enum(['TIMELINE', 'MESSENGER', 'COPY_LINK']).default('TIMELINE'),
  caption: z.string().max(2000).optional().default(''),
  visibility: z.enum(['PUBLIC', 'CONNECTIONS', 'WORLD_ONLY']).optional().default('PUBLIC'),
  worldId: z.number().int().positive().nullable().optional(),
  sourceLocale: z.enum(['en', 'bn']).optional().default('en'),
});

apiRouter.post('/posts/:id/share', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const postId = Number(req.params.id);
    if (!Number.isFinite(postId) || postId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid post id.' });
    }
    const parsed = sharePostSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }

    const [targetPost] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!targetPost) return res.status(404).json({ success: false, error: 'Post not found.' });

    const viewer = await buildViewerContext(req);
    if (!canViewerAccessPost(targetPost, viewer)) {
      return res.status(403).json({ success: false, error: 'You cannot share this post.' });
    }

    const rootPostId =
      targetPost.sharedPostId && targetPost.sharedPostId > 0 ? targetPost.sharedPostId : targetPost.id;
    const [rootPost] =
      rootPostId === targetPost.id
        ? [targetPost]
        : await db.select().from(posts).where(eq(posts.id, rootPostId)).limit(1);

    const effectiveRootId = rootPost ? rootPost.id : targetPost.id;
    const { mode, caption, visibility, worldId, sourceLocale } = parsed.data;
    const ctx = req.actorContext!;
    const uid = req.dbUser!.id;

    const [updatedTarget] = await db
      .update(posts)
      .set({ shareCount: sql`${posts.shareCount} + 1` })
      .where(eq(posts.id, targetPost.id))
      .returning();

    if (effectiveRootId !== targetPost.id) {
      await db
        .update(posts)
        .set({ shareCount: sql`${posts.shareCount} + 1` })
        .where(eq(posts.id, effectiveRootId));
    }

    let createdPost: unknown = null;
    let createdPostId: number | null = null;

    if (mode === 'TIMELINE') {
      const [inserted] = await db
        .insert(posts)
        .values({
          authorUserId: uid,
          actorType: ctx.actorType,
          actorId: ctx.actorId,
          actorDisplayName: ctx.displayName,
          worldId: worldId ?? null,
          sharedPostId: effectiveRootId,
          postType: 'normal',
          normalFormat: 'status',
          kind: 'NORMAL',
          sourceLocale,
          body: caption.trim(),
          visibility,
        })
        .returning();

      createdPostId = inserted.id;
      const [enrichedAuthorView] = await attachSharedPosts(
        [sanitizePostForViewer(inserted, viewer)],
        viewer,
      );
      createdPost = enrichedAuthorView;

      const publicViewer: ViewerContext = {
        userId: null,
        joinedWorldIds: new Set(),
        isPlatformModerator: false,
        hasActiveSession: false,
      };
      const [enrichedPublicView] = await attachSharedPosts(
        [sanitizePostForViewer(inserted, publicViewer)],
        publicViewer,
      );
      broadcastEcosystemEvent('post:created', enrichedPublicView);
    }

    await db.insert(postShares).values({
      postId: effectiveRootId,
      userId: uid,
      actorType: ctx.actorType,
      actorId: ctx.actorId,
      actorDisplayName: ctx.displayName,
      shareMode: mode,
      createdPostId,
    });

    const notifyTargetUserId = rootPost?.authorUserId ?? targetPost.authorUserId;
    if (notifyTargetUserId && notifyTargetUserId !== uid) {
      const [notif] = await db
        .insert(notifications)
        .values({
          recipientUserId: notifyTargetUserId,
          actorType: ctx.actorType,
          actorId: ctx.actorId,
          eventType: 'POST_SHARE',
          title: `${ctx.displayName} shared your post`,
          body: (caption.trim() || targetPost.body || targetPost.title || 'Shared post').slice(0, 90),
        })
        .returning();
      broadcastNotification(notifyTargetUserId, notif);
    }

    res.json({
      success: true,
      data: {
        shareCount: updatedTarget.shareCount,
        createdPost,
        shareUrl: `/?post=${effectiveRootId}`,
      },
    });
  } catch (err) {
    console.error('Share post error:', err);
    res.status(500).json({ success: false, error: 'Failed to share post.' });
  }
});

// List users who shared a post
apiRouter.get('/posts/:id/shares', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const postId = Number(req.params.id);
    if (!Number.isFinite(postId) || postId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid post id.' });
    }
    const rows = await db
      .select()
      .from(postShares)
      .where(eq(postShares.postId, postId))
      .orderBy(desc(postShares.createdAt))
      .limit(30);

    res.json({
      success: true,
      data: rows.map((r) => ({
        id: r.id,
        userId: r.userId,
        actorType: r.actorType,
        actorId: r.actorId,
        actorDisplayName: r.actorDisplayName,
        shareMode: r.shareMode,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    console.error('List post shares error:', err);
    res.status(500).json({ success: false, error: 'Failed to load shares.' });
  }
});

apiRouter.post('/businesses/:id/reviews', requireAuth, (_req: AuthRequest, res: Response) => {
  res.status(410).json(singleProfileOnlyError);
});

// Facebook-style Global Search across People, Posts, Pages, Communities, Problems & Ideas
apiRouter.get('/search', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const q = String(req.query.q || '').trim();
    const limitParam = Math.min(30, Math.max(5, Number(req.query.limit) || 20));
    const emptyCounts = {
      all: 0,
      people: 0,
      posts: 0,
      pages: 0,
      communities: 0,
      problems: 0,
      ideas: 0,
      products: 0,
    };

    if (!q) {
      return res.json({
        success: true,
        data: {
          query: '',
          people: [],
          posts: [],
          pages: [],
          communities: [],
          problems: [],
          ideas: [],
          products: [],
          counts: emptyCounts,
        },
      });
    }

    const viewer = await buildViewerContext(req);
    const uid = req.dbUser?.id ?? null;
    const pattern = `%${q}%`;

    const blockedOrMutedUserIds = new Set<number>();
    const connectedUserIds = new Set<number>();
    const followedProfileIds = new Set<number>();
    const followedPageIds = new Set<number>();

    if (uid) {
      const [safetyRows, connRows, followRows, pgFollowRows] = await Promise.all([
        db
          .select()
          .from(userSafetyControls)
          .where(
            or(
              eq(userSafetyControls.ownerUserId, uid),
              eq(userSafetyControls.targetUserId, uid),
            ),
          ),
        db
          .select()
          .from(userConnections)
          .where(
            and(
              eq(userConnections.status, 'ACCEPTED'),
              or(
                eq(userConnections.requesterUserId, uid),
                eq(userConnections.addresseeUserId, uid),
              ),
            ),
          ),
        db
          .select()
          .from(profileFollows)
          .where(
            and(
              eq(profileFollows.followerUserId, uid),
              eq(profileFollows.targetActorType, 'PERSONAL'),
            ),
          ),
        db.select().from(pageFollows).where(eq(pageFollows.userId, uid)),
      ]);

      for (const s of safetyRows) {
        if (s.ownerUserId === uid && (s.relationType === 'BLOCKED' || s.relationType === 'MUTED')) {
          blockedOrMutedUserIds.add(s.targetUserId);
        }
        if (s.targetUserId === uid && s.relationType === 'BLOCKED') {
          blockedOrMutedUserIds.add(s.ownerUserId);
        }
      }
      for (const c of connRows) {
        connectedUserIds.add(c.requesterUserId === uid ? c.addresseeUserId : c.requesterUserId);
      }
      for (const f of followRows) {
        followedProfileIds.add(f.targetActorId);
      }
      for (const pf of pgFollowRows) {
        followedPageIds.add(pf.pageId);
      }
    }

    const [peopleRows, postRows, communityRows, pageRows, listingRows] = await Promise.all([
      db
        .select()
        .from(personalProfiles)
        .where(
          or(
            ilike(personalProfiles.displayName, pattern),
            ilike(personalProfiles.handle, pattern),
            ilike(personalProfiles.bio, pattern),
            ilike(personalProfiles.location, pattern),
            ilike(personalProfiles.workplace, pattern),
            ilike(personalProfiles.education, pattern),
          ),
        )
        .limit(limitParam),
      db
        .select()
        .from(posts)
        .where(
          and(
            eq(posts.moderationStatus, 'PUBLISHED'),
            or(
              ilike(posts.body, pattern),
              ilike(posts.title, pattern),
              ilike(posts.actorDisplayName, pattern),
              ilike(posts.checkinLocation, pattern),
              ilike(posts.sharedLinkTitle, pattern),
              ilike(posts.problemLocation, pattern),
              ilike(posts.problemCategory, pattern),
              ilike(posts.ideaCategory, pattern),
            ),
          ),
        )
        .orderBy(desc(posts.createdAt))
        .limit(60),
      db
        .select()
        .from(worlds)
        .where(
          or(
            ilike(worlds.name, pattern),
            ilike(worlds.nameBn, pattern),
            ilike(worlds.slug, pattern),
            ilike(worlds.category, pattern),
            ilike(worlds.description, pattern),
          ),
        )
        .orderBy(desc(worlds.memberCount))
        .limit(limitParam),
      db
        .select()
        .from(pages)
        .where(
          or(
            ilike(pages.name, pattern),
            ilike(pages.slug, pattern),
            ilike(pages.category, pattern),
            ilike(pages.description, pattern),
            ilike(pages.location, pattern),
          ),
        )
        .orderBy(desc(pages.followerCount))
        .limit(limitParam),
      db
        .select()
        .from(marketplaceListings)
        .where(
          and(
            eq(marketplaceListings.status, 'ACTIVE'),
            or(
              ilike(marketplaceListings.title, pattern),
              ilike(marketplaceListings.description, pattern),
              ilike(marketplaceListings.category, pattern),
              ilike(marketplaceListings.location, pattern),
              ilike(marketplaceListings.sellerName, pattern),
            ),
          ),
        )
        .orderBy(desc(marketplaceListings.isPromoted), desc(marketplaceListings.createdAt))
        .limit(limitParam),
    ]);

    const personalIds = peopleRows.map((p) => p.id);
    const followerCountMap = new Map<number, number>();
    if (personalIds.length > 0) {
      const fCounts = await db
        .select({
          targetActorId: profileFollows.targetActorId,
          count: sql<number>`count(*)::int`,
        })
        .from(profileFollows)
        .where(
          and(
            eq(profileFollows.targetActorType, 'PERSONAL'),
            inArray(profileFollows.targetActorId, personalIds),
          ),
        )
        .groupBy(profileFollows.targetActorId);
      for (const row of fCounts) {
        followerCountMap.set(row.targetActorId, Number(row.count) || 0);
      }
    }

    const filteredPeople = peopleRows
      .filter((p) => !blockedOrMutedUserIds.has(p.userId))
      .map((p) => {
        const ctx: ProfileAccessContext = {
          viewerUserId: uid,
          isOwnerOrAuthorizedMember: uid !== null && p.userId === uid,
          isConnected: connectedUserIds.has(p.userId),
          isBlockedEitherWay: blockedOrMutedUserIds.has(p.userId),
          isRestrictedByOwner: false,
        };
        return { p, ctx };
      })
      .filter(({ p, ctx }) => canViewProfile(p.privacyLevel || 'PUBLIC', ctx))
      .map(({ p, ctx }) => {
        const fp = (p.fieldPrivacy ?? {}) as Record<string, ProfileFieldVisibility>;
        return {
          id: p.id,
          userId: p.userId,
          handle: p.handle,
          displayName: p.displayName,
          avatarUrl: p.avatarUrl,
          bio: filterStringField(p.bio, 'bio', fp, ctx, 'PUBLIC'),
          location: filterStringField(p.location, 'location', fp, ctx, 'PUBLIC'),
          workplace: filterStringField(p.workplace, 'workplace', fp, ctx, 'PUBLIC'),
          education: filterStringField(p.education, 'education', fp, ctx, 'PUBLIC'),
          verified: p.verified,
          followerCount: followerCountMap.get(p.id) ?? 0,
          isFollowing: followedProfileIds.has(p.id),
          isConnected: connectedUserIds.has(p.userId),
        };
      });

    const hiddenPostIds = await getViewerHiddenPostIds(uid);
    const visiblePosts = await attachSharedPosts(
      postRows
        .filter((p) => !hiddenPostIds.has(p.id))
        .filter((p) => !isPostHiddenBySafety(p.authorUserId, blockedOrMutedUserIds, new Set()))
        .filter((p) => canViewerAccessPost(p, viewer))
        .map((p) => sanitizePostForViewer(p, viewer)),
      viewer,
    );

    const matchedNormalPosts = visiblePosts
      .filter((p) => p.postType === 'normal')
      .slice(0, limitParam);
    const matchedProblems = visiblePosts
      .filter((p) => p.postType === 'problem')
      .slice(0, limitParam);
    const matchedIdeas = visiblePosts
      .filter((p) => p.postType === 'idea')
      .slice(0, limitParam);

    const matchedCommunities = communityRows.map((w) => ({
      ...w,
      isJoined: viewer.joinedWorldIds.has(w.id),
    }));

    const matchedPages = pageRows.map((pg) => ({
      ...pg,
      isFollowing: followedPageIds.has(pg.id),
    }));

    const matchedProducts = await enrichMarketplaceListings(listingRows, uid);

    const counts = {
      people: filteredPeople.length,
      posts: matchedNormalPosts.length,
      pages: matchedPages.length,
      communities: matchedCommunities.length,
      problems: matchedProblems.length,
      ideas: matchedIdeas.length,
      products: matchedProducts.length,
      all:
        filteredPeople.length +
        matchedNormalPosts.length +
        matchedPages.length +
        matchedCommunities.length +
        matchedProblems.length +
        matchedIdeas.length +
        matchedProducts.length,
    };

    res.json({
      success: true,
      data: {
        query: q,
        people: filteredPeople,
        posts: matchedNormalPosts,
        pages: matchedPages,
        communities: matchedCommunities,
        problems: matchedProblems,
        ideas: matchedIdeas,
        products: matchedProducts,
        counts,
      },
    });
  } catch (err) {
    console.error('Global search error:', err);
    res.status(500).json({ success: false, error: 'Search failed.' });
  }
});

// ---------------------------------------------------------------------------
// @USERNAME AUTHENTICATION & PROFILE RESOLUTION
// ---------------------------------------------------------------------------
apiRouter.get('/auth/check-username', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const raw = String(req.query.username ?? '');
    const valid = validateUsername(raw);
    if (!valid.ok) {
      return res.json({
        success: true,
        data: { available: false, username: '', error: valid.error },
      });
    }

    const conditions = [sql`lower(${personalProfiles.handle}) = ${valid.username}`];
    if (req.dbUser) {
      conditions.push(ne(personalProfiles.userId, req.dbUser.id));
    }

    const [conflict] = await db
      .select({ id: personalProfiles.id })
      .from(personalProfiles)
      .where(and(...conditions))
      .limit(1);

    return res.json({
      success: true,
      data: {
        available: !conflict,
        username: valid.username,
        error: conflict ? `Username "@${valid.username}" is already taken.` : undefined,
      },
    });
  } catch (err) {
    console.error('Check username error:', err);
    res.status(500).json({ success: false, error: 'Failed to verify username.' });
  }
});

const registerSchema = z.object({
  displayName: z.string().trim().min(2).max(80),
  username: z.string().min(2).max(40),
  password: z.string().min(6).max(128),
  email: z.string().trim().email().max(140).optional().or(z.literal('')),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
});

apiRouter.post('/auth/register', authRateLimiter, async (req, res: Response) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid registration details.',
      });
    }

    const valid = validateUsername(parsed.data.username);
    if (!valid.ok) {
      return res.status(400).json({ success: false, error: valid.error });
    }

    const [existingHandle] = await db
      .select({ id: personalProfiles.id })
      .from(personalProfiles)
      .where(sql`lower(${personalProfiles.handle}) = ${valid.username}`)
      .limit(1);
    if (existingHandle) {
      return res.status(409).json({
        success: false,
        error: `Username "@${valid.username}" is already taken.`,
      });
    }

    const cleanEmail = parsed.data.email ? parsed.data.email.toLowerCase() : '';
    if (cleanEmail) {
      const [existingEmail] = await db
        .select({ id: users.id })
        .from(users)
        .where(sql`lower(${users.email}) = ${cleanEmail}`)
        .limit(1);
      if (existingEmail) {
        return res.status(409).json({
          success: false,
          error: 'An account with this email already exists.',
        });
      }
    }

    const rawPhone = (parsed.data.phone ?? '').trim();
    let normalizedPhone = '';
    if (rawPhone) {
      if (!isValidPhoneNumber(rawPhone)) {
        return res.status(400).json({
          success: false,
          error: 'Enter a valid phone number (e.g. 01XXXXXXXXX or +8801XXXXXXXXX).',
        });
      }
      normalizedPhone = normalizePhoneNumber(rawPhone);
      const [existingPhone] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.phone, normalizedPhone))
        .limit(1);
      if (existingPhone) {
        return res.status(409).json({
          success: false,
          error: 'An account with this phone number already exists.',
        });
      }
    }

    const uid = `local:${crypto.randomUUID()}`;
    const finalEmail = cleanEmail || `${valid.username}@somaj.local`;

    const [createdUser] = await db
      .insert(users)
      .values({
        uid,
        email: finalEmail,
        phone: normalizedPhone || null,
        passwordHash: hashPassword(parsed.data.password),
        displayName: parsed.data.displayName,
      })
      .returning();

    await db.insert(personalProfiles).values({
      userId: createdUser.id,
      handle: valid.username,
      displayName: parsed.data.displayName,
      contactEmail: cleanEmail,
      contactPhone: normalizedPhone,
      bio: 'Turning community ideas into measurable impact on SOMAJ.',
      location: 'Global · Dhaka / Remote',
      interests: ['Civic Innovation', 'Climate Resilience', 'Open Learning'],
    });

    await ensureProfilesForUser(createdUser);

    await writeAudit({
      userId: createdUser.id,
      actorType: 'PERSONAL',
      actorId: createdUser.id,
      action: 'AUTH_USERNAME_REGISTERED',
      resourceType: 'users',
      resourceId: String(createdUser.id),
      details: { username: valid.username, hasEmail: Boolean(cleanEmail), hasPhone: Boolean(normalizedPhone) },
    });

    const session = createSessionToken(createdUser);
    await recordUserSession({
      userId: createdUser.id,
      tokenJti: session.jti,
      req,
      expiresAt: session.expiresAt,
      notifyIfNewDevice: false,
    });

    return res.status(201).json({
      success: true,
      data: {
        token: session.token,
        username: valid.username,
        user: {
          id: createdUser.id,
          uid: createdUser.uid,
          email: createdUser.email,
          phone: createdUser.phone ?? '',
          displayName: createdUser.displayName,
          preferredLocale: createdUser.preferredLocale,
          platformRole: createdUser.platformRole,
          hasPassword: true,
          hasWalletPin: false,
          twoFactorEnabled: false,
        },
      },
    });
  } catch (err) {
    console.error('Register username error:', err);
    res.status(500).json({ success: false, error: 'Failed to create account.' });
  }
});

const loginSchema = z.object({
  identifier: z.string().trim().min(1).max(140).optional(),
  username: z.string().trim().min(1).max(140).optional(),
  email: z.string().trim().min(1).max(140).optional(),
  phone: z.string().trim().min(1).max(40).optional(),
  password: z.string().min(1).max(128),
});

apiRouter.post('/auth/login', authRateLimiter, async (req, res: Response) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: 'Email, phone number, or username and password are required.',
      });
    }

    const rawIdentifier = (
      parsed.data.identifier ??
      parsed.data.email ??
      parsed.data.phone ??
      parsed.data.username ??
      ''
    ).trim();
    if (!rawIdentifier) {
      return res.status(400).json({
        success: false,
        error: 'Email, phone number, or username is required.',
      });
    }

    const cleanUsername = rawIdentifier.replace(/^@+/, '').toLowerCase();
    let targetUser: typeof users.$inferSelect | undefined;

    if (rawIdentifier.includes('@') && !rawIdentifier.startsWith('@')) {
      const [byEmail] = await db
        .select()
        .from(users)
        .where(sql`lower(${users.email}) = ${rawIdentifier.toLowerCase()}`)
        .limit(1);
      targetUser = byEmail;
    } else if (looksLikePhoneInput(rawIdentifier)) {
      const normalizedPhone = normalizePhoneNumber(rawIdentifier);
      if (normalizedPhone) {
        const [byPhone] = await db
          .select()
          .from(users)
          .where(eq(users.phone, normalizedPhone))
          .limit(1);
        targetUser = byPhone;

        if (!targetUser) {
          const allProfilesWithPhone = await db
            .select({ user: users, contactPhone: personalProfiles.contactPhone })
            .from(personalProfiles)
            .innerJoin(users, eq(personalProfiles.userId, users.id))
            .where(sql`${personalProfiles.contactPhone} <> ''`);
          const matched = allProfilesWithPhone.find(
            (row) => normalizePhoneNumber(row.contactPhone) === normalizedPhone,
          );
          if (matched) {
            targetUser = matched.user;
            if (!matched.user.phone) {
              await db
                .update(users)
                .set({ phone: normalizedPhone })
                .where(eq(users.id, matched.user.id))
                .catch(() => {});
            }
          }
        }
      }

      if (!targetUser) {
        const [byHandle] = await db
          .select({ user: users })
          .from(personalProfiles)
          .innerJoin(users, eq(personalProfiles.userId, users.id))
          .where(sql`lower(${personalProfiles.handle}) = ${cleanUsername}`)
          .limit(1);
        targetUser = byHandle?.user;
      }
    } else {
      const [byHandle] = await db
        .select({ user: users })
        .from(personalProfiles)
        .innerJoin(users, eq(personalProfiles.userId, users.id))
        .where(sql`lower(${personalProfiles.handle}) = ${cleanUsername}`)
        .limit(1);
      targetUser = byHandle?.user;
    }

    if (!targetUser) {
      return res.status(401).json({
        success: false,
        error: 'Invalid email, phone number, username, or password.',
      });
    }

    if (targetUser.lockedUntil && targetUser.lockedUntil.getTime() > Date.now()) {
      const minsLeft = Math.max(1, Math.ceil((targetUser.lockedUntil.getTime() - Date.now()) / 60_000));
      return res.status(423).json({
        success: false,
        error: `Account temporarily locked due to too many failed attempts. Retry in ${minsLeft} minute(s).`,
      });
    }

    if (!targetUser.passwordHash) {
      return res.status(401).json({
        success: false,
        error:
          'This account uses Google Sign-In and has no password yet. Continue with Google and set a password in Settings → Security.',
      });
    }

    if (!verifyPassword(parsed.data.password, targetUser.passwordHash)) {
      const nextFailures = (targetUser.failedLoginAttempts || 0) + 1;
      const shouldLock = nextFailures >= 5;
      await db
        .update(users)
        .set({
          failedLoginAttempts: shouldLock ? 0 : nextFailures,
          lockedUntil: shouldLock ? new Date(Date.now() + 15 * 60 * 1000) : null,
        })
        .where(eq(users.id, targetUser.id));

      await writeAudit({
        userId: targetUser.id,
        actorType: 'PERSONAL',
        actorId: targetUser.id,
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'users',
        resourceId: String(targetUser.id),
        details: { attempts: nextFailures, locked: shouldLock },
      });

      return res.status(shouldLock ? 423 : 401).json({
        success: false,
        error: shouldLock
          ? 'Too many incorrect password attempts. Account locked for 15 minutes.'
          : 'Invalid email, phone number, username, or password.',
      });
    }

    if (targetUser.status !== 'ACTIVE') {
      return res.status(403).json({ success: false, error: 'This account is inactive.' });
    }

    if (targetUser.failedLoginAttempts > 0 || targetUser.lockedUntil) {
      await db
        .update(users)
        .set({ failedLoginAttempts: 0, lockedUntil: null })
        .where(eq(users.id, targetUser.id));
    }

    const bundle = await ensureProfilesForUser(targetUser);
    const settings = await ensureUserSettings(targetUser.id);

    if (settings.twoFactorEnabled && targetUser.twoFactorSecret) {
      const challengeToken = createTwoFactorChallengeToken(targetUser.id);
      return res.json({
        success: true,
        data: {
          requiresTwoFactor: true,
          challengeToken,
          username: bundle.personalProfile.handle,
          displayName: targetUser.displayName,
        },
      });
    }

    const session = createSessionToken(targetUser);
    await recordUserSession({
      userId: targetUser.id,
      tokenJti: session.jti,
      req,
      expiresAt: session.expiresAt,
      notifyIfNewDevice: true,
    });

    await writeAudit({
      userId: targetUser.id,
      actorType: 'PERSONAL',
      actorId: targetUser.id,
      action: 'AUTH_LOGIN_SUCCESS',
      resourceType: 'users',
      resourceId: String(targetUser.id),
      details: { username: bundle.personalProfile.handle },
    });

    return res.json({
      success: true,
      data: {
        token: session.token,
        username: bundle.personalProfile.handle,
        user: {
          id: targetUser.id,
          uid: targetUser.uid,
          email: targetUser.email,
          phone: targetUser.phone ?? '',
          displayName: targetUser.displayName,
          preferredLocale: targetUser.preferredLocale,
          platformRole: targetUser.platformRole,
          hasPassword: true,
          hasWalletPin: Boolean(targetUser.walletPinHash),
          twoFactorEnabled: false,
        },
      },
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ success: false, error: 'Login failed.' });
  }
});

apiRouter.post('/auth/2fa/verify', authRateLimiter, async (req, res: Response) => {
  try {
    const challengeToken = String(req.body?.challengeToken || '');
    const code = String(req.body?.code || '').trim();
    const challenge = verifyTwoFactorChallengeToken(challengeToken);
    if (!challenge) {
      return res.status(401).json({
        success: false,
        error: '2FA verification session expired. Please sign in again.',
      });
    }

    const [targetUser] = await db
      .select()
      .from(users)
      .where(eq(users.id, challenge.userId))
      .limit(1);
    if (!targetUser || targetUser.status !== 'ACTIVE' || !targetUser.twoFactorSecret) {
      return res.status(401).json({ success: false, error: 'Account 2FA verification failed.' });
    }

    let valid = verifyTotpCode(targetUser.twoFactorSecret, code);
    if (!valid && Array.isArray(targetUser.twoFactorRecoveryHashes)) {
      const consumed = consumeRecoveryCode(code, targetUser.twoFactorRecoveryHashes);
      if (consumed.matched) {
        valid = true;
        await db
          .update(users)
          .set({ twoFactorRecoveryHashes: consumed.remainingHashes })
          .where(eq(users.id, targetUser.id));
      }
    }

    if (!valid) {
      return res.status(401).json({
        success: false,
        error: 'Invalid 6-digit authenticator code or recovery code.',
      });
    }

    const bundle = await ensureProfilesForUser(targetUser);
    const session = createSessionToken(targetUser);
    await recordUserSession({
      userId: targetUser.id,
      tokenJti: session.jti,
      req,
      expiresAt: session.expiresAt,
      notifyIfNewDevice: true,
    });

    await writeAudit({
      userId: targetUser.id,
      actorType: 'PERSONAL',
      actorId: targetUser.id,
      action: 'AUTH_LOGIN_SUCCESS',
      resourceType: 'users',
      resourceId: String(targetUser.id),
      details: { username: bundle.personalProfile.handle, twoFactor: true },
    });

    return res.json({
      success: true,
      data: {
        token: session.token,
        username: bundle.personalProfile.handle,
        user: {
          id: targetUser.id,
          uid: targetUser.uid,
          email: targetUser.email,
          phone: targetUser.phone ?? '',
          displayName: targetUser.displayName,
          preferredLocale: targetUser.preferredLocale,
          platformRole: targetUser.platformRole,
          hasPassword: Boolean(targetUser.passwordHash),
          hasWalletPin: Boolean(targetUser.walletPinHash),
          twoFactorEnabled: true,
        },
      },
    });
  } catch (err) {
    console.error('2FA login verify error:', err);
    res.status(500).json({ success: false, error: '2FA verification failed.' });
  }
});

const setPasswordSchema = z.object({
  currentPassword: z.string().max(128).optional(),
  newPassword: z.string().min(6).max(128),
});

apiRouter.post('/auth/set-password', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = setPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.issues[0]?.message || 'Password must be at least 6 characters.',
      });
    }

    const user = req.dbUser!;
    if (user.passwordHash) {
      if (!parsed.data.currentPassword) {
        return res.status(400).json({
          success: false,
          error: 'Current password is required to set a new password.',
        });
      }
      if (!verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
        return res.status(400).json({
          success: false,
          error: 'Current password is incorrect.',
        });
      }
    }

    await db
      .update(users)
      .set({ passwordHash: hashPassword(parsed.data.newPassword) })
      .where(eq(users.id, user.id));

    await writeAudit({
      userId: user.id,
      actorType: 'PERSONAL',
      actorId: user.id,
      action: 'AUTH_PASSWORD_UPDATED',
      resourceType: 'users',
      resourceId: String(user.id),
    });

    return res.json({ success: true, data: { hasPassword: true } });
  } catch (err) {
    console.error('Set password error:', err);
    res.status(500).json({ success: false, error: 'Failed to save password.' });
  }
});

const updateContactSchema = z.object({
  email: z.string().trim().email().max(140).optional(),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
});

apiRouter.patch('/auth/contact', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = updateContactSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid email or phone number.',
      });
    }

    const uid = req.dbUser!.id;
    const updates: Partial<typeof users.$inferInsert> = {};

    if (typeof parsed.data.email === 'string' && parsed.data.email.trim()) {
      const cleanEmail = parsed.data.email.trim().toLowerCase();
      const [conflictEmail] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(sql`lower(${users.email}) = ${cleanEmail}`, ne(users.id, uid)))
        .limit(1);
      if (conflictEmail) {
        return res.status(409).json({
          success: false,
          error: 'An account with this email already exists.',
        });
      }
      updates.email = cleanEmail;
    }

    if (parsed.data.phone !== undefined) {
      const rawPhone = parsed.data.phone.trim();
      if (!rawPhone) {
        updates.phone = null;
      } else {
        if (!isValidPhoneNumber(rawPhone)) {
          return res.status(400).json({
            success: false,
            error: 'Enter a valid phone number (e.g. 01XXXXXXXXX or +8801XXXXXXXXX).',
          });
        }
        const normalizedPhone = normalizePhoneNumber(rawPhone);
        const [conflictPhone] = await db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.phone, normalizedPhone), ne(users.id, uid)))
          .limit(1);
        if (conflictPhone) {
          return res.status(409).json({
            success: false,
            error: 'An account with this phone number already exists.',
          });
        }
        updates.phone = normalizedPhone;
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.json({
        success: true,
        data: { email: req.dbUser!.email, phone: req.dbUser!.phone ?? '' },
      });
    }

    const [updatedUser] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, uid))
      .returning();

    if (updates.email !== undefined || updates.phone !== undefined) {
      await db
        .update(personalProfiles)
        .set({
          ...(updates.email !== undefined ? { contactEmail: updates.email } : {}),
          ...(updates.phone !== undefined ? { contactPhone: updates.phone ?? '' } : {}),
        })
        .where(eq(personalProfiles.userId, uid));
    }

    await writeAudit({
      userId: uid,
      actorType: 'PERSONAL',
      actorId: uid,
      action: 'AUTH_CONTACT_UPDATED',
      resourceType: 'users',
      resourceId: String(uid),
      details: {
        emailUpdated: updates.email !== undefined,
        phoneUpdated: updates.phone !== undefined,
      },
    });

    return res.json({
      success: true,
      data: {
        email: updatedUser.email,
        phone: updatedUser.phone ?? '',
      },
    });
  } catch (err) {
    console.error('Update auth contact error:', err);
    res.status(500).json({ success: false, error: 'Failed to update login contact details.' });
  }
});

apiRouter.get('/users/by-username/:username', async (req, res: Response) => {
  try {
    const clean = decodeURIComponent(String(req.params.username || ''))
      .trim()
      .replace(/^@+/, '')
      .toLowerCase();
    if (!clean) {
      return res.status(400).json({ success: false, error: 'Missing username.' });
    }
    const [profile] = await db
      .select()
      .from(personalProfiles)
      .where(sql`lower(${personalProfiles.handle}) = ${clean}`)
      .limit(1);
    if (!profile) {
      return res.status(404).json({ success: false, error: 'User profile not found.' });
    }
    return res.json({
      success: true,
      data: {
        type: 'profile',
        actorType: 'PERSONAL',
        actorId: profile.id,
        slug: profile.handle,
        username: profile.handle,
        displayName: profile.displayName,
      },
    });
  } catch (err) {
    console.error('Resolve username error:', err);
    res.status(500).json({ success: false, error: 'Failed to resolve username.' });
  }
});
