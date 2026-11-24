import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterPostsForDestination,
  type PostVisibilityCandidate,
  resolveDestinationPostType,
  sanitizePostForViewer,
  type ViewerContext,
} from './post-filters.ts';

const SAMPLE_POSTS: PostVisibilityCandidate[] = [
  {
    id: 1,
    authorUserId: 10,
    actorType: 'PERSONAL',
    actorId: 100,
    actorDisplayName: 'Tariq Hasan',
    worldId: null,
    postType: 'normal',
    visibility: 'PUBLIC',
    moderationStatus: 'PUBLISHED',
  },
  {
    id: 2,
    authorUserId: 11,
    actorType: 'PERSONAL',
    actorId: 101,
    actorDisplayName: 'Nadia Rahman',
    worldId: 5,
    postType: 'normal',
    visibility: 'WORLD_ONLY',
    moderationStatus: 'PUBLISHED',
  },
  {
    id: 3,
    authorUserId: 12,
    actorType: 'PERSONAL',
    actorId: 102,
    actorDisplayName: 'Farhan Ahmed',
    worldId: null,
    postType: 'problem',
    visibility: 'PUBLIC',
    moderationStatus: 'PUBLISHED',
    isSensitive: true,
    isAnonymous: true,
  },
  {
    id: 4,
    authorUserId: 13,
    actorType: 'PROFESSIONAL',
    actorId: 201,
    actorDisplayName: 'Dr. Sabina Karim',
    worldId: null,
    postType: 'idea',
    visibility: 'PUBLIC',
    moderationStatus: 'PUBLISHED',
  },
  {
    id: 5,
    authorUserId: 14,
    actorType: 'PERSONAL',
    actorId: 104,
    actorDisplayName: 'Rafi Islam',
    worldId: null,
    postType: 'problem',
    visibility: 'CONNECTIONS',
    moderationStatus: 'PUBLISHED',
    isSensitive: false,
    isAnonymous: false,
  },
];

const GUEST_VIEWER: ViewerContext = {
  userId: null,
  joinedWorldIds: new Set<number>(),
  isPlatformModerator: false,
  hasActiveSession: false,
};

const MEMBER_VIEWER: ViewerContext = {
  userId: 99,
  joinedWorldIds: new Set<number>([5]),
  isPlatformModerator: false,
  hasActiveSession: true,
};

test('resolveDestinationPostType strictly maps each destination to one post_type', () => {
  assert.equal(resolveDestinationPostType('feed'), 'normal');
  assert.equal(resolveDestinationPostType('problems'), 'problem');
  assert.equal(resolveDestinationPostType('ideas'), 'idea');
});

test('Feed destination returns ONLY normal posts and never problems or ideas', () => {
  const feed = filterPostsForDestination(SAMPLE_POSTS, 'feed', MEMBER_VIEWER);
  assert.equal(feed.length, 2);
  assert.ok(feed.every((p) => p.postType === 'normal'));
  assert.equal(feed.some((p) => p.postType === 'problem' || p.postType === 'idea'), false);
});

test('Problems destination returns ONLY problem posts and enforces visibility', () => {
  const guestProblems = filterPostsForDestination(SAMPLE_POSTS, 'problems', GUEST_VIEWER);
  assert.equal(guestProblems.length, 1);
  assert.equal(guestProblems[0].id, 3);
  assert.equal(guestProblems.every((p) => p.postType === 'problem'), true);

  const memberProblems = filterPostsForDestination(SAMPLE_POSTS, 'problems', MEMBER_VIEWER);
  assert.equal(memberProblems.length, 2);
  assert.equal(memberProblems.every((p) => p.postType === 'problem'), true);
});

test('Ideas destination returns ONLY idea posts and never normal or problem posts', () => {
  const ideas = filterPostsForDestination(SAMPLE_POSTS, 'ideas', GUEST_VIEWER);
  assert.equal(ideas.length, 1);
  assert.equal(ideas[0].id, 4);
  assert.equal(ideas[0].postType, 'idea');
});

test('WORLD_ONLY posts are hidden from non-members and visible to joined world members', () => {
  const guestFeed = filterPostsForDestination(SAMPLE_POSTS, 'feed', GUEST_VIEWER);
  assert.equal(guestFeed.some((p) => p.id === 2), false);

  const memberFeed = filterPostsForDestination(SAMPLE_POSTS, 'feed', MEMBER_VIEWER);
  assert.equal(memberFeed.some((p) => p.id === 2), true);
});

test('Anonymous problem reports mask author identity for non-authors while preserving author visibility for creator', () => {
  const anonymousProblem = SAMPLE_POSTS[2];

  const publicView = sanitizePostForViewer(anonymousProblem, MEMBER_VIEWER);
  assert.equal(publicView.authorUserId, 0);
  assert.equal(publicView.actorId, 0);
  assert.equal(publicView.actorDisplayName, 'Protected Reporter');
  assert.equal(publicView.identityProtected, true);
  assert.equal(publicView.isAuthorViewer, false);

  const authorViewer: ViewerContext = {
    userId: 12,
    joinedWorldIds: new Set<number>(),
    isPlatformModerator: false,
    hasActiveSession: true,
  };
  const selfView = sanitizePostForViewer(anonymousProblem, authorViewer);
  assert.equal(selfView.authorUserId, 12);
  assert.equal(selfView.actorDisplayName, 'Farhan Ahmed');
  assert.equal(selfView.identityProtected, true);
  assert.equal(selfView.isAuthorViewer, true);
});

test('ONLY_ME problems, drafts, and unshared precise locations are strictly protected', () => {
  const privateProblem: PostVisibilityCandidate = {
    id: 99,
    authorUserId: 12,
    actorType: 'PERSONAL',
    actorId: 102,
    actorDisplayName: 'Farhan Ahmed',
    authorAvatarUrl: 'https://example.com/avatar.jpg',
    authorVerified: true,
    worldId: null,
    postType: 'problem',
    visibility: 'ONLY_ME',
    moderationStatus: 'PUBLISHED',
    isAnonymous: true,
    problemIsDraft: false,
    problemPreciseLocation: 'House 14, Road 6',
    problemSharePreciseLocation: false,
  };

  assert.equal(filterPostsForDestination([privateProblem], 'problems', MEMBER_VIEWER).length, 0);
  const authorViewer: ViewerContext = {
    userId: 12,
    joinedWorldIds: new Set<number>(),
    isPlatformModerator: false,
    hasActiveSession: true,
  };
  assert.equal(filterPostsForDestination([privateProblem], 'problems', authorViewer).length, 1);

  const draftProblem: PostVisibilityCandidate = {
    ...privateProblem,
    id: 100,
    visibility: 'PUBLIC',
    problemIsDraft: true,
  };
  assert.equal(filterPostsForDestination([draftProblem], 'problems', MEMBER_VIEWER).length, 0);
  assert.equal(filterPostsForDestination([draftProblem], 'problems', authorViewer).length, 1);

  const publicUnsharedLocation: PostVisibilityCandidate = {
    ...privateProblem,
    id: 101,
    visibility: 'PUBLIC',
    problemIsDraft: false,
  };
  const publicSanitized = sanitizePostForViewer(publicUnsharedLocation, MEMBER_VIEWER);
  assert.equal(publicSanitized.problemPreciseLocation, '');
  assert.equal(publicSanitized.authorAvatarUrl, null);
  assert.equal(publicSanitized.authorVerified, false);

  const authorSanitized = sanitizePostForViewer(publicUnsharedLocation, authorViewer);
  assert.equal(authorSanitized.problemPreciseLocation, 'House 14, Road 6');
});

