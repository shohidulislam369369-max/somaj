import type { PostType } from './taxonomy.ts';

export interface PostVisibilityCandidate {
  id: number;
  authorUserId: number;
  actorType: string;
  actorId: number;
  actorDisplayName: string;
  authorAvatarUrl?: string | null;
  authorVerified?: boolean;
  worldId: number | null;
  postType: string;
  visibility: string;
  moderationStatus?: string;
  isSensitive?: boolean;
  isAnonymous?: boolean;
  problemIsDraft?: boolean;
  problemPreciseLocation?: string;
  problemSharePreciseLocation?: boolean;
}

export interface ViewerContext {
  userId: number | null;
  joinedWorldIds: Set<number>;
  isPlatformModerator: boolean;
  hasActiveSession: boolean;
}

/**
 * Strictly enforce destination-to-post_type mapping so posts never cross-contaminate.
 */
export function resolveDestinationPostType(destination: 'feed' | 'problems' | 'ideas'): PostType {
  if (destination === 'problems') return 'problem';
  if (destination === 'ideas') return 'idea';
  return 'normal';
}

/**
 * Enforce audience visibility and profile/world permissions server-side.
 */
export function canViewerAccessPost(post: PostVisibilityCandidate, viewer: ViewerContext): boolean {
  if (post.problemIsDraft) {
    return viewer.userId !== null && post.authorUserId === viewer.userId;
  }
  if (post.moderationStatus && post.moderationStatus !== 'PUBLISHED') {
    return viewer.isPlatformModerator || (viewer.userId !== null && post.authorUserId === viewer.userId);
  }
  if (post.visibility === 'PUBLIC') return true;
  if (viewer.userId === null) return false;
  if (post.authorUserId === viewer.userId || viewer.isPlatformModerator) return true;
  if (post.visibility === 'ONLY_ME' || post.visibility === 'PRIVATE') {
    return false;
  }
  if (post.visibility === 'CONNECTIONS') {
    return viewer.hasActiveSession;
  }
  if (post.visibility === 'WORLD_ONLY') {
    return post.worldId !== null && viewer.joinedWorldIds.has(post.worldId);
  }
  return false;
}

/**
 * Protect sensitive problem reports, anonymous reporter identities, and unshared precise locations before sending over HTTP.
 */
export function sanitizePostForViewer<T extends PostVisibilityCandidate>(
  post: T,
  viewer: ViewerContext,
): T & { isAuthorViewer: boolean; identityProtected: boolean } {
  const isAuthorViewer = viewer.userId !== null && post.authorUserId === viewer.userId;
  const shouldProtectIdentity = Boolean(post.isAnonymous && post.postType === 'problem' && !isAuthorViewer);
  const canViewPreciseLocation = Boolean(
    post.problemSharePreciseLocation || isAuthorViewer || viewer.isPlatformModerator,
  );
  const maskedPreciseLocation =
    post.postType === 'problem' && !canViewPreciseLocation
      ? ''
      : post.problemPreciseLocation;

  if (!shouldProtectIdentity) {
    return {
      ...post,
      ...(post.problemPreciseLocation !== undefined
        ? { problemPreciseLocation: maskedPreciseLocation }
        : {}),
      isAuthorViewer,
      identityProtected: Boolean(post.isAnonymous && post.postType === 'problem'),
    };
  }

  return {
    ...post,
    authorUserId: 0,
    actorId: 0,
    actorDisplayName: 'Protected Reporter',
    ...(post.authorAvatarUrl !== undefined ? { authorAvatarUrl: null } : {}),
    ...(post.authorVerified !== undefined ? { authorVerified: false } : {}),
    ...(post.problemPreciseLocation !== undefined
      ? { problemPreciseLocation: maskedPreciseLocation }
      : {}),
    isAuthorViewer: false,
    identityProtected: true,
  };
}

/**
 * Server-side filter for the 3 strict content destinations.
 */
export function filterPostsForDestination<T extends PostVisibilityCandidate>(
  allPosts: T[],
  destination: 'feed' | 'problems' | 'ideas',
  viewer: ViewerContext,
): Array<T & { isAuthorViewer: boolean; identityProtected: boolean }> {
  const requiredType = resolveDestinationPostType(destination);
  return allPosts
    .filter((p) => p.postType === requiredType)
    .filter((p) => canViewerAccessPost(p, viewer))
    .map((p) => sanitizePostForViewer(p, viewer));
}
