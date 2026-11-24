import { and, eq, inArray, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  businesses,
  personalProfiles,
  postHides,
  posts,
  professionalProfiles,
  userSafetyControls,
} from '../db/schema.ts';
import { canViewerAccessPost, sanitizePostForViewer, ViewerContext } from '../lib/post-filters.ts';
import { NormalPostFormat, PostType } from '../lib/taxonomy.ts';
import { ActorType, SharedPostSnapshot } from '../types/somaj.ts';

export async function getViewerHiddenPostIds(userId: number | null): Promise<Set<number>> {
  if (!userId) return new Set<number>();
  const rows = await db
    .select({ postId: postHides.postId })
    .from(postHides)
    .where(eq(postHides.userId, userId));
  return new Set(rows.map((r) => r.postId));
}

export async function getViewerBlockedAndMutedIds(userId: number | null): Promise<Set<number>> {
  const blockedOrMuted = new Set<number>();
  if (!userId) return blockedOrMuted;

  const safetyRows = await db
    .select()
    .from(userSafetyControls)
    .where(
      or(
        eq(userSafetyControls.ownerUserId, userId),
        and(
          eq(userSafetyControls.targetUserId, userId),
          eq(userSafetyControls.relationType, 'BLOCKED'),
        ),
      ),
    );

  for (const s of safetyRows) {
    if (s.ownerUserId === userId && (s.relationType === 'BLOCKED' || s.relationType === 'MUTED')) {
      blockedOrMuted.add(s.targetUserId);
    }
    if (s.targetUserId === userId && s.relationType === 'BLOCKED') {
      blockedOrMuted.add(s.ownerUserId);
    }
  }
  return blockedOrMuted;
}

export async function enrichPostsWithAuthorMeta<
  T extends { actorType: string; actorId: number },
>(
  items: T[],
): Promise<Array<T & { authorAvatarUrl: string | null; authorVerified: boolean }>> {
  if (items.length === 0) return [];

  const personalIds = Array.from(
    new Set(items.filter((i) => i.actorType === 'PERSONAL' && i.actorId > 0).map((i) => i.actorId)),
  );
  const proIds = Array.from(
    new Set(
      items.filter((i) => i.actorType === 'PROFESSIONAL' && i.actorId > 0).map((i) => i.actorId),
    ),
  );
  const bizIds = Array.from(
    new Set(items.filter((i) => i.actorType === 'BUSINESS' && i.actorId > 0).map((i) => i.actorId)),
  );

  const [personalRows, proRows, bizRows] = await Promise.all([
    personalIds.length > 0
      ? db
          .select({
            id: personalProfiles.id,
            userId: personalProfiles.userId,
            avatarUrl: personalProfiles.avatarUrl,
            verified: personalProfiles.verified,
          })
          .from(personalProfiles)
          .where(inArray(personalProfiles.id, personalIds))
      : Promise.resolve([]),
    proIds.length > 0
      ? db
          .select({
            id: professionalProfiles.id,
            userId: professionalProfiles.userId,
          })
          .from(professionalProfiles)
          .where(inArray(professionalProfiles.id, proIds))
      : Promise.resolve([]),
    bizIds.length > 0
      ? db
          .select({
            id: businesses.id,
            ownerUserId: businesses.ownerUserId,
          })
          .from(businesses)
          .where(inArray(businesses.id, bizIds))
      : Promise.resolve([]),
  ]);

  const ownerUserIds = Array.from(
    new Set([
      ...proRows.map((r) => r.userId),
      ...bizRows.map((r) => r.ownerUserId),
    ]),
  );

  const ownerPersonalRows =
    ownerUserIds.length > 0
      ? await db
          .select({
            id: personalProfiles.id,
            userId: personalProfiles.userId,
            avatarUrl: personalProfiles.avatarUrl,
            verified: personalProfiles.verified,
          })
          .from(personalProfiles)
          .where(inArray(personalProfiles.userId, ownerUserIds))
      : [];

  const personalMap = new Map(personalRows.map((r) => [r.id, r]));
  const personalByUserMap = new Map(
    [...personalRows, ...ownerPersonalRows].map((r) => [r.userId, r]),
  );
  const proOwnerMap = new Map(proRows.map((r) => [r.id, r.userId]));
  const bizOwnerMap = new Map(bizRows.map((r) => [r.id, r.ownerUserId]));

  return items.map((item) => {
    if (item.actorType === 'PERSONAL') {
      const meta = personalMap.get(item.actorId);
      return {
        ...item,
        authorAvatarUrl: meta?.avatarUrl || null,
        authorVerified: Boolean(meta?.verified),
      };
    }
    if (item.actorType === 'PROFESSIONAL') {
      const ownerId = proOwnerMap.get(item.actorId);
      const meta = ownerId ? personalByUserMap.get(ownerId) : undefined;
      return {
        ...item,
        authorAvatarUrl: meta?.avatarUrl || null,
        authorVerified: Boolean(meta?.verified),
      };
    }
    if (item.actorType === 'BUSINESS') {
      const ownerId = bizOwnerMap.get(item.actorId);
      const meta = ownerId ? personalByUserMap.get(ownerId) : undefined;
      return {
        ...item,
        authorAvatarUrl: meta?.avatarUrl || null,
        authorVerified: Boolean(meta?.verified),
      };
    }
    return {
      ...item,
      authorAvatarUrl: null,
      authorVerified: false,
    };
  });
}

export async function attachSharedPosts<T extends { sharedPostId?: number | null }>(
  items: T[],
  viewer: ViewerContext,
): Promise<Array<T & { sharedPost?: SharedPostSnapshot | null }>> {
  const sharedIds = Array.from(
    new Set(
      items
        .map((i) => i.sharedPostId)
        .filter((id): id is number => typeof id === 'number' && id > 0),
    ),
  );

  if (sharedIds.length === 0) {
    return items;
  }

  const origRows = await db.select().from(posts).where(inArray(posts.id, sharedIds));
  const origById = new Map(origRows.map((r) => [r.id, r]));

  return items.map((item) => {
    const sid = item.sharedPostId;
    if (!sid || sid <= 0) return item;

    const orig = origById.get(sid);
    if (!orig || !canViewerAccessPost(orig, viewer)) {
      return {
        ...item,
        sharedPost: {
          id: sid,
          authorUserId: 0,
          actorType: 'PERSONAL' as ActorType,
          actorId: 0,
          actorDisplayName: '',
          postType: 'normal' as PostType,
          normalFormat: 'status' as NormalPostFormat,
          sourceLocale: 'en',
          title: '',
          body: '',
          mediaUrls: [],
          videoUrl: '',
          feeling: '',
          activityText: '',
          checkinLocation: '',
          sharedLinkUrl: '',
          sharedLinkTitle: '',
          unavailable: true,
          createdAt: new Date().toISOString(),
        },
      };
    }

    const sanitized = sanitizePostForViewer(orig, viewer);
    const snapshot: SharedPostSnapshot = {
      id: sanitized.id,
      authorUserId: sanitized.authorUserId,
      actorType: sanitized.actorType as ActorType,
      actorId: sanitized.actorId,
      actorDisplayName: sanitized.actorDisplayName,
      postType: sanitized.postType as PostType,
      normalFormat: sanitized.normalFormat as NormalPostFormat,
      sourceLocale: sanitized.sourceLocale,
      title: sanitized.title,
      body: sanitized.body,
      mediaUrls: sanitized.mediaUrls ?? [],
      videoUrl: sanitized.videoUrl ?? '',
      feeling: sanitized.feeling ?? '',
      activityText: sanitized.activityText ?? '',
      checkinLocation: sanitized.checkinLocation ?? '',
      sharedLinkUrl: sanitized.sharedLinkUrl ?? '',
      sharedLinkTitle: sanitized.sharedLinkTitle ?? '',
      problemCategory: sanitized.problemCategory,
      problemLocation: sanitized.problemLocation,
      ideaCategory: sanitized.ideaCategory,
      isAnonymous: sanitized.isAnonymous,
      unavailable: false,
      createdAt: orig.createdAt.toISOString(),
    };

    return {
      ...item,
      sharedPost: snapshot,
    };
  });
}
