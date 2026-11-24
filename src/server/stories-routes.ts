import express, { Router, Response } from 'express';
import { and, asc, desc, eq, gt, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { db, withDbRetry } from '../db/index.ts';
import {
  auditLogs,
  conversationMembers,
  conversations,
  messageReceipts,
  messageRequests,
  messages,
  moderationReports,
  notifications,
  personalProfiles,
  posts,
  stories,
  storyMedia,
  storyMutes,
  storyPrivacy,
  storyReactions,
  storyReplies,
  storyViews,
  userConnections,
  userPresence,
  userSafetyControls,
  users,
} from '../db/schema.ts';
import { AuthRequest, optionalAuth, requireAuth } from '../middleware/auth.ts';
import { ensureSeeded } from '../db/seed.ts';
import {
  buildLastMessagePreview,
  determineDirectChatRouting,
  MessagingPrivacy,
  SlidingWindowRateLimiter,
} from '../lib/messenger-rules.ts';
import {
  broadcastConversationMessage,
  broadcastEcosystemEvent,
  broadcastNotification,
  broadcastToUsers,
  isUserConnectedOnline,
} from './realtime.ts';

export const storiesRouter = Router();

const STORY_UPLOAD_DIR = path.resolve(process.cwd(), 'uploads', 'stories');
const MAX_STORY_MEDIA_BYTES = 24 * 1024 * 1024; // 24 MB
const STORY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours strictly on server clock

const storyUploadLimiter = new SlidingWindowRateLimiter(20, 10 * 60 * 1000);
const storyCreateLimiter = new SlidingWindowRateLimiter(15, 10 * 60 * 1000);
const storyReplyLimiter = new SlidingWindowRateLimiter(30, 5 * 60 * 1000);

const ALLOWED_IMAGE_MIMES = new Map<string, string>([
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

const ALLOWED_VIDEO_MIMES = new Map<string, string>([
  ['video/mp4', 'mp4'],
  ['video/webm', 'webm'],
  ['video/quicktime', 'mov'],
  ['video/x-m4v', 'm4v'],
]);

const STORY_REACTION_TYPES = ['like', 'love', 'care', 'haha', 'wow', 'sad', 'angry'] as const;
type StoryReactionKey = (typeof STORY_REACTION_TYPES)[number];

let lastExpirySweepMs = 0;

export async function expireStaleStories(force = false): Promise<void> {
  const nowMs = Date.now();
  if (!force && nowMs - lastExpirySweepMs < 60_000) {
    return;
  }
  lastExpirySweepMs = nowMs;
  const nowDate = new Date(nowMs);
  try {
    await withDbRetry(async () => {
      await db
        .update(stories)
        .set({
          status: sql`CASE WHEN ${stories.archiveEnabled} = true THEN 'ARCHIVED' ELSE 'DELETED' END`,
        })
        .where(and(eq(stories.status, 'ACTIVE'), lte(stories.expiresAt, nowDate)));
    });
  } catch (err) {
    lastExpirySweepMs = 0;
    console.warn('Story expiry sweep warning:', err instanceof Error ? err.message : err);
  }
}

function normalizeStoryMediaUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('/uploads/stories/') ||
    trimmed.startsWith('/uploads/reels/') ||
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

function encodeCursor(offset: number, snapshotMs: number): string {
  return Buffer.from(JSON.stringify({ offset, snapshotMs }), 'utf8').toString('base64url');
}

function decodeCursor(raw: string | undefined): { offset: number; snapshotMs: number } {
  if (!raw) return { offset: 0, snapshotMs: Date.now() };
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as {
      offset?: number;
      snapshotMs?: number;
    };
    return {
      offset: Number.isFinite(parsed.offset) && (parsed.offset ?? 0) >= 0 ? Number(parsed.offset) : 0,
      snapshotMs:
        Number.isFinite(parsed.snapshotMs) && (parsed.snapshotMs ?? 0) > 0
          ? Number(parsed.snapshotMs)
          : Date.now(),
    };
  } catch {
    return { offset: 0, snapshotMs: Date.now() };
  }
}

async function getViewerSafetyNetworkAndMutes(viewerUserId: number | null) {
  const blockedUserIds = new Set<number>();
  const connectedUserIds = new Set<number>();
  const mutedCreatorIds = new Set<number>();

  if (!viewerUserId) {
    return { blockedUserIds, connectedUserIds, mutedCreatorIds };
  }

  const [safetyRows, connRows, muteRows] = await Promise.all([
    db
      .select()
      .from(userSafetyControls)
      .where(
        and(
          eq(userSafetyControls.relationType, 'BLOCKED'),
          or(
            eq(userSafetyControls.ownerUserId, viewerUserId),
            eq(userSafetyControls.targetUserId, viewerUserId),
          ),
        ),
      ),
    db
      .select()
      .from(userConnections)
      .where(
        and(
          eq(userConnections.status, 'ACCEPTED'),
          or(
            eq(userConnections.requesterUserId, viewerUserId),
            eq(userConnections.addresseeUserId, viewerUserId),
          ),
        ),
      ),
    db
      .select({ mutedUserId: storyMutes.mutedUserId })
      .from(storyMutes)
      .where(eq(storyMutes.ownerUserId, viewerUserId)),
  ]);

  for (const row of safetyRows) {
    blockedUserIds.add(row.ownerUserId === viewerUserId ? row.targetUserId : row.ownerUserId);
  }
  for (const row of connRows) {
    connectedUserIds.add(
      row.requesterUserId === viewerUserId ? row.addresseeUserId : row.requesterUserId,
    );
  }
  for (const row of muteRows) {
    mutedCreatorIds.add(row.mutedUserId);
  }

  return { blockedUserIds, connectedUserIds, mutedCreatorIds };
}

function canViewerAccessStory(params: {
  story: typeof stories.$inferSelect;
  viewerUserId: number | null;
  blockedUserIds: Set<number>;
  connectedUserIds: Set<number>;
  allowedUserIds: Set<number>;
  hiddenUserIds: Set<number>;
  allowArchivedForOwner?: boolean;
}): boolean {
  const {
    story,
    viewerUserId,
    blockedUserIds,
    connectedUserIds,
    allowedUserIds,
    hiddenUserIds,
    allowArchivedForOwner = false,
  } = params;

  if (story.status === 'DELETED') return false;
  const nowMs = Date.now();
  const isExpired = story.expiresAt.getTime() <= nowMs;
  const isOwn = viewerUserId !== null && story.authorUserId === viewerUserId;

  if (story.status === 'ARCHIVED' || isExpired) {
    if (!(allowArchivedForOwner && isOwn && story.archiveEnabled)) {
      return false;
    }
  }

  if (isOwn) return true;
  if (viewerUserId !== null && blockedUserIds.has(story.authorUserId)) return false;
  if (viewerUserId !== null && hiddenUserIds.has(viewerUserId)) return false;

  const audience = story.audienceType || 'PUBLIC';
  if (audience === 'ONLY_ME') {
    return false;
  }
  if (audience === 'CONNECTIONS') {
    return viewerUserId !== null && connectedUserIds.has(story.authorUserId);
  }
  if (audience === 'CUSTOM') {
    return viewerUserId !== null && allowedUserIds.has(viewerUserId);
  }
  return audience === 'PUBLIC';
}

async function hydrateStories(
  storyRows: Array<typeof stories.$inferSelect>,
  viewerUserId: number | null,
) {
  if (storyRows.length === 0) return [];
  const storyIds = storyRows.map((s) => s.id);
  const authorIds = Array.from(new Set(storyRows.map((s) => s.authorUserId)));

  const [
    authorProfiles,
    authorUsers,
    mediaRows,
    privacyRows,
    viewCountRows,
    reactionCountRows,
    replyCountRows,
    viewerViewRows,
    viewerReactionRows,
  ] = await Promise.all([
    db
      .select()
      .from(personalProfiles)
      .where(inArray(personalProfiles.userId, authorIds)),
    db
      .select({ id: users.id, displayName: users.displayName })
      .from(users)
      .where(inArray(users.id, authorIds)),
    db.select().from(storyMedia).where(inArray(storyMedia.storyId, storyIds)),
    db.select().from(storyPrivacy).where(inArray(storyPrivacy.storyId, storyIds)),
    db
      .select({
        storyId: storyViews.storyId,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(storyViews)
      .where(inArray(storyViews.storyId, storyIds))
      .groupBy(storyViews.storyId),
    db
      .select({
        storyId: storyReactions.storyId,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(storyReactions)
      .where(inArray(storyReactions.storyId, storyIds))
      .groupBy(storyReactions.storyId),
    db
      .select({
        storyId: storyReplies.storyId,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(storyReplies)
      .where(inArray(storyReplies.storyId, storyIds))
      .groupBy(storyReplies.storyId),
    viewerUserId
      ? db
          .select({ storyId: storyViews.storyId })
          .from(storyViews)
          .where(
            and(
              inArray(storyViews.storyId, storyIds),
              eq(storyViews.viewerUserId, viewerUserId),
            ),
          )
      : Promise.resolve([]),
    viewerUserId
      ? db
          .select({
            storyId: storyReactions.storyId,
            reactionType: storyReactions.reactionType,
          })
          .from(storyReactions)
          .where(
            and(
              inArray(storyReactions.storyId, storyIds),
              eq(storyReactions.userId, viewerUserId),
            ),
          )
      : Promise.resolve([]),
  ]);

  const profileMap = new Map(authorProfiles.map((p) => [p.userId, p]));
  const userMap = new Map(authorUsers.map((u) => [u.id, u]));
  const mediaMap = new Map<number, typeof storyMedia.$inferSelect>();
  for (const m of mediaRows) {
    if (!mediaMap.has(m.storyId)) mediaMap.set(m.storyId, m);
  }

  const allowMap = new Map<number, number[]>();
  const hideMap = new Map<number, number[]>();
  for (const pr of privacyRows) {
    if (pr.ruleType === 'ALLOW') {
      const list = allowMap.get(pr.storyId) ?? [];
      list.push(pr.targetUserId);
      allowMap.set(pr.storyId, list);
    } else if (pr.ruleType === 'HIDE') {
      const list = hideMap.get(pr.storyId) ?? [];
      list.push(pr.targetUserId);
      hideMap.set(pr.storyId, list);
    }
  }

  const viewCountMap = new Map(viewCountRows.map((r) => [r.storyId, r.count]));
  const reactionCountMap = new Map(reactionCountRows.map((r) => [r.storyId, r.count]));
  const replyCountMap = new Map(replyCountRows.map((r) => [r.storyId, r.count]));
  const viewedSet = new Set(viewerViewRows.map((r) => r.storyId));
  const myReactionMap = new Map(viewerReactionRows.map((r) => [r.storyId, r.reactionType]));
  const nowMs = Date.now();

  return storyRows.map((s) => {
    const prof = profileMap.get(s.authorUserId);
    const usr = userMap.get(s.authorUserId);
    const med = mediaMap.get(s.id) ?? null;
    const isOwn = viewerUserId !== null && s.authorUserId === viewerUserId;
    const isExpired = s.expiresAt.getTime() <= nowMs || s.status === 'ARCHIVED';

    return {
      id: s.id,
      publicId: s.publicId,
      authorUserId: s.authorUserId,
      authorProfileId: prof?.id ?? s.authorUserId,
      authorDisplayName: prof?.displayName || usr?.displayName || 'SOMAJ Member',
      authorHandle: prof?.handle || `member-${s.authorUserId}`,
      authorAvatarUrl: prof?.avatarUrl || '',
      authorVerified: Boolean(prof?.verified),
      storyType: s.storyType as 'PHOTO' | 'VIDEO' | 'TEXT',
      caption: s.caption,
      textOverlay: s.textOverlay,
      textColor: s.textColor,
      backgroundStyle: s.backgroundStyle,
      stickers: Array.isArray(s.stickers) ? s.stickers : [],
      audioTrack: s.audioTrack,
      durationSec: s.durationSec,
      audienceType: s.audienceType as 'PUBLIC' | 'CONNECTIONS' | 'CUSTOM' | 'ONLY_ME',
      ...(isOwn
        ? {
            allowedUserIds: allowMap.get(s.id) ?? [],
            excludedUserIds: hideMap.get(s.id) ?? [],
          }
        : {}),
      archiveEnabled: s.archiveEnabled,
      status: s.status as 'ACTIVE' | 'ARCHIVED' | 'DELETED',
      media: med
        ? {
            id: med.id,
            storyId: med.storyId,
            mediaType: med.mediaType as 'IMAGE' | 'VIDEO',
            storageKey: med.storageKey,
            url: med.url,
            thumbnailUrl: med.thumbnailUrl,
            mimeType: med.mimeType,
            sizeBytes: med.sizeBytes,
            durationSec: med.durationSec,
          }
        : null,
      viewCount: viewCountMap.get(s.id) ?? 0,
      reactionCount: reactionCountMap.get(s.id) ?? 0,
      replyCount: replyCountMap.get(s.id) ?? 0,
      hasViewed: isOwn ? true : viewedSet.has(s.id),
      myReaction: (myReactionMap.get(s.id) as StoryReactionKey | undefined) ?? null,
      canShare: s.audienceType !== 'ONLY_ME' && s.audienceType !== 'CUSTOM',
      isOwn,
      isExpired,
      expiresAt: s.expiresAt.toISOString(),
      createdAt: s.createdAt.toISOString(),
    };
  });
}

async function resolveStoryLookup(rawId: string): Promise<typeof stories.$inferSelect | null> {
  const clean = String(rawId || '').trim();
  if (!clean) return null;
  if (/^\d+$/.test(clean)) {
    const id = Number(clean);
    if (!Number.isFinite(id) || id <= 0) return null;
    const [row] = await db.select().from(stories).where(eq(stories.id, id)).limit(1);
    return row ?? null;
  }
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean)) {
    const [row] = await db.select().from(stories).where(eq(stories.publicId, clean)).limit(1);
    return row ?? null;
  }
  return null;
}

async function getStoryPrivacySets(storyId: number) {
  const rows = await db
    .select()
    .from(storyPrivacy)
    .where(eq(storyPrivacy.storyId, storyId));
  const allowedUserIds = new Set<number>();
  const hiddenUserIds = new Set<number>();
  for (const r of rows) {
    if (r.ruleType === 'ALLOW') allowedUserIds.add(r.targetUserId);
    if (r.ruleType === 'HIDE') hiddenUserIds.add(r.targetUserId);
  }
  return { allowedUserIds, hiddenUserIds };
}

// ---------------------------------------------------------------------------
// 1. MEDIA UPLOAD (Photo / Short Video)
// ---------------------------------------------------------------------------
storiesRouter.post(
  '/stories/upload',
  express.raw({ type: 'application/octet-stream', limit: '26mb' }),
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.dbUser!.id;
      const rate = storyUploadLimiter.consume(`story_up:${uid}`);
      if (!rate.allowed) {
        return res.status(429).json({
          success: false,
          error: 'Upload rate limit reached. Please wait a moment before uploading another story.',
        });
      }

      const rawBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (rawBuffer.length === 0) {
        return res.status(400).json({ success: false, error: 'Uploaded file cannot be empty.' });
      }
      if (rawBuffer.length > MAX_STORY_MEDIA_BYTES) {
        return res.status(400).json({
          success: false,
          error: 'Story media exceeds the 24 MB size limit.',
        });
      }

      const mimeType = String(req.headers['x-mime-type'] || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const durationSec = Math.min(
        60,
        Math.max(1, Math.round(Number(req.headers['x-duration-sec'] || 0) || 0)),
      );

      let mediaType: 'IMAGE' | 'VIDEO' | null = null;
      let ext = '';
      if (ALLOWED_IMAGE_MIMES.has(mimeType)) {
        mediaType = 'IMAGE';
        ext = ALLOWED_IMAGE_MIMES.get(mimeType)!;
      } else if (ALLOWED_VIDEO_MIMES.has(mimeType)) {
        mediaType = 'VIDEO';
        ext = ALLOWED_VIDEO_MIMES.get(mimeType)!;
      }

      if (!mediaType || !ext) {
        return res.status(400).json({
          success: false,
          error: 'Unsupported story media type. Allowed: JPG, PNG, WEBP, MP4, WebM, MOV.',
        });
      }

      await fs.mkdir(STORY_UPLOAD_DIR, { recursive: true });
      const storageKey = `${Date.now()}-${crypto.randomUUID()}.${ext}`;
      await fs.writeFile(path.join(STORY_UPLOAD_DIR, storageKey), rawBuffer);

      return res.status(201).json({
        success: true,
        data: {
          mediaType,
          storageKey,
          url: `/uploads/stories/${storageKey}`,
          mimeType,
          sizeBytes: rawBuffer.length,
          durationSec: mediaType === 'VIDEO' ? durationSec : 5,
        },
      });
    } catch (err) {
      console.error('Story upload error:', err);
      res.status(500).json({ success: false, error: 'Failed to upload story media.' });
    }
  },
);

// ---------------------------------------------------------------------------
// 2. ACTIVE STORIES FEED (Carousel grouped by Creator, 24h Expiry & Privacy)
// ---------------------------------------------------------------------------
storiesRouter.get('/stories/feed', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    await expireStaleStories();

    const viewerUserId = req.dbUser?.id ?? null;
    const limit = Math.min(30, Math.max(4, Number(req.query.limit || 20) || 20));
    const cursor = decodeCursor(typeof req.query.cursor === 'string' ? req.query.cursor : undefined);

    const { blockedUserIds, connectedUserIds, mutedCreatorIds } =
      await getViewerSafetyNetworkAndMutes(viewerUserId);

    // Query strictly non-expired ACTIVE stories on server UTC clock
    const activeRows = await db
      .select()
      .from(stories)
      .where(and(eq(stories.status, 'ACTIVE'), gt(stories.expiresAt, new Date())))
      .orderBy(asc(stories.createdAt));

    if (activeRows.length === 0) {
      return res.json({ success: true, data: { groups: [], nextCursor: null, hasMore: false } });
    }

    const privacyAll = await db
      .select()
      .from(storyPrivacy)
      .where(inArray(storyPrivacy.storyId, activeRows.map((r) => r.id)));

    const allowByStory = new Map<number, Set<number>>();
    const hideByStory = new Map<number, Set<number>>();
    for (const pr of privacyAll) {
      if (pr.ruleType === 'ALLOW') {
        const set = allowByStory.get(pr.storyId) ?? new Set<number>();
        set.add(pr.targetUserId);
        allowByStory.set(pr.storyId, set);
      } else if (pr.ruleType === 'HIDE') {
        const set = hideByStory.get(pr.storyId) ?? new Set<number>();
        set.add(pr.targetUserId);
        hideByStory.set(pr.storyId, set);
      }
    }

    const visibleRows = activeRows.filter((s) => {
      const isOwn = viewerUserId !== null && s.authorUserId === viewerUserId;
      if (!isOwn && viewerUserId !== null && mutedCreatorIds.has(s.authorUserId)) {
        return false;
      }
      return canViewerAccessStory({
        story: s,
        viewerUserId,
        blockedUserIds,
        connectedUserIds,
        allowedUserIds: allowByStory.get(s.id) ?? new Set<number>(),
        hiddenUserIds: hideByStory.get(s.id) ?? new Set<number>(),
      });
    });

    const hydrated = await hydrateStories(visibleRows, viewerUserId);

    // Group chronologically by creator (single unified personal profile)
    const groupMap = new Map<
      number,
      {
        authorUserId: number;
        authorDisplayName: string;
        authorHandle: string;
        authorAvatarUrl: string;
        authorVerified: boolean;
        isOwn: boolean;
        hasUnseen: boolean;
        unseenCount: number;
        latestStoryAt: string;
        coverPreviewUrl: string;
        coverBackgroundStyle: string;
        coverStoryType: 'PHOTO' | 'VIDEO' | 'TEXT';
        coverTextOverlay: string;
        stories: typeof hydrated;
      }
    >();

    for (const st of hydrated) {
      let grp = groupMap.get(st.authorUserId);
      if (!grp) {
        grp = {
          authorUserId: st.authorUserId,
          authorDisplayName: st.authorDisplayName,
          authorHandle: st.authorHandle,
          authorAvatarUrl: st.authorAvatarUrl,
          authorVerified: st.authorVerified,
          isOwn: st.isOwn,
          hasUnseen: false,
          unseenCount: 0,
          latestStoryAt: st.createdAt,
          coverPreviewUrl: st.media?.thumbnailUrl || st.media?.url || '',
          coverBackgroundStyle: st.backgroundStyle,
          coverStoryType: st.storyType,
          coverTextOverlay: st.textOverlay || st.caption,
          stories: [],
        };
        groupMap.set(st.authorUserId, grp);
      }

      grp.stories.push(st);
      if (!st.hasViewed) {
        grp.hasUnseen = true;
        grp.unseenCount += 1;
      }
      if (new Date(st.createdAt).getTime() >= new Date(grp.latestStoryAt).getTime()) {
        grp.latestStoryAt = st.createdAt;
        grp.coverPreviewUrl = st.media?.thumbnailUrl || st.media?.url || grp.coverPreviewUrl;
        grp.coverBackgroundStyle = st.backgroundStyle;
        grp.coverStoryType = st.storyType;
        grp.coverTextOverlay = st.textOverlay || st.caption;
      }
    }

    const sortedGroups = Array.from(groupMap.values()).sort((a, b) => {
      if (a.isOwn !== b.isOwn) return a.isOwn ? -1 : 1;
      if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
      return new Date(b.latestStoryAt).getTime() - new Date(a.latestStoryAt).getTime();
    });

    const pageSlice = sortedGroups.slice(cursor.offset, cursor.offset + limit);
    const hasMore = cursor.offset + limit < sortedGroups.length;
    const nextCursor = hasMore ? encodeCursor(cursor.offset + limit, cursor.snapshotMs) : null;

    return res.json({
      success: true,
      data: {
        groups: pageSlice,
        nextCursor,
        hasMore,
      },
    });
  } catch (err) {
    console.error('Load stories feed error:', err);
    res.status(500).json({ success: false, error: 'Failed to load stories.' });
  }
});

// ---------------------------------------------------------------------------
// 3. HELPER: Connections List for Audience / Hide Pickers
// ---------------------------------------------------------------------------
storiesRouter.get('/stories/connections', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = req.dbUser!.id;
    const [connRows, allProfiles] = await Promise.all([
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
        .select({
          userId: personalProfiles.userId,
          displayName: personalProfiles.displayName,
          handle: personalProfiles.handle,
          avatarUrl: personalProfiles.avatarUrl,
          verified: personalProfiles.verified,
        })
        .from(personalProfiles)
        .where(ne(personalProfiles.userId, uid)),
    ]);

    const connectedSet = new Set<number>(
      connRows.map((c) => (c.requesterUserId === uid ? c.addresseeUserId : c.requesterUserId)),
    );

    const sorted = [...allProfiles].sort((a, b) => {
      const aConn = connectedSet.has(a.userId) ? 1 : 0;
      const bConn = connectedSet.has(b.userId) ? 1 : 0;
      if (aConn !== bConn) return bConn - aConn;
      return a.displayName.localeCompare(b.displayName);
    });

    return res.json({ success: true, data: sorted });
  } catch (err) {
    console.error('Story connections list error:', err);
    res.status(500).json({ success: false, error: 'Failed to load audience list.' });
  }
});

// ---------------------------------------------------------------------------
// 4. MY STORIES & PRIVATE ARCHIVE + MUTED CREATORS
// ---------------------------------------------------------------------------
storiesRouter.get('/stories/archive', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await expireStaleStories();
    const uid = req.dbUser!.id;

    const [myRows, muteRows] = await Promise.all([
      db
        .select()
        .from(stories)
        .where(and(eq(stories.authorUserId, uid), ne(stories.status, 'DELETED')))
        .orderBy(desc(stories.createdAt))
        .limit(80),
      db
        .select({
          userId: storyMutes.mutedUserId,
          mutedAt: storyMutes.createdAt,
        })
        .from(storyMutes)
        .where(eq(storyMutes.ownerUserId, uid))
        .orderBy(desc(storyMutes.createdAt)),
    ]);

    const hydrated = await hydrateStories(myRows, uid);
    const activeStories = hydrated.filter((s) => s.status === 'ACTIVE' && !s.isExpired);
    const archivedStories = hydrated.filter(
      (s) => s.archiveEnabled && (s.status === 'ARCHIVED' || s.isExpired),
    );

    const mutedIds = muteRows.map((m) => m.userId);
    const mutedProfiles =
      mutedIds.length > 0
        ? await db
            .select({
              userId: personalProfiles.userId,
              displayName: personalProfiles.displayName,
              handle: personalProfiles.handle,
              avatarUrl: personalProfiles.avatarUrl,
              verified: personalProfiles.verified,
            })
            .from(personalProfiles)
            .where(inArray(personalProfiles.userId, mutedIds))
        : [];
    const mutedProfMap = new Map(mutedProfiles.map((p) => [p.userId, p]));

    const mutedCreators = muteRows.map((m) => {
      const p = mutedProfMap.get(m.userId);
      return {
        userId: m.userId,
        displayName: p?.displayName || `Member #${m.userId}`,
        handle: p?.handle || `member-${m.userId}`,
        avatarUrl: p?.avatarUrl || '',
        verified: Boolean(p?.verified),
        mutedAt: m.mutedAt.toISOString(),
      };
    });

    return res.json({
      success: true,
      data: {
        activeStories,
        archivedStories,
        mutedCreators,
      },
    });
  } catch (err) {
    console.error('Story archive error:', err);
    res.status(500).json({ success: false, error: 'Failed to load story archive.' });
  }
});

// ---------------------------------------------------------------------------
// 5. DIRECT STORY LOOKUP (Strict Privacy & Expiry Enforced)
// ---------------------------------------------------------------------------
storiesRouter.get('/stories/:id', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    await expireStaleStories();
    const row = await resolveStoryLookup(req.params.id);
    if (!row || row.status === 'DELETED') {
      return res.status(404).json({ success: false, error: 'Story not found.' });
    }

    const viewerUserId = req.dbUser?.id ?? null;
    const [{ blockedUserIds, connectedUserIds }, { allowedUserIds, hiddenUserIds }] =
      await Promise.all([
        getViewerSafetyNetworkAndMutes(viewerUserId),
        getStoryPrivacySets(row.id),
      ]);

    const allowed = canViewerAccessStory({
      story: row,
      viewerUserId,
      blockedUserIds,
      connectedUserIds,
      allowedUserIds,
      hiddenUserIds,
      allowArchivedForOwner: true,
    });

    if (!allowed) {
      return res.status(403).json({
        success: false,
        error: 'You do not have permission to view this story or it has expired.',
      });
    }

    const [hydrated] = await hydrateStories([row], viewerUserId);
    return res.json({ success: true, data: hydrated });
  } catch (err) {
    console.error('Get story error:', err);
    res.status(500).json({ success: false, error: 'Failed to load story.' });
  }
});

// ---------------------------------------------------------------------------
// 6. CREATE STORY
// ---------------------------------------------------------------------------
const createStorySchema = z.object({
  storyType: z.enum(['PHOTO', 'VIDEO', 'TEXT']),
  caption: z.string().trim().max(400).optional().default(''),
  textOverlay: z.string().trim().max(280).optional().default(''),
  textColor: z.string().trim().max(32).optional().default('#FFFFFF'),
  backgroundStyle: z
    .string()
    .trim()
    .max(240)
    .optional()
    .default('linear-gradient(135deg, #102A43 0%, #2563EB 55%, #12B8A6 100%)'),
  stickers: z
    .array(
      z.object({
        id: z.string().max(40),
        emoji: z.string().min(1).max(16),
        x: z.number().min(0).max(100),
        y: z.number().min(0).max(100),
      }),
    )
    .max(12)
    .optional()
    .default([]),
  audioTrack: z.string().trim().max(140).optional().default(''),
  durationSec: z.number().int().min(3).max(60).optional(),
  audienceType: z.enum(['PUBLIC', 'CONNECTIONS', 'CUSTOM', 'ONLY_ME']).optional().default('PUBLIC'),
  allowedUserIds: z.array(z.number().int().positive()).max(100).optional().default([]),
  excludedUserIds: z.array(z.number().int().positive()).max(100).optional().default([]),
  archiveEnabled: z.boolean().optional().default(true),
  media: z
    .object({
      mediaType: z.enum(['IMAGE', 'VIDEO']),
      storageKey: z.string().max(200).optional().default(''),
      url: z.string().min(1).max(2_000_000),
      thumbnailUrl: z.string().max(500_000).optional().default(''),
      mimeType: z.string().max(120).optional().default('image/jpeg'),
      sizeBytes: z.number().int().nonnegative().optional().default(0),
      durationSec: z.number().int().min(0).max(60).optional().default(0),
    })
    .nullable()
    .optional(),
});

storiesRouter.post('/stories', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = req.dbUser!.id;
    const rate = storyCreateLimiter.consume(`story_create:${uid}`);
    if (!rate.allowed) {
      return res.status(429).json({
        success: false,
        error: 'You are creating stories too quickly. Please wait briefly.',
      });
    }

    const parsed = createStorySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid story details.',
      });
    }

    const d = parsed.data;
    if (d.storyType === 'PHOTO') {
      if (!d.media || d.media.mediaType !== 'IMAGE') {
        return res.status(400).json({ success: false, error: 'Upload or select a photo for a Photo Story.' });
      }
      if (!normalizeStoryMediaUrl(d.media.url)) {
        return res.status(400).json({ success: false, error: 'Invalid photo URL.' });
      }
    } else if (d.storyType === 'VIDEO') {
      if (!d.media || d.media.mediaType !== 'VIDEO') {
        return res.status(400).json({ success: false, error: 'Upload a short video for a Video Story.' });
      }
      if (!normalizeStoryMediaUrl(d.media.url)) {
        return res.status(400).json({ success: false, error: 'Invalid video URL.' });
      }
      if ((d.media.durationSec ?? 0) > 60) {
        return res.status(400).json({ success: false, error: 'Story video duration cannot exceed 60 seconds.' });
      }
    } else {
      if (!d.textOverlay && !d.caption) {
        return res.status(400).json({ success: false, error: 'Write text for your Text Story.' });
      }
    }

    if (d.audienceType === 'CUSTOM' && d.allowedUserIds.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Select at least one person for a Custom Story audience.',
      });
    }

    // Server UTC time strictly enforces 24-hour expiration
    const now = new Date();
    const expiresAt = new Date(now.getTime() + STORY_TTL_MS);
    const effectiveDuration =
      d.storyType === 'VIDEO'
        ? Math.min(60, Math.max(3, d.media?.durationSec || d.durationSec || 15))
        : Math.min(15, Math.max(3, d.durationSec || 5));

    const createdStory = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(stories)
        .values({
          authorUserId: uid,
          storyType: d.storyType,
          caption: d.caption,
          textOverlay: d.textOverlay,
          textColor: d.textColor,
          backgroundStyle: d.backgroundStyle,
          stickers: d.stickers,
          audioTrack: d.audioTrack,
          durationSec: effectiveDuration,
          audienceType: d.audienceType,
          archiveEnabled: d.archiveEnabled,
          status: 'ACTIVE',
          expiresAt,
          createdAt: now,
        })
        .returning();

      if (d.media && (d.storyType === 'PHOTO' || d.storyType === 'VIDEO')) {
        await tx.insert(storyMedia).values({
          storyId: inserted.id,
          mediaType: d.media.mediaType,
          storageKey: d.media.storageKey,
          url: normalizeStoryMediaUrl(d.media.url),
          thumbnailUrl: d.media.thumbnailUrl
            ? normalizeStoryMediaUrl(d.media.thumbnailUrl)
            : d.media.mediaType === 'IMAGE'
              ? normalizeStoryMediaUrl(d.media.url)
              : '',
          mimeType: d.media.mimeType,
          sizeBytes: d.media.sizeBytes,
          durationSec: d.media.mediaType === 'VIDEO' ? effectiveDuration : 0,
        });
      }

      const privacyValues: Array<typeof storyPrivacy.$inferInsert> = [];
      const uniqueAllow = Array.from(new Set(d.allowedUserIds.filter((id) => id !== uid)));
      const uniqueHide = Array.from(new Set(d.excludedUserIds.filter((id) => id !== uid)));

      if (d.audienceType === 'CUSTOM') {
        for (const targetUserId of uniqueAllow) {
          privacyValues.push({ storyId: inserted.id, targetUserId, ruleType: 'ALLOW' });
        }
      }
      for (const targetUserId of uniqueHide) {
        privacyValues.push({ storyId: inserted.id, targetUserId, ruleType: 'HIDE' });
      }
      if (privacyValues.length > 0) {
        await tx.insert(storyPrivacy).values(privacyValues).onConflictDoNothing();
      }

      return inserted;
    });

    const [hydrated] = await hydrateStories([createdStory], uid);
    broadcastEcosystemEvent('story:created', {
      id: hydrated.id,
      authorUserId: uid,
    });

    return res.status(201).json({ success: true, data: hydrated });
  } catch (err) {
    console.error('Create story error:', err);
    res.status(500).json({ success: false, error: 'Failed to publish story.' });
  }
});

// ---------------------------------------------------------------------------
// 7. MANAGE AUDIENCE & DELETE STORY (Owner Only)
// ---------------------------------------------------------------------------
const updateAudienceSchema = z.object({
  audienceType: z.enum(['PUBLIC', 'CONNECTIONS', 'CUSTOM', 'ONLY_ME']),
  allowedUserIds: z.array(z.number().int().positive()).max(100).optional().default([]),
  excludedUserIds: z.array(z.number().int().positive()).max(100).optional().default([]),
  archiveEnabled: z.boolean().optional(),
});

storiesRouter.patch('/stories/:id/audience', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const story = await resolveStoryLookup(req.params.id);
    if (!story || story.status === 'DELETED') {
      return res.status(404).json({ success: false, error: 'Story not found.' });
    }
    const uid = req.dbUser!.id;
    if (story.authorUserId !== uid) {
      return res.status(403).json({ success: false, error: 'Only the story owner can manage its audience.' });
    }

    const parsed = updateAudienceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }
    const d = parsed.data;
    if (d.audienceType === 'CUSTOM' && d.allowedUserIds.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Select at least one person for a Custom Story audience.',
      });
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(stories)
        .set({
          audienceType: d.audienceType,
          ...(typeof d.archiveEnabled === 'boolean' ? { archiveEnabled: d.archiveEnabled } : {}),
        })
        .where(eq(stories.id, story.id))
        .returning();

      await tx.delete(storyPrivacy).where(eq(storyPrivacy.storyId, story.id));

      const values: Array<typeof storyPrivacy.$inferInsert> = [];
      if (d.audienceType === 'CUSTOM') {
        for (const targetId of Array.from(new Set(d.allowedUserIds.filter((id) => id !== uid)))) {
          values.push({ storyId: story.id, targetUserId: targetId, ruleType: 'ALLOW' });
        }
      }
      for (const targetId of Array.from(new Set(d.excludedUserIds.filter((id) => id !== uid)))) {
        values.push({ storyId: story.id, targetUserId: targetId, ruleType: 'HIDE' });
      }
      if (values.length > 0) {
        await tx.insert(storyPrivacy).values(values).onConflictDoNothing();
      }

      return row;
    });

    const [hydrated] = await hydrateStories([updated], uid);
    return res.json({ success: true, data: hydrated });
  } catch (err) {
    console.error('Update story audience error:', err);
    res.status(500).json({ success: false, error: 'Failed to update story audience.' });
  }
});

storiesRouter.delete('/stories/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const story = await resolveStoryLookup(req.params.id);
    if (!story || story.status === 'DELETED') {
      return res.status(404).json({ success: false, error: 'Story not found.' });
    }
    const uid = req.dbUser!.id;
    if (story.authorUserId !== uid && req.dbUser!.platformRole !== 'ADMIN') {
      return res.status(403).json({ success: false, error: 'Only the story owner can delete this story.' });
    }

    await db.update(stories).set({ status: 'DELETED' }).where(eq(stories.id, story.id));
    return res.json({ success: true, data: { deletedId: story.id } });
  } catch (err) {
    console.error('Delete story error:', err);
    res.status(500).json({ success: false, error: 'Failed to delete story.' });
  }
});

// ---------------------------------------------------------------------------
// 8. UNIQUE VIEW TRACKING & OWNER VIEWER LIST
// ---------------------------------------------------------------------------
storiesRouter.post('/stories/:id/view', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await expireStaleStories();
    const story = await resolveStoryLookup(req.params.id);
    if (!story || story.status === 'DELETED') {
      return res.status(404).json({ success: false, error: 'Story not found.' });
    }

    const uid = req.dbUser!.id;
    const [{ blockedUserIds, connectedUserIds }, { allowedUserIds, hiddenUserIds }] =
      await Promise.all([
        getViewerSafetyNetworkAndMutes(uid),
        getStoryPrivacySets(story.id),
      ]);

    const allowed = canViewerAccessStory({
      story,
      viewerUserId: uid,
      blockedUserIds,
      connectedUserIds,
      allowedUserIds,
      hiddenUserIds,
    });
    if (!allowed) {
      return res.status(403).json({ success: false, error: 'Cannot access this story.' });
    }

    if (story.authorUserId !== uid) {
      await db
        .insert(storyViews)
        .values({ storyId: story.id, viewerUserId: uid })
        .onConflictDoNothing();
    }

    const [countRow] = await db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(storyViews)
      .where(eq(storyViews.storyId, story.id));

    return res.json({
      success: true,
      data: {
        storyId: story.id,
        viewCount: countRow?.count ?? 0,
        hasViewed: true,
      },
    });
  } catch (err) {
    console.error('Story view error:', err);
    res.status(500).json({ success: false, error: 'Failed to record story view.' });
  }
});

storiesRouter.get('/stories/:id/viewers', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const story = await resolveStoryLookup(req.params.id);
    if (!story || story.status === 'DELETED') {
      return res.status(404).json({ success: false, error: 'Story not found.' });
    }

    const uid = req.dbUser!.id;
    if (story.authorUserId !== uid) {
      return res.status(403).json({
        success: false,
        error: 'Only the story creator can view the viewer list.',
      });
    }

    const [viewRows, reactionRows] = await Promise.all([
      db
        .select()
        .from(storyViews)
        .where(eq(storyViews.storyId, story.id))
        .orderBy(desc(storyViews.viewedAt)),
      db.select().from(storyReactions).where(eq(storyReactions.storyId, story.id)),
    ]);

    const viewerIds = Array.from(new Set(viewRows.map((v) => v.viewerUserId)));
    const profiles =
      viewerIds.length > 0
        ? await db
            .select({
              userId: personalProfiles.userId,
              displayName: personalProfiles.displayName,
              handle: personalProfiles.handle,
              avatarUrl: personalProfiles.avatarUrl,
              verified: personalProfiles.verified,
            })
            .from(personalProfiles)
            .where(inArray(personalProfiles.userId, viewerIds))
        : [];
    const profileMap = new Map(profiles.map((p) => [p.userId, p]));
    const reactionMap = new Map(reactionRows.map((r) => [r.userId, r.reactionType]));

    const viewers = viewRows.map((v) => {
      const prof = profileMap.get(v.viewerUserId);
      return {
        viewerUserId: v.viewerUserId,
        displayName: prof?.displayName || `Member #${v.viewerUserId}`,
        handle: prof?.handle || `member-${v.viewerUserId}`,
        avatarUrl: prof?.avatarUrl || '',
        verified: Boolean(prof?.verified),
        reactionType: (reactionMap.get(v.viewerUserId) as StoryReactionKey | undefined) ?? null,
        viewedAt: v.viewedAt.toISOString(),
      };
    });

    return res.json({ success: true, data: viewers });
  } catch (err) {
    console.error('Story viewers error:', err);
    res.status(500).json({ success: false, error: 'Failed to load story viewers.' });
  }
});

// ---------------------------------------------------------------------------
// 9. EMOJI REACTIONS
// ---------------------------------------------------------------------------
const storyReactSchema = z.object({
  reactionType: z.enum(STORY_REACTION_TYPES),
});

storiesRouter.post('/stories/:id/react', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await expireStaleStories();
    const story = await resolveStoryLookup(req.params.id);
    if (!story || story.status === 'DELETED') {
      return res.status(404).json({ success: false, error: 'Story not found.' });
    }

    const parsed = storyReactSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: 'Invalid reaction type.' });
    }

    const uid = req.dbUser!.id;
    const [{ blockedUserIds, connectedUserIds }, { allowedUserIds, hiddenUserIds }] =
      await Promise.all([
        getViewerSafetyNetworkAndMutes(uid),
        getStoryPrivacySets(story.id),
      ]);

    const allowed = canViewerAccessStory({
      story,
      viewerUserId: uid,
      blockedUserIds,
      connectedUserIds,
      allowedUserIds,
      hiddenUserIds,
    });
    if (!allowed) {
      return res.status(403).json({ success: false, error: 'Cannot react to this story.' });
    }

    const [existing] = await db
      .select()
      .from(storyReactions)
      .where(and(eq(storyReactions.storyId, story.id), eq(storyReactions.userId, uid)))
      .limit(1);

    let activeReaction: StoryReactionKey | null = parsed.data.reactionType;
    if (existing) {
      if (existing.reactionType === parsed.data.reactionType) {
        await db.delete(storyReactions).where(eq(storyReactions.id, existing.id));
        activeReaction = null;
      } else {
        await db
          .update(storyReactions)
          .set({ reactionType: parsed.data.reactionType })
          .where(eq(storyReactions.id, existing.id));
      }
    } else {
      await db.insert(storyReactions).values({
        storyId: story.id,
        userId: uid,
        reactionType: parsed.data.reactionType,
      });
    }

    const [countRow] = await db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(storyReactions)
      .where(eq(storyReactions.storyId, story.id));

    if (activeReaction && story.authorUserId !== uid) {
      const [senderProf] = await db
        .select()
        .from(personalProfiles)
        .where(eq(personalProfiles.userId, uid))
        .limit(1);
      const senderName = senderProf?.displayName || req.dbUser!.displayName;
      const emojiMap: Record<StoryReactionKey, string> = {
        like: '👍',
        love: '❤️',
        care: '🤗',
        haha: '😂',
        wow: '😮',
        sad: '😢',
        angry: '😡',
      };
      const [notif] = await db
        .insert(notifications)
        .values({
          recipientUserId: story.authorUserId,
          actorType: 'PERSONAL',
          actorId: senderProf?.id ?? uid,
          eventType: 'STORY_REACTION',
          title: `${senderName} reacted ${emojiMap[activeReaction]} to your Story`,
          body: (story.textOverlay || story.caption || 'Story update').slice(0, 90),
        })
        .returning();
      broadcastNotification(story.authorUserId, notif);
    }

    return res.json({
      success: true,
      data: {
        storyId: story.id,
        myReaction: activeReaction,
        reactionCount: countRow?.count ?? 0,
      },
    });
  } catch (err) {
    console.error('Story reaction error:', err);
    res.status(500).json({ success: false, error: 'Failed to react to story.' });
  }
});

// ---------------------------------------------------------------------------
// 10. REPLY VIA SOMAJ MESSENGER
// ---------------------------------------------------------------------------
const storyReplySchema = z.object({
  body: z.string().trim().min(1).max(1000),
  sourceLocale: z.enum(['en', 'bn']).optional().default('en'),
});

storiesRouter.post('/stories/:id/reply', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await expireStaleStories();
    const uid = req.dbUser!.id;
    const rate = storyReplyLimiter.consume(`story_reply:${uid}`);
    if (!rate.allowed) {
      return res.status(429).json({
        success: false,
        error: 'Too many replies sent quickly. Please wait a moment.',
      });
    }

    const story = await resolveStoryLookup(req.params.id);
    if (!story || story.status === 'DELETED') {
      return res.status(404).json({ success: false, error: 'Story not found.' });
    }
    if (story.authorUserId === uid) {
      return res.status(400).json({
        success: false,
        error: 'You cannot send a Messenger reply to your own story.',
      });
    }

    const parsed = storyReplySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }

    const [{ blockedUserIds, connectedUserIds }, { allowedUserIds, hiddenUserIds }] =
      await Promise.all([
        getViewerSafetyNetworkAndMutes(uid),
        getStoryPrivacySets(story.id),
      ]);

    const allowed = canViewerAccessStory({
      story,
      viewerUserId: uid,
      blockedUserIds,
      connectedUserIds,
      allowedUserIds,
      hiddenUserIds,
    });
    if (!allowed) {
      return res.status(403).json({
        success: false,
        error: 'You do not have permission to reply to this story.',
      });
    }

    const targetUserId = story.authorUserId;
    if (blockedUserIds.has(targetUserId)) {
      return res.status(403).json({ success: false, error: 'Messaging unavailable because a block is active.' });
    }

    // Find existing direct 1:1 thread or create one reusing Messenger routing rules
    const myConvs = await db
      .select({ conversationId: conversationMembers.conversationId })
      .from(conversationMembers)
      .where(eq(conversationMembers.userId, uid));

    let conversationId: number | null = null;
    if (myConvs.length > 0) {
      const candidateIds = myConvs.map((c) => c.conversationId);
      const shared = await db
        .select({ conversationId: conversationMembers.conversationId })
        .from(conversationMembers)
        .innerJoin(conversations, eq(conversationMembers.conversationId, conversations.id))
        .where(
          and(
            inArray(conversationMembers.conversationId, candidateIds),
            eq(conversationMembers.userId, targetUserId),
            eq(conversations.kind, 'DIRECT'),
            eq(conversations.isGroup, false),
          ),
        )
        .limit(1);
      if (shared.length > 0) {
        conversationId = shared[0].conversationId;
      }
    }

    const [targetPresence, senderProf] = await Promise.all([
      db.select().from(userPresence).where(eq(userPresence.userId, targetUserId)).limit(1),
      db.select().from(personalProfiles).where(eq(personalProfiles.userId, uid)).limit(1),
    ]);

    const senderProfile = senderProf[0] ?? null;
    const senderName = senderProfile?.displayName || req.dbUser!.displayName;
    const targetPres = targetPresence[0] ?? null;

    if (conversationId) {
      const [reqRow] = await db
        .select()
        .from(messageRequests)
        .where(eq(messageRequests.conversationId, conversationId))
        .limit(1);
      if (reqRow && (reqRow.status === 'DECLINED' || reqRow.status === 'BLOCKED')) {
        return res.status(403).json({
          success: false,
          error: 'Messaging is restricted for this conversation.',
        });
      }
      await db
        .update(conversationMembers)
        .set({ deletedAt: null, isArchived: false, leftAt: null })
        .where(
          and(
            eq(conversationMembers.conversationId, conversationId),
            or(
              eq(conversationMembers.userId, uid),
              eq(conversationMembers.userId, targetUserId),
            ),
          ),
        );
    } else {
      const routing = determineDirectChatRouting({
        isBlocked: false,
        areConnected: connectedUserIds.has(targetUserId),
        recipientPrivacy: (targetPres?.messagingPrivacy as MessagingPrivacy) ?? 'EVERYONE',
        hasAcceptedExistingThread: false,
      });

      if (routing === 'FORBIDDEN_PRIVACY') {
        return res.status(403).json({
          success: false,
          error: 'This user only accepts Messenger replies from connected members.',
        });
      }

      const [conv] = await db
        .insert(conversations)
        .values({
          kind: 'DIRECT',
          title: '',
          isGroup: false,
          createdByUserId: uid,
          lastMessageAt: new Date(),
          lastMessagePreview: '',
        })
        .returning();
      conversationId = conv.id;

      await db.insert(conversationMembers).values([
        { conversationId, userId: uid, role: 'MEMBER' },
        { conversationId, userId: targetUserId, role: 'MEMBER' },
      ]);

      if (routing === 'MESSAGE_REQUEST') {
        await db.insert(messageRequests).values({
          conversationId,
          senderUserId: uid,
          recipientUserId: targetUserId,
          status: 'PENDING',
        });
      }
    }

    const snippet = (story.textOverlay || story.caption || story.storyType).slice(0, 48);
    const messengerBody = `Replied to your story${snippet ? ` ("${snippet}")` : ''}: ${parsed.data.body}`;

    const [createdMsg] = await db
      .insert(messages)
      .values({
        conversationId,
        senderUserId: uid,
        senderActorType: 'PERSONAL',
        senderName,
        sourceLocale: parsed.data.sourceLocale,
        messageType: 'TEXT',
        body: messengerBody,
      })
      .returning();

    const preview = buildLastMessagePreview({ messageType: 'TEXT', body: messengerBody });
    await db
      .update(conversations)
      .set({ lastMessageAt: new Date(), lastMessagePreview: preview, updatedAt: new Date() })
      .where(eq(conversations.id, conversationId));

    await db
      .update(conversationMembers)
      .set({ lastReadMessageId: createdMsg.id, deletedAt: null })
      .where(
        and(
          eq(conversationMembers.conversationId, conversationId),
          eq(conversationMembers.userId, uid),
        ),
      );

    const recipientOnline = isUserConnectedOnline(targetUserId);
    if (recipientOnline) {
      await db
        .insert(messageReceipts)
        .values({ messageId: createdMsg.id, userId: targetUserId, status: 'DELIVERED' })
        .onConflictDoNothing();
    }

    const [replyRow] = await db
      .insert(storyReplies)
      .values({
        storyId: story.id,
        senderUserId: uid,
        recipientUserId: targetUserId,
        conversationId,
        messageId: createdMsg.id,
        body: parsed.data.body,
      })
      .returning();

    const [replyCountRow] = await db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(storyReplies)
      .where(eq(storyReplies.storyId, story.id));

    const hydratedMsg = {
      id: createdMsg.id,
      conversationId,
      senderUserId: uid,
      senderActorType: 'PERSONAL' as const,
      senderName,
      senderHandle: senderProfile?.handle || `member-${uid}`,
      senderAvatarUrl: senderProfile?.avatarUrl || '',
      sourceLocale: createdMsg.sourceLocale,
      messageType: 'TEXT' as const,
      body: createdMsg.body,
      isDeleted: false,
      editedAt: null,
      replyTo: null,
      forwardedFromSenderName: null,
      attachments: [],
      reactions: [],
      deliveryStatus: recipientOnline ? ('DELIVERED' as const) : ('SENT' as const),
      seenByUserIds: [],
      createdAt: createdMsg.createdAt.toISOString(),
    };

    broadcastConversationMessage(conversationId, hydratedMsg, [uid, targetUserId]);
    broadcastToUsers([uid, targetUserId], 'conversation:updated', { conversationId });

    if (!targetPres?.muteAllPush) {
      const [notif] = await db
        .insert(notifications)
        .values({
          recipientUserId: targetUserId,
          actorType: 'PERSONAL',
          actorId: senderProfile?.id ?? uid,
          eventType: 'STORY_REPLY',
          title: `${senderName} replied to your Story`,
          body: parsed.data.body.slice(0, 95),
        })
        .returning();
      broadcastNotification(targetUserId, notif);
    }

    return res.status(201).json({
      success: true,
      data: {
        reply: replyRow,
        conversationId,
        messageId: createdMsg.id,
        replyCount: replyCountRow?.count ?? 0,
      },
    });
  } catch (err) {
    console.error('Story reply error:', err);
    res.status(500).json({ success: false, error: 'Failed to send story reply.' });
  }
});

// ---------------------------------------------------------------------------
// 11. EXPLICIT SHARE STORY TO FEED (Only when privacy allows)
// ---------------------------------------------------------------------------
storiesRouter.post('/stories/:id/share', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await expireStaleStories();
    const story = await resolveStoryLookup(req.params.id);
    if (!story || story.status === 'DELETED') {
      return res.status(404).json({ success: false, error: 'Story not found.' });
    }

    const uid = req.dbUser!.id;
    const [{ blockedUserIds, connectedUserIds }, { allowedUserIds, hiddenUserIds }] =
      await Promise.all([
        getViewerSafetyNetworkAndMutes(uid),
        getStoryPrivacySets(story.id),
      ]);

    const allowed = canViewerAccessStory({
      story,
      viewerUserId: uid,
      blockedUserIds,
      connectedUserIds,
      allowedUserIds,
      hiddenUserIds,
    });
    if (!allowed) {
      return res.status(403).json({ success: false, error: 'Cannot access this story.' });
    }
    if (story.audienceType === 'ONLY_ME' || story.audienceType === 'CUSTOM') {
      return res.status(403).json({
        success: false,
        error: 'Private or custom-audience stories cannot be shared.',
      });
    }

    const [authorProf, sharerProf, medRows] = await Promise.all([
      db
        .select()
        .from(personalProfiles)
        .where(eq(personalProfiles.userId, story.authorUserId))
        .limit(1),
      db.select().from(personalProfiles).where(eq(personalProfiles.userId, uid)).limit(1),
      db.select().from(storyMedia).where(eq(storyMedia.storyId, story.id)).limit(1),
    ]);

    const authorName = authorProf[0]?.displayName || 'SOMAJ Member';
    const sharerName = sharerProf[0]?.displayName || req.dbUser!.displayName;
    const sharerActorId = sharerProf[0]?.id ?? uid;
    const med = medRows[0] ?? null;

    const noteText =
      typeof req.body?.note === 'string' && req.body.note.trim()
        ? `${req.body.note.trim()}\n\n`
        : '';
    const storySummary = story.textOverlay || story.caption || `Shared ${authorName}'s Story`;
    const postBody = `${noteText}📖 Shared from ${authorName}'s Story:\n${storySummary}`;

    const [createdPost] = await db
      .insert(posts)
      .values({
        authorUserId: uid,
        actorType: 'PERSONAL',
        actorId: sharerActorId,
        actorDisplayName: sharerName,
        postType: 'normal',
        normalFormat: med ? (med.mediaType === 'VIDEO' ? 'video' : 'photo') : 'status',
        kind: 'SHARE',
        sourceLocale: 'en',
        title: `Shared ${authorName}'s Story`,
        body: postBody,
        mediaUrls: med && med.mediaType === 'IMAGE' ? [med.url] : [],
        videoUrl: med && med.mediaType === 'VIDEO' ? med.url : '',
        visibility: story.audienceType === 'CONNECTIONS' ? 'CONNECTIONS' : 'PUBLIC',
      })
      .returning();

    broadcastEcosystemEvent('post:created', createdPost);

    return res.status(201).json({ success: true, data: { post: createdPost } });
  } catch (err) {
    console.error('Share story error:', err);
    res.status(500).json({ success: false, error: 'Failed to share story.' });
  }
});

// ---------------------------------------------------------------------------
// 12. REPORT STORY & MUTE / UNMUTE CREATOR STORIES
// ---------------------------------------------------------------------------
const reportStorySchema = z.object({
  category: z.string().trim().min(2).max(50).optional().default('harassment'),
  reason: z.string().trim().min(3).max(240),
  details: z.string().trim().max(800).optional().default(''),
});

storiesRouter.post('/stories/:id/report', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const story = await resolveStoryLookup(req.params.id);
    if (!story || story.status === 'DELETED') {
      return res.status(404).json({ success: false, error: 'Story not found.' });
    }

    const parsed = reportStorySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }

    const uid = req.dbUser!.id;
    const [report] = await db
      .insert(moderationReports)
      .values({
        reporterUserId: uid,
        targetType: 'STORY',
        targetId: story.id,
        category: parsed.data.category,
        subcategory: 'story_content',
        reason: parsed.data.reason,
        details: parsed.data.details,
      })
      .returning();

    await db.insert(auditLogs).values({
      userId: uid,
      actorType: 'PERSONAL',
      actorId: uid,
      action: 'STORY_REPORTED',
      resourceType: 'stories',
      resourceId: String(story.id),
      details: { reportId: report.id, category: parsed.data.category },
    });

    return res.status(201).json({ success: true, data: report });
  } catch (err) {
    console.error('Report story error:', err);
    res.status(500).json({ success: false, error: 'Failed to report story.' });
  }
});

storiesRouter.post(
  '/stories/mute/:targetUserId',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const targetUserId = Number(req.params.targetUserId);
      const uid = req.dbUser!.id;
      if (!Number.isFinite(targetUserId) || targetUserId <= 0 || targetUserId === uid) {
        return res.status(400).json({ success: false, error: 'Invalid user to mute.' });
      }

      const [existing] = await db
        .select()
        .from(storyMutes)
        .where(
          and(eq(storyMutes.ownerUserId, uid), eq(storyMutes.mutedUserId, targetUserId)),
        )
        .limit(1);

      if (existing) {
        await db.delete(storyMutes).where(eq(storyMutes.id, existing.id));
        return res.json({ success: true, data: { muted: false, targetUserId } });
      }

      await db.insert(storyMutes).values({
        ownerUserId: uid,
        mutedUserId: targetUserId,
      });

      return res.json({ success: true, data: { muted: true, targetUserId } });
    } catch (err) {
      console.error('Mute story creator error:', err);
      res.status(500).json({ success: false, error: 'Failed to update story mute setting.' });
    }
  },
);
