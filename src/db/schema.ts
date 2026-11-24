import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// 1. Core SOMAJ Account (1 Account -> 1 Personal, 1 Professional, N Business Profiles)
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    phone: text('phone'),
    passwordHash: text('password_hash'),
    displayName: text('display_name').notNull().default('SOMAJ Member'),
    preferredLocale: text('preferred_locale').notNull().default('en'),
    platformRole: text('platform_role').notNull().default('MEMBER'), // MEMBER | MODERATOR | ADMIN
    status: text('status').notNull().default('ACTIVE'),
    twoFactorSecret: text('two_factor_secret'),
    twoFactorRecoveryHashes: jsonb('two_factor_recovery_hashes').$type<string[]>().notNull().default([]),
    walletPinHash: text('wallet_pin_hash'),
    failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('users_phone_idx').on(table.phone)],
);

// 2. Personal Profile (1:1 per user)
export const personalProfiles = pgTable('personal_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  handle: text('handle').notNull().unique(),
  displayName: text('display_name').notNull(),
  avatarUrl: text('avatar_url').notNull().default(''),
  coverUrl: text('cover_url').notNull().default(''),
  coverPositionY: integer('cover_position_y').notNull().default(50),
  bio: text('bio').notNull().default(''),
  location: text('location').notNull().default('Global'),
  hometown: text('hometown').notNull().default(''),
  placesLived: jsonb('places_lived').$type<string[]>().notNull().default([]),
  workplace: text('workplace').notNull().default(''),
  education: text('education').notNull().default(''),
  website: text('website').notNull().default(''),
  contactEmail: text('contact_email').notNull().default(''),
  contactPhone: text('contact_phone').notNull().default(''),
  languages: jsonb('languages').$type<string[]>().notNull().default(['English', 'বাংলা']),
  socialLinks: jsonb('social_links')
    .$type<Array<{ label: string; url: string }>>()
    .notNull()
    .default([]),
  interests: jsonb('interests').$type<string[]>().notNull().default([]),
  verified: boolean('verified').notNull().default(false),
  verifiedType: text('verified_type').notNull().default('NONE'), // NONE | PAID_MONTHLY | FREE_CELEBRITY | FREE_ORGANIZATION | ADMIN_GRANTED
  verifiedExpiresAt: timestamp('verified_expires_at'),
  privacyLevel: text('privacy_level').notNull().default('PUBLIC'), // PUBLIC | CONNECTIONS | PRIVATE
  fieldPrivacy: jsonb('field_privacy')
    .$type<Record<string, 'PUBLIC' | 'CONNECTIONS' | 'ONLY_ME'>>()
    .notNull()
    .default({
      bio: 'PUBLIC',
      location: 'PUBLIC',
      hometown: 'PUBLIC',
      placesLived: 'PUBLIC',
      workplace: 'PUBLIC',
      education: 'PUBLIC',
      website: 'PUBLIC',
      contactEmail: 'ONLY_ME',
      contactPhone: 'ONLY_ME',
      languages: 'PUBLIC',
      socialLinks: 'PUBLIC',
      interests: 'PUBLIC',
    }),
  permalinkChangedAt: timestamp('permalink_changed_at'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 3. Professional Profile (1:1 per user)
export const professionalProfiles = pgTable('professional_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  handle: text('handle').notNull().unique(),
  displayName: text('display_name').notNull(),
  avatarUrl: text('avatar_url').notNull().default(''),
  coverUrl: text('cover_url').notNull().default(''),
  coverPositionY: integer('cover_position_y').notNull().default(50),
  headline: text('headline').notNull().default('Builder & Problem Solver'),
  summary: text('summary').notNull().default(''),
  location: text('location').notNull().default('Global'),
  website: text('website').notNull().default(''),
  contactEmail: text('contact_email').notNull().default(''),
  availability: text('availability').notNull().default('AVAILABLE'), // AVAILABLE | COLLABORATING | UNAVAILABLE
  skills: jsonb('skills').$type<string[]>().notNull().default([]),
  experience: jsonb('experience')
    .$type<Array<{ role: string; org: string; period: string; summary: string }>>()
    .notNull()
    .default([]),
  education: jsonb('education')
    .$type<Array<{ school: string; degree: string; year: string }>>()
    .notNull()
    .default([]),
  certifications: jsonb('certifications')
    .$type<Array<{ title: string; issuer: string; year: string }>>()
    .notNull()
    .default([]),
  services: jsonb('services').$type<string[]>().notNull().default([]),
  professionalLinks: jsonb('professional_links')
    .$type<Array<{ label: string; url: string }>>()
    .notNull()
    .default([]),
  portfolioUrl: text('portfolio_url').notNull().default(''),
  verifiedTier: text('verified_tier').notNull().default('STANDARD'),
  privacyLevel: text('privacy_level').notNull().default('PUBLIC'),
  fieldPrivacy: jsonb('field_privacy')
    .$type<Record<string, 'PUBLIC' | 'CONNECTIONS' | 'ONLY_ME'>>()
    .notNull()
    .default({
      summary: 'PUBLIC',
      location: 'PUBLIC',
      website: 'PUBLIC',
      contactEmail: 'CONNECTIONS',
      experience: 'PUBLIC',
      education: 'PUBLIC',
      certifications: 'PUBLIC',
      services: 'PUBLIC',
      professionalLinks: 'PUBLIC',
      portfolioUrl: 'PUBLIC',
    }),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 4. Multiple Independent Business Profiles
export const businesses = pgTable('businesses', {
  id: serial('id').primaryKey(),
  ownerUserId: integer('owner_user_id')
    .references(() => users.id)
    .notNull(),
  slug: text('slug').notNull().unique(),
  legalName: text('legal_name').notNull(),
  displayName: text('display_name').notNull(),
  avatarUrl: text('avatar_url').notNull().default(''),
  coverUrl: text('cover_url').notNull().default(''),
  coverPositionY: integer('cover_position_y').notNull().default(50),
  businessType: text('business_type').notNull().default('Social Enterprise'),
  description: text('description').notNull().default(''),
  website: text('website').notNull().default(''),
  contactEmail: text('contact_email').notNull().default(''),
  contactPhone: text('contact_phone').notNull().default(''),
  address: text('address').notNull().default(''),
  location: text('location').notNull().default('Global'),
  businessHours: text('business_hours').notNull().default('Sun–Thu · 09:00–18:00'),
  privacyLevel: text('privacy_level').notNull().default('PUBLIC'),
  fieldPrivacy: jsonb('field_privacy')
    .$type<Record<string, 'PUBLIC' | 'CONNECTIONS' | 'ONLY_ME'>>()
    .notNull()
    .default({
      website: 'PUBLIC',
      contactEmail: 'PUBLIC',
      contactPhone: 'ONLY_ME',
      address: 'PUBLIC',
      location: 'PUBLIC',
      businessHours: 'PUBLIC',
    }),
  verificationStatus: text('verification_status').notNull().default('VERIFIED'),
  status: text('status').notNull().default('ACTIVE'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 5. Granular Business Roles (System Templates + Custom Roles)
export const businessRoles = pgTable('business_roles', {
  id: serial('id').primaryKey(),
  businessId: integer('business_id').references(() => businesses.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  isSystem: boolean('is_system').notNull().default(false),
  permissions: jsonb('permissions').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 6. Business Memberships (Separates Ownership from Administration)
export const businessMembers = pgTable(
  'business_members',
  {
    id: serial('id').primaryKey(),
    businessId: integer('business_id')
      .references(() => businesses.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    roleId: integer('role_id')
      .references(() => businessRoles.id)
      .notNull(),
    status: text('status').notNull().default('ACTIVE'), // ACTIVE | INVITED | SUSPENDED
    invitedByUserId: integer('invited_by_user_id').references(() => users.id),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('business_members_business_user_idx').on(table.businessId, table.userId)],
);

// 7. Ownership Transfer Ledger (Owner-only privileged flow)
export const businessOwnershipTransfers = pgTable('business_ownership_transfers', {
  id: serial('id').primaryKey(),
  businessId: integer('business_id')
    .references(() => businesses.id, { onDelete: 'cascade' })
    .notNull(),
  fromUserId: integer('from_user_id')
    .references(() => users.id)
    .notNull(),
  toUserId: integer('to_user_id')
    .references(() => users.id)
    .notNull(),
  status: text('status').notNull().default('COMPLETED'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 8. Communities / Worlds
export const worlds = pgTable('worlds', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  permalinkChangedAt: timestamp('permalink_changed_at'),
  name: text('name').notNull(),
  nameBn: text('name_bn').notNull(),
  description: text('description').notNull(),
  category: text('category').notNull(),
  visibility: text('visibility').notNull().default('PUBLIC'),
  primaryLocale: text('primary_locale').notNull().default('en'),
  coverImage: text('cover_image').notNull(),
  memberCount: integer('member_count').notNull().default(1),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const worldMembers = pgTable(
  'world_members',
  {
    id: serial('id').primaryKey(),
    worldId: integer('world_id')
      .references(() => worlds.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('MEMBER'),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('world_members_world_user_idx').on(table.worldId, table.userId)],
);

// 8b. Pages (Public Social Pages for Brands, Initiatives, Media, Nonprofits, Projects)
export const pages = pgTable('pages', {
  id: serial('id').primaryKey(),
  ownerUserId: integer('owner_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  slug: text('slug').notNull().unique(),
  permalinkChangedAt: timestamp('permalink_changed_at'),
  name: text('name').notNull(),
  category: text('category').notNull().default('Community Initiative'),
  description: text('description').notNull().default(''),
  avatarUrl: text('avatar_url').notNull().default(''),
  coverUrl: text('cover_url').notNull().default(''),
  website: text('website').notNull().default(''),
  location: text('location').notNull().default('Global'),
  contactEmail: text('contact_email').notNull().default(''),
  verified: boolean('verified').notNull().default(false),
  followerCount: integer('follower_count').notNull().default(1),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const pageFollows = pgTable(
  'page_follows',
  {
    id: serial('id').primaryKey(),
    pageId: integer('page_id')
      .references(() => pages.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('page_follows_page_user_idx').on(table.pageId, table.userId)],
);

// 9. Unified Post Identity System with Strict Destination Separation (normal | problem | idea)
export const posts = pgTable('posts', {
  id: serial('id').primaryKey(),
  authorUserId: integer('author_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  actorType: text('actor_type').notNull(), // PERSONAL | PROFESSIONAL | BUSINESS
  actorId: integer('actor_id').notNull(),
  actorDisplayName: text('actor_display_name').notNull(),
  worldId: integer('world_id').references(() => worlds.id, { onDelete: 'set null' }),
  pageId: integer('page_id').references(() => pages.id, { onDelete: 'set null' }),
  sharedPostId: integer('shared_post_id'),
  postType: text('post_type').notNull().default('normal'), // normal | problem | idea
  normalFormat: text('normal_format').notNull().default('status'), // status | photo | video | poll | question | activity | checkin | link
  kind: text('kind').notNull().default('NORMAL'),
  sourceLocale: text('source_locale').notNull().default('en'),
  title: text('title').notNull().default(''),
  body: text('body').notNull().default(''),
  mediaUrls: jsonb('media_urls').$type<string[]>().notNull().default([]),
  videoUrl: text('video_url').notNull().default(''),
  feeling: text('feeling').notNull().default(''),
  activityText: text('activity_text').notNull().default(''),
  checkinLocation: text('checkin_location').notNull().default(''),
  sharedLinkUrl: text('shared_link_url').notNull().default(''),
  sharedLinkTitle: text('shared_link_title').notNull().default(''),
  pollOptions: jsonb('poll_options')
    .$type<Array<{ id: string; label: string; votes: number }>>()
    .notNull()
    .default([]),
  // Problem-specific columns (only populated when postType = 'problem')
  problemCategory: text('problem_category').notNull().default(''),
  problemSubcategory: text('problem_subcategory').notNull().default(''),
  problemLocation: text('problem_location').notNull().default(''),
  problemCountry: text('problem_country').notNull().default(''),
  problemDivision: text('problem_division').notNull().default(''),
  problemDistrict: text('problem_district').notNull().default(''),
  problemArea: text('problem_area').notNull().default(''),
  problemPreciseLocation: text('problem_precise_location').notNull().default(''),
  problemSharePreciseLocation: boolean('problem_share_precise_location').notNull().default(false),
  problemUrgency: text('problem_urgency').notNull().default('MEDIUM'), // LOW | MEDIUM | HIGH | CRITICAL
  problemSuggestedSolution: text('problem_suggested_solution').notNull().default(''),
  problemTags: jsonb('problem_tags').$type<string[]>().notNull().default([]),
  problemAttachments: jsonb('problem_attachments')
    .$type<
      Array<{
        url: string;
        type: 'image' | 'video' | 'document';
        name: string;
        mimeType: string;
        sizeBytes: number;
      }>
    >()
    .notNull()
    .default([]),
  problemIsDraft: boolean('problem_is_draft').notNull().default(false),
  problemStatus: text('problem_status').notNull().default('PENDING_REVIEW'), // PENDING_REVIEW | UNDER_VERIFICATION | VERIFIED | IN_PROGRESS | RESOLVED | REJECTED
  problemConfirmCount: integer('problem_confirm_count').notNull().default(0),
  problemDisputeCount: integer('problem_dispute_count').notNull().default(0),
  verificationStatus: text('verification_status').notNull().default('UNVERIFIED'), // UNVERIFIED | COMMUNITY_VERIFIED | OFFICIAL_VERIFIED
  resolutionStatus: text('resolution_status').notNull().default('REPORTED'), // REPORTED | UNDER_REVIEW | VERIFIED | IN_PROGRESS | RESOLVED | REJECTED
  isSensitive: boolean('is_sensitive').notNull().default(false),
  isAnonymous: boolean('is_anonymous').notNull().default(false),
  // Idea-specific columns (only populated when postType = 'idea')
  ideaCategory: text('idea_category').notNull().default(''),
  linkedProblemPostId: integer('linked_problem_post_id'),
  linkedIdeaEngineId: integer('linked_idea_engine_id'),
  visibility: text('visibility').notNull().default('PUBLIC'), // PUBLIC | CONNECTIONS | WORLD_ONLY | ONLY_ME
  reactionCounts: jsonb('reaction_counts')
    .$type<{
      like: number;
      love: number;
      care?: number;
      haha?: number;
      wow?: number;
      sad?: number;
      angry?: number;
      insightful?: number;
      celebrate?: number;
    }>()
    .notNull()
    .default({ like: 0, love: 0, care: 0, haha: 0, wow: 0, sad: 0, angry: 0, insightful: 0, celebrate: 0 }),
  endorsementCount: integer('endorsement_count').notNull().default(0),
  commentCount: integer('comment_count').notNull().default(0),
  shareCount: integer('share_count').notNull().default(0),
  giftCount: integer('gift_count').notNull().default(0),
  giftTotalBdt: doublePrecision('gift_total_bdt').notNull().default(0),
  isPinned: boolean('is_pinned').notNull().default(false),
  moderationStatus: text('moderation_status').notNull().default('PUBLISHED'), // PUBLISHED | QUARANTINED | REMOVED
  createdAt: timestamp('created_at').defaultNow().notNull(),
},
(table) => [
  index('posts_type_cat_idx').on(table.postType, table.problemCategory),
  index('posts_type_status_idx').on(table.postType, table.problemStatus),
  index('posts_author_draft_idx').on(table.authorUserId, table.problemIsDraft),
]);

// 9b. Problem Verification Records (audit trail of verification decisions)
export const problemVerifications = pgTable('problem_verifications', {
  id: serial('id').primaryKey(),
  postId: integer('post_id')
    .references(() => posts.id, { onDelete: 'cascade' })
    .notNull(),
  reviewerUserId: integer('reviewer_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  reviewerDisplayName: text('reviewer_display_name').notNull().default('SOMAJ Moderator'),
  previousStatus: text('previous_status').notNull().default('PENDING_REVIEW'),
  newStatus: text('new_status').notNull().default('UNDER_VERIFICATION'),
  verificationStatus: text('verification_status').notNull().default('UNVERIFIED'),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 9c. Structured Problem Updates (distinct Reported Info vs Verified Info vs Resolution Updates)
export const problemUpdates = pgTable('problem_updates', {
  id: serial('id').primaryKey(),
  postId: integer('post_id')
    .references(() => posts.id, { onDelete: 'cascade' })
    .notNull(),
  authorUserId: integer('author_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  actorDisplayName: text('actor_display_name').notNull().default('SOMAJ Member'),
  updateKind: text('update_kind').notNull().default('REPORTED_INFO'), // REPORTED_INFO | VERIFIED_INFO | RESOLUTION_UPDATE
  body: text('body').notNull(),
  isAnonymous: boolean('is_anonymous').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 9d. Community Problem Verification Votes (confirmations, needs-info, disputes, and post-resolution challenges)
export const problemVerificationVotes = pgTable(
  'problem_verification_votes',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    voterDisplayName: text('voter_display_name').notNull().default('SOMAJ Member'),
    verdict: text('verdict').notNull().default('CONFIRMED'), // CONFIRMED | NEEDS_INFO | DISPUTED | STILL_UNRESOLVED
    note: text('note').notNull().default(''),
    evidenceUrl: text('evidence_url').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('problem_verification_votes_post_user_idx').on(table.postId, table.userId)],
);

export const postPollVotes = pgTable(
  'post_poll_votes',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    optionId: text('option_id').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('post_poll_votes_post_user_idx').on(table.postId, table.userId)],
);

export const postReactions = pgTable(
  'post_reactions',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    reactionType: text('reaction_type').notNull().default('like'), // like | love | insightful | celebrate
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('post_reactions_post_user_idx').on(table.postId, table.userId)],
);

export const postComments = pgTable('post_comments', {
  id: serial('id').primaryKey(),
  postId: integer('post_id')
    .references(() => posts.id, { onDelete: 'cascade' })
    .notNull(),
  parentCommentId: integer('parent_comment_id'),
  replyToCommentId: integer('reply_to_comment_id'),
  replyToAuthorName: text('reply_to_author_name').notNull().default(''),
  authorUserId: integer('author_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  actorType: text('actor_type').notNull(),
  actorId: integer('actor_id').notNull(),
  actorDisplayName: text('actor_display_name').notNull(),
  sourceLocale: text('source_locale').notNull().default('en'),
  body: text('body').notNull(),
  mediaUrl: text('media_url').notNull().default(''),
  reactionCounts: jsonb('reaction_counts')
    .$type<{
      like: number;
      love: number;
      care?: number;
      haha?: number;
      wow?: number;
      sad?: number;
      angry?: number;
    }>()
    .notNull()
    .default({ like: 0, love: 0, care: 0, haha: 0, wow: 0, sad: 0, angry: 0 }),
  editedAt: timestamp('edited_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const postCommentReactions = pgTable(
  'post_comment_reactions',
  {
    id: serial('id').primaryKey(),
    commentId: integer('comment_id')
      .references(() => postComments.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    reactionType: text('reaction_type').notNull().default('like'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('post_comment_reactions_comment_user_idx').on(table.commentId, table.userId),
  ],
);

// 10. Idea-to-Impact Engine
export const ideas = pgTable('ideas', {
  id: serial('id').primaryKey(),
  creatorUserId: integer('creator_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  actorType: text('actor_type').notNull(),
  actorId: integer('actor_id').notNull(),
  actorDisplayName: text('actor_display_name').notNull(),
  worldId: integer('world_id').references(() => worlds.id, { onDelete: 'set null' }),
  category: text('category').notNull().default('innovation_technology'),
  linkedProblemPostId: integer('linked_problem_post_id'),
  title: text('title').notNull(),
  problemStatement: text('problem_statement').notNull(),
  proposedSolution: text('proposed_solution').notNull(),
  targetImpact: text('target_impact').notNull(),
  stage: text('stage').notNull().default('SEED'), // SEED | VALIDATION | BLUEPRINT | MOBILIZATION | EXECUTION | IMPACT
  validationVotes: integer('validation_votes').notNull().default(1),
  sourceLocale: text('source_locale').notNull().default('en'),
  convertedProjectId: integer('converted_project_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const ideaCollaborationRequests = pgTable('idea_collaboration_requests', {
  id: serial('id').primaryKey(),
  ideaId: integer('idea_id')
    .references(() => ideas.id, { onDelete: 'cascade' })
    .notNull(),
  ideaPostId: integer('idea_post_id').references(() => posts.id, { onDelete: 'set null' }),
  requesterUserId: integer('requester_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  actorType: text('actor_type').notNull(),
  actorId: integer('actor_id').notNull(),
  actorDisplayName: text('actor_display_name').notNull(),
  roleOffered: text('role_offered').notNull(),
  message: text('message').notNull(),
  status: text('status').notNull().default('PENDING'), // PENDING | ACCEPTED | DECLINED
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 11. Collaborative Projects & Milestones
export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  ideaId: integer('idea_id').references(() => ideas.id, { onDelete: 'set null' }),
  leadUserId: integer('lead_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  actorType: text('actor_type').notNull(),
  actorId: integer('actor_id').notNull(),
  actorDisplayName: text('actor_display_name').notNull(),
  worldId: integer('world_id').references(() => worlds.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  scope: text('scope').notNull(),
  status: text('status').notNull().default('ACTIVE'), // PLANNING | ACTIVE | COMPLETED
  neededSkills: jsonb('needed_skills').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const projectMilestones = pgTable('project_milestones', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id')
    .references(() => projects.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  deliverableSpec: text('deliverable_spec').notNull(),
  status: text('status').notNull().default('OPEN'), // OPEN | IN_REVIEW | APPROVED
  assigneeUserId: integer('assignee_user_id').references(() => users.id),
  assigneeName: text('assignee_name').notNull().default('Open Role'),
  dueDate: text('due_date').notNull(),
  approvedByUserId: integer('approved_by_user_id').references(() => users.id),
  approvedAt: timestamp('approved_at'),
});

// 12. Proof of Contribution Ledger
export const contributionLedger = pgTable('contribution_ledger', {
  id: serial('id').primaryKey(),
  recipientUserId: integer('recipient_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  recipientName: text('recipient_name').notNull(),
  sourceType: text('source_type').notNull(), // PROJECT_MILESTONE | VOLUNTEERING | MENTORSHIP | MARKETPLACE
  sourceId: integer('source_id').notNull(),
  issuerName: text('issuer_name').notNull(),
  hoursOrUnits: integer('hours_or_units').notNull().default(1),
  summary: text('summary').notNull(),
  verificationCode: text('verification_code').notNull().unique(),
  issuedAt: timestamp('issued_at').defaultNow().notNull(),
});

// 13. Skills & Learning
export const courses = pgTable('courses', {
  id: serial('id').primaryKey(),
  instructorUserId: integer('instructor_user_id').references(() => users.id),
  actorType: text('actor_type').notNull(),
  actorId: integer('actor_id').notNull(),
  actorName: text('actor_name').notNull(),
  title: text('title').notNull(),
  skillTag: text('skill_tag').notNull(),
  level: text('level').notNull().default('Intermediate'),
  durationHours: integer('duration_hours').notNull().default(4),
  enrolledCount: integer('enrolled_count').notNull().default(0),
  locale: text('locale').notNull().default('en'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 14. Marketplace (Listings, Saved & Orders + Ad Boosts)
export const marketplaceListings = pgTable('marketplace_listings', {
  id: serial('id').primaryKey(),
  sellerUserId: integer('seller_user_id').references(() => users.id),
  actorType: text('actor_type').notNull(), // PERSONAL | PROFESSIONAL | BUSINESS
  actorId: integer('actor_id').notNull(),
  sellerName: text('seller_name').notNull(),
  listingType: text('listing_type').notNull().default('GOODS'), // SERVICE | DIGITAL | BOUNTY | GOODS
  category: text('category').notNull().default('GENERAL'), // ELECTRONICS | VEHICLES | PROPERTY | FASHION | HOME | SERVICES | DIGITAL | AGRICULTURE | GENERAL
  condition: text('condition').notNull().default('NEW'), // NEW | LIKE_NEW | GOOD | FAIR | SERVICE
  title: text('title').notNull(),
  description: text('description').notNull(),
  priceUsd: integer('price_usd').notNull().default(0),
  priceBdt: integer('price_bdt').notNull().default(0),
  discountPercent: integer('discount_percent').notNull().default(0),
  stockQuantity: integer('stock_quantity').notNull().default(10),
  colors: jsonb('colors').$type<string[]>().notNull().default([]),
  sizes: jsonb('sizes').$type<string[]>().notNull().default([]),
  deliveryChargeInsideDhaka: integer('delivery_charge_inside_dhaka').notNull().default(60),
  deliveryChargeOutsideDhaka: integer('delivery_charge_outside_dhaka').notNull().default(120),
  location: text('location').notNull().default('Dhaka, Bangladesh'),
  imageUrl: text('image_url').notNull().default(''),
  mediaUrls: jsonb('media_urls').$type<string[]>().notNull().default([]),
  colorImages: jsonb('color_images').$type<Record<string, string>>().notNull().default({}),
  impactTag: text('impact_tag').notNull().default('Verified Ecosystem Offering'),
  isPromoted: boolean('is_promoted').notNull().default(false),
  promotedUntil: timestamp('promoted_until'),
  adCampaignId: integer('ad_campaign_id'),
  viewCount: integer('view_count').notNull().default(0),
  status: text('status').notNull().default('ACTIVE'), // ACTIVE | SOLD | PAUSED
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const marketplaceOrders = pgTable('marketplace_orders', {
  id: serial('id').primaryKey(),
  listingId: integer('listing_id')
    .references(() => marketplaceListings.id, { onDelete: 'cascade' })
    .notNull(),
  buyerUserId: integer('buyer_user_id')
    .references(() => users.id)
    .notNull(),
  buyerActorType: text('buyer_actor_type').notNull(),
  buyerActorId: integer('buyer_actor_id').notNull(),
  buyerName: text('buyer_name').notNull(),
  quantity: integer('quantity').notNull().default(1),
  selectedColor: text('selected_color').notNull().default(''),
  selectedSize: text('selected_size').notNull().default(''),
  unitPriceBdt: integer('unit_price_bdt').notNull().default(0),
  discountPercent: integer('discount_percent').notNull().default(0),
  couponCode: text('coupon_code').notNull().default(''),
  couponDiscountBdt: integer('coupon_discount_bdt').notNull().default(0),
  amountUsd: integer('amount_usd').notNull().default(0),
  amountBdt: integer('amount_bdt').notNull().default(0),
  paymentMethod: text('payment_method').notNull().default('WALLET'), // WALLET | COD | ESCROW
  deliveryZone: text('delivery_zone').notNull().default('INSIDE_DHAKA'), // INSIDE_DHAKA | OUTSIDE_DHAKA
  deliveryChargeBdt: integer('delivery_charge_bdt').notNull().default(0),
  deliveryChargePaid: boolean('delivery_charge_paid').notNull().default(false),
  deliveryChargePaymentMethod: text('delivery_charge_payment_method').notNull().default(''),
  codDueBdt: integer('cod_due_bdt').notNull().default(0),
  deliveryAddress: text('delivery_address').notNull().default(''),
  contactPhone: text('contact_phone').notNull().default(''),
  note: text('note').notNull().default(''),
  courierName: text('courier_name').notNull().default(''),
  trackingCode: text('tracking_code').notNull().default(''),
  disputeReason: text('dispute_reason').notNull().default(''),
  disputeStatus: text('dispute_status').notNull().default(''),
  cancelledReason: text('cancelled_reason').notNull().default(''),
  status: text('status').notNull().default('ESCROW_HELD'), // ESCROW_HELD | CONFIRMED | DELIVERED | COMPLETED | CANCELLED | DISPUTED
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const marketplaceSavedItems = pgTable(
  'marketplace_saved_items',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    listingId: integer('listing_id')
      .references(() => marketplaceListings.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('marketplace_saved_unique_idx').on(table.userId, table.listingId),
  ],
);

export const marketplaceReviews = pgTable(
  'marketplace_reviews',
  {
    id: serial('id').primaryKey(),
    listingId: integer('listing_id')
      .references(() => marketplaceListings.id, { onDelete: 'cascade' })
      .notNull(),
    orderId: integer('order_id').references(() => marketplaceOrders.id, { onDelete: 'set null' }),
    reviewerUserId: integer('reviewer_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    reviewerName: text('reviewer_name').notNull(),
    rating: integer('rating').notNull(),
    comment: text('comment').notNull().default(''),
    imageUrls: jsonb('image_urls').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('marketplace_review_user_listing_idx').on(table.listingId, table.reviewerUserId),
  ],
);

export const marketplaceCoupons = pgTable('marketplace_coupons', {
  id: serial('id').primaryKey(),
  sellerUserId: integer('seller_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  code: text('code').notNull().unique(),
  discountType: text('discount_type').notNull().default('PERCENT'), // PERCENT | FLAT_BDT
  discountValue: integer('discount_value').notNull(),
  minOrderBdt: integer('min_order_bdt').notNull().default(0),
  maxUses: integer('max_uses').notNull().default(100),
  usedCount: integer('used_count').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  expiresAt: timestamp('expires_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 15. Impact & Volunteering
export const volunteerOpportunities = pgTable('volunteer_opportunities', {
  id: serial('id').primaryKey(),
  hostBusinessId: integer('host_business_id').references(() => businesses.id, {
    onDelete: 'set null',
  }),
  hostName: text('host_name').notNull(),
  title: text('title').notNull(),
  location: text('location').notNull(),
  isRemote: boolean('is_remote').notNull().default(false),
  hoursCredit: integer('hours_credit').notNull().default(4),
  requiredSkill: text('required_skill').notNull(),
  spotsTotal: integer('spots_total').notNull().default(20),
  spotsFilled: integer('spots_filled').notNull().default(0),
  startsAt: text('starts_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const volunteerSignups = pgTable(
  'volunteer_signups',
  {
    id: serial('id').primaryKey(),
    opportunityId: integer('opportunity_id')
      .references(() => volunteerOpportunities.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    userName: text('user_name').notNull(),
    status: text('status').notNull().default('REGISTERED'), // REGISTERED | VERIFIED
    verifiedHours: integer('verified_hours').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('volunteer_signups_opp_user_idx').on(table.opportunityId, table.userId)],
);

// 16. Real-Time Messenger (Facebook Messenger MVP)
export const userPresence = pgTable('user_presence', {
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .primaryKey(),
  isOnline: boolean('is_online').notNull().default(false),
  lastActiveAt: timestamp('last_active_at').defaultNow().notNull(),
  messagingPrivacy: text('messaging_privacy').notNull().default('EVERYONE'), // EVERYONE | CONNECTIONS | NOBODY
  muteAllPush: boolean('mute_all_push').notNull().default(false),
  showReadReceipts: boolean('show_read_receipts').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const conversations = pgTable('conversations', {
  id: serial('id').primaryKey(),
  kind: text('kind').notNull().default('DIRECT'), // DIRECT | GROUP | PROJECT | BUSINESS_SUPPORT
  title: text('title').notNull().default(''),
  avatarUrl: text('avatar_url').notNull().default(''),
  isGroup: boolean('is_group').notNull().default(false),
  createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  businessId: integer('business_id').references(() => businesses.id, { onDelete: 'set null' }),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
  lastMessageAt: timestamp('last_message_at').defaultNow().notNull(),
  lastMessagePreview: text('last_message_preview').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const conversationMembers = pgTable(
  'conversation_members',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('MEMBER'), // ADMIN | MEMBER
    isPinned: boolean('is_pinned').notNull().default(false),
    isMuted: boolean('is_muted').notNull().default(false),
    isArchived: boolean('is_archived').notNull().default(false),
    deletedAt: timestamp('deleted_at'),
    clearedBeforeMessageId: integer('cleared_before_message_id'),
    lastReadMessageId: integer('last_read_message_id'),
    lastDeliveredMessageId: integer('last_delivered_message_id'),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
    leftAt: timestamp('left_at'),
  },
  (table) => [
    uniqueIndex('conversation_members_conv_user_idx').on(table.conversationId, table.userId),
  ],
);

export const messages = pgTable('messages', {
  id: serial('id').primaryKey(),
  conversationId: integer('conversation_id')
    .references(() => conversations.id, { onDelete: 'cascade' })
    .notNull(),
  senderUserId: integer('sender_user_id').references(() => users.id),
  senderActorType: text('sender_actor_type').notNull().default('PERSONAL'),
  senderName: text('sender_name').notNull(),
  sourceLocale: text('source_locale').notNull().default('en'),
  messageType: text('message_type').notNull().default('TEXT'), // TEXT | IMAGE | VIDEO | FILE | VOICE | SYSTEM
  body: text('body').notNull().default(''),
  replyToMessageId: integer('reply_to_message_id'),
  forwardedFromMessageId: integer('forwarded_from_message_id'),
  forwardedFromSenderName: text('forwarded_from_sender_name').notNull().default(''),
  editedAt: timestamp('edited_at'),
  deletedAt: timestamp('deleted_at'),
  deletedForUserIds: jsonb('deleted_for_user_ids').$type<number[]>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const messageAttachments = pgTable('message_attachments', {
  id: serial('id').primaryKey(),
  messageId: integer('message_id')
    .references(() => messages.id, { onDelete: 'cascade' })
    .notNull(),
  attachmentType: text('attachment_type').notNull(), // IMAGE | VIDEO | FILE | VOICE
  storageKey: text('storage_key').notNull(),
  url: text('url').notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull().default(0),
  durationMs: integer('duration_ms').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const messageReactions = pgTable(
  'message_reactions',
  {
    id: serial('id').primaryKey(),
    messageId: integer('message_id')
      .references(() => messages.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    emoji: text('emoji').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('message_reactions_msg_user_idx').on(table.messageId, table.userId)],
);

export const messageReceipts = pgTable(
  'message_receipts',
  {
    id: serial('id').primaryKey(),
    messageId: integer('message_id')
      .references(() => messages.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('DELIVERED'), // DELIVERED | SEEN
    deliveredAt: timestamp('delivered_at').defaultNow().notNull(),
    seenAt: timestamp('seen_at'),
  },
  (table) => [uniqueIndex('message_receipts_msg_user_idx').on(table.messageId, table.userId)],
);

export const messageRequests = pgTable('message_requests', {
  id: serial('id').primaryKey(),
  conversationId: integer('conversation_id')
    .references(() => conversations.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  senderUserId: integer('sender_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  recipientUserId: integer('recipient_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  status: text('status').notNull().default('PENDING'), // PENDING | ACCEPTED | DECLINED | BLOCKED
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 17. Notifications
export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  recipientUserId: integer('recipient_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  actorType: text('actor_type').notNull().default('PERSONAL'),
  actorId: integer('actor_id').notNull().default(0),
  eventType: text('event_type').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 18. Trust, Safety, Moderation & Audit Logs
export const moderationReports = pgTable('moderation_reports', {
  id: serial('id').primaryKey(),
  reporterUserId: integer('reporter_user_id').references(() => users.id),
  targetType: text('target_type').notNull(), // POST | IDEA | LISTING | COMMENT
  targetId: integer('target_id').notNull(),
  category: text('category').notNull().default('other'),
  subcategory: text('subcategory').notNull().default(''),
  reason: text('reason').notNull(),
  details: text('details').notNull().default(''),
  status: text('status').notNull().default('OPEN'), // OPEN | RESOLVED | DISMISSED
  moderatorNotes: text('moderator_notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id),
  actorType: text('actor_type').notNull(),
  actorId: integer('actor_id').notNull(),
  action: text('action').notNull(),
  resourceType: text('resource_type').notNull(),
  resourceId: text('resource_id').notNull(),
  details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 19. Global Language Bridge Translation Cache
export const translationsCache = pgTable(
  'translations_cache',
  {
    id: serial('id').primaryKey(),
    cacheKey: text('cache_key').notNull().unique(),
    sourceLocale: text('source_locale').notNull(),
    targetLocale: text('target_locale').notNull(),
    sourceText: text('source_text').notNull(),
    translatedText: text('translated_text').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
);

// 20. Profile Social Graph, Safety Controls, Saved Posts & Business Reviews
export const profileFollows = pgTable(
  'profile_follows',
  {
    id: serial('id').primaryKey(),
    followerUserId: integer('follower_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    targetActorType: text('target_actor_type').notNull(), // PERSONAL | PROFESSIONAL | BUSINESS
    targetActorId: integer('target_actor_id').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('profile_follows_unique_idx').on(
      table.followerUserId,
      table.targetActorType,
      table.targetActorId,
    ),
  ],
);

export const userConnections = pgTable(
  'user_connections',
  {
    id: serial('id').primaryKey(),
    requesterUserId: integer('requester_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    addresseeUserId: integer('addressee_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('PENDING'), // PENDING | ACCEPTED
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('user_connections_pair_idx').on(table.requesterUserId, table.addresseeUserId),
  ],
);

export const userSafetyControls = pgTable(
  'user_safety_controls',
  {
    id: serial('id').primaryKey(),
    ownerUserId: integer('owner_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    targetUserId: integer('target_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    relationType: text('relation_type').notNull(), // BLOCKED | MUTED | RESTRICTED
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('user_safety_controls_unique_idx').on(
      table.ownerUserId,
      table.targetUserId,
      table.relationType,
    ),
  ],
);

export const postSaves = pgTable(
  'post_saves',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('post_saves_user_post_idx').on(table.userId, table.postId)],
);

export const postHides = pgTable(
  'post_hides',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    postId: integer('post_id')
      .references(() => posts.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('post_hides_user_post_idx').on(table.userId, table.postId)],
);

export const postShares = pgTable('post_shares', {
  id: serial('id').primaryKey(),
  postId: integer('post_id')
    .references(() => posts.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  actorType: text('actor_type').notNull().default('PERSONAL'),
  actorId: integer('actor_id').notNull().default(0),
  actorDisplayName: text('actor_display_name').notNull(),
  shareMode: text('share_mode').notNull().default('TIMELINE'), // TIMELINE | MESSENGER | COPY_LINK
  createdPostId: integer('created_post_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const businessReviews = pgTable('business_reviews', {
  id: serial('id').primaryKey(),
  businessId: integer('business_id')
    .references(() => businesses.id, { onDelete: 'cascade' })
    .notNull(),
  authorUserId: integer('author_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  authorName: text('author_name').notNull(),
  rating: integer('rating').notNull().default(5),
  comment: text('comment').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 21. Facebook-Style User Settings & Preferences
export const userSettings = pgTable('user_settings', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  defaultPostVisibility: text('default_post_visibility').notNull().default('PUBLIC'), // PUBLIC | CONNECTIONS | WORLD_ONLY
  whoCanMessage: text('who_can_message').notNull().default('EVERYONE'), // EVERYONE | CONNECTIONS
  whoCanConnect: text('who_can_connect').notNull().default('EVERYONE'), // EVERYONE | FRIENDS_OF_FRIENDS
  searchableByUsername: boolean('searchable_by_username').notNull().default(true),
  showOnlineStatus: boolean('show_online_status').notNull().default(true),
  notifyReactionsAndGifts: boolean('notify_reactions_and_gifts').notNull().default(true),
  notifyCommentsAndReplies: boolean('notify_comments_and_replies').notNull().default(true),
  notifyShares: boolean('notify_shares').notNull().default(true),
  notifyMessages: boolean('notify_messages').notNull().default(true),
  notifyWalletAndAds: boolean('notify_wallet_and_ads').notNull().default(true),
  adPersonalization: boolean('ad_personalization').notNull().default(true),
  autoExpandPosts: boolean('auto_expand_posts').notNull().default(false),
  loginAlerts: boolean('login_alerts').notNull().default(true),
  twoFactorEnabled: boolean('two_factor_enabled').notNull().default(false),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 22. Account Wallet, Payment Methods (bKash/Rocket/Nagad/Card/Bank), Transactions, Post Gifts & Ad Campaigns
export const userWallets = pgTable('user_wallets', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  balanceBdt: doublePrecision('balance_bdt').notNull().default(0),
  totalDeposited: doublePrecision('total_deposited').notNull().default(0),
  totalGiftsReceived: doublePrecision('total_gifts_received').notNull().default(0),
  totalGiftsSent: doublePrecision('total_gifts_sent').notNull().default(0),
  totalTransferredIn: doublePrecision('total_transferred_in').notNull().default(0),
  totalTransferredOut: doublePrecision('total_transferred_out').notNull().default(0),
  totalAdSpend: doublePrecision('total_ad_spend').notNull().default(0),
  totalWithdrawn: doublePrecision('total_withdrawn').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const paymentMethods = pgTable('payment_methods', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  provider: text('provider').notNull(), // BKASH | ROCKET | NAGAD | CARD | BANK
  label: text('label').notNull(),
  accountIdentifier: text('account_identifier').notNull(),
  accountHolderName: text('account_holder_name').notNull().default(''),
  isDefault: boolean('is_default').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const walletTransactions = pgTable('wallet_transactions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  txType: text('tx_type').notNull(), // DEPOSIT | GIFT_SENT | GIFT_RECEIVED | TRANSFER_SENT | TRANSFER_RECEIVED | WITHDRAWAL | AD_SPEND
  amountBdt: doublePrecision('amount_bdt').notNull(),
  netAmountBdt: doublePrecision('net_amount_bdt').notNull(),
  serviceChargeBdt: doublePrecision('service_charge_bdt').notNull().default(0),
  balanceAfterBdt: doublePrecision('balance_after_bdt').notNull(),
  provider: text('provider').notNull().default('WALLET'), // BKASH | ROCKET | NAGAD | CARD | BANK | WALLET
  accountReference: text('account_reference').notNull().default(''),
  counterpartyUserId: integer('counterparty_user_id'),
  counterpartyLabel: text('counterparty_label').notNull().default(''),
  relatedPostId: integer('related_post_id'),
  note: text('note').notNull().default(''),
  status: text('status').notNull().default('COMPLETED'), // COMPLETED | PENDING | FAILED
  gatewayRef: text('gateway_ref').notNull().default(''),
  gatewayTrxId: text('gateway_trx_id').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const postGifts = pgTable('post_gifts', {
  id: serial('id').primaryKey(),
  postId: integer('post_id')
    .references(() => posts.id, { onDelete: 'cascade' })
    .notNull(),
  senderUserId: integer('sender_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  recipientUserId: integer('recipient_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  giftType: text('gift_type').notNull().default('STAR'), // STAR | ROSE | TROPHY | DIAMOND | CROWN
  reactionType: text('reaction_type').notNull().default(''),
  amountBdt: doublePrecision('amount_bdt').notNull(),
  recipientAmountBdt: doublePrecision('recipient_amount_bdt').notNull(),
  serviceChargeBdt: doublePrecision('service_charge_bdt').notNull(),
  message: text('message').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const adCampaigns = pgTable('ad_campaigns', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  postId: integer('post_id'),
  title: text('title').notNull(),
  body: text('body').notNull().default(''),
  targetAudience: text('target_audience').notNull().default('All SOMAJ Users · Bangladesh & Global'),
  ctaLabel: text('cta_label').notNull().default('Learn More'),
  ctaUrl: text('cta_url').notNull().default(''),
  budgetBdt: doublePrecision('budget_bdt').notNull(),
  spentBdt: doublePrecision('spent_bdt').notNull().default(0),
  durationDays: integer('duration_days').notNull().default(7),
  impressions: integer('impressions').notNull().default(0),
  clicks: integer('clicks').notNull().default(0),
  status: text('status').notNull().default('ACTIVE'), // ACTIVE | PAUSED | COMPLETED
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 23. Green Verified Badge Subscriptions (৳100/month) & Free Celebrity/Organization Applications
export const verificationSubscriptions = pgTable('verification_subscriptions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  planType: text('plan_type').notNull().default('MONTHLY_PAID'), // MONTHLY_PAID | FREE_CELEBRITY | FREE_ORGANIZATION | ADMIN_GRANTED
  monthlyFeeBdt: doublePrecision('monthly_fee_bdt').notNull().default(100),
  status: text('status').notNull().default('ACTIVE'), // ACTIVE | EXPIRED | CANCELLED
  autoRenew: boolean('auto_renew').notNull().default(true),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at'),
  lastBilledAt: timestamp('last_billed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const verificationApplications = pgTable('verification_applications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  applicantCategory: text('applicant_category').notNull(), // CELEBRITY | ORGANIZATION
  applicantName: text('applicant_name').notNull(),
  organizationOrTitle: text('organization_or_title').notNull().default(''),
  referenceLinks: text('reference_links').notNull().default(''),
  justification: text('justification').notNull(),
  contactInfo: text('contact_info').notNull().default(''),
  status: text('status').notNull().default('PENDING'), // PENDING | APPROVED | REJECTED
  reviewerUserId: integer('reviewer_user_id'),
  reviewerNote: text('reviewer_note').notNull().default(''),
  reviewedAt: timestamp('reviewed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 24. Facebook-Style Reels (Short Vertical Video & Visual Reels with For You / Trending)
export const reels = pgTable('reels', {
  id: serial('id').primaryKey(),
  authorUserId: integer('author_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  actorType: text('actor_type').notNull().default('PERSONAL'), // PERSONAL | PROFESSIONAL | BUSINESS
  actorId: integer('actor_id').notNull().default(1),
  actorDisplayName: text('actor_display_name').notNull(),
  caption: text('caption').notNull().default(''),
  hashtags: jsonb('hashtags').$type<string[]>().notNull().default([]),
  category: text('category').notNull().default('Lifestyle'), // Lifestyle | Food | Travel | Tech | Craft | Music | Comedy | Education
  audioTrack: text('audio_track').notNull().default('Original Audio'),
  mediaType: text('media_type').notNull().default('VIDEO'), // VIDEO | PHOTO_REEL
  videoUrl: text('video_url').notNull().default(''),
  thumbnailUrl: text('thumbnail_url').notNull().default(''),
  durationSec: integer('duration_sec').notNull().default(15),
  visibility: text('visibility').notNull().default('PUBLIC'), // PUBLIC | CONNECTIONS | ONLY_ME
  reactionCounts: jsonb('reaction_counts')
    .$type<{
      like: number;
      love: number;
      care?: number;
      haha?: number;
      wow?: number;
      sad?: number;
      angry?: number;
    }>()
    .notNull()
    .default({ like: 0, love: 0, care: 0, haha: 0, wow: 0, sad: 0, angry: 0 }),
  commentCount: integer('comment_count').notNull().default(0),
  shareCount: integer('share_count').notNull().default(0),
  viewCount: integer('view_count').notNull().default(0),
  isPromoted: boolean('is_promoted').notNull().default(false),
  status: text('status').notNull().default('PUBLISHED'), // PUBLISHED | REMOVED
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const reelReactions = pgTable(
  'reel_reactions',
  {
    id: serial('id').primaryKey(),
    reelId: integer('reel_id')
      .references(() => reels.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    reactionType: text('reaction_type').notNull().default('like'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('reel_reactions_reel_user_idx').on(table.reelId, table.userId)],
);

export const reelComments = pgTable('reel_comments', {
  id: serial('id').primaryKey(),
  reelId: integer('reel_id')
    .references(() => reels.id, { onDelete: 'cascade' })
    .notNull(),
  parentCommentId: integer('parent_comment_id'),
  replyToCommentId: integer('reply_to_comment_id'),
  replyToAuthorName: text('reply_to_author_name').notNull().default(''),
  authorUserId: integer('author_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  actorType: text('actor_type').notNull().default('PERSONAL'),
  actorId: integer('actor_id').notNull().default(1),
  authorDisplayName: text('author_display_name').notNull(),
  body: text('body').notNull(),
  reactionCounts: jsonb('reaction_counts')
    .$type<{
      like: number;
      love: number;
      care?: number;
      haha?: number;
      wow?: number;
      sad?: number;
      angry?: number;
    }>()
    .notNull()
    .default({ like: 0, love: 0, care: 0, haha: 0, wow: 0, sad: 0, angry: 0 }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const reelCommentReactions = pgTable(
  'reel_comment_reactions',
  {
    id: serial('id').primaryKey(),
    commentId: integer('comment_id')
      .references(() => reelComments.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    reactionType: text('reaction_type').notNull().default('like'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('reel_comment_reactions_comment_user_idx').on(table.commentId, table.userId),
  ],
);

export const reelSaves = pgTable(
  'reel_saves',
  {
    id: serial('id').primaryKey(),
    reelId: integer('reel_id')
      .references(() => reels.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('reel_saves_reel_user_idx').on(table.reelId, table.userId)],
);

// 25. Facebook-Style Stories System (24h ephemeral stories, unified profile, archive, privacy & Messenger replies)
export const stories = pgTable(
  'stories',
  {
    id: serial('id').primaryKey(),
    publicId: uuid('public_id').defaultRandom().notNull().unique(),
    authorUserId: integer('author_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    storyType: text('story_type').notNull().default('PHOTO'), // PHOTO | VIDEO | TEXT
    caption: text('caption').notNull().default(''),
    textOverlay: text('text_overlay').notNull().default(''),
    textColor: text('text_color').notNull().default('#FFFFFF'),
    backgroundStyle: text('background_style')
      .notNull()
      .default('linear-gradient(135deg, #102A43 0%, #2563EB 55%, #12B8A6 100%)'),
    stickers: jsonb('stickers')
      .$type<Array<{ id: string; emoji: string; x: number; y: number }>>()
      .notNull()
      .default([]),
    audioTrack: text('audio_track').notNull().default(''),
    durationSec: integer('duration_sec').notNull().default(5),
    audienceType: text('audience_type').notNull().default('PUBLIC'), // PUBLIC | CONNECTIONS | CUSTOM | ONLY_ME
    archiveEnabled: boolean('archive_enabled').notNull().default(true),
    status: text('status').notNull().default('ACTIVE'), // ACTIVE | ARCHIVED | DELETED
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('stories_author_status_expires_idx').on(
      table.authorUserId,
      table.status,
      table.expiresAt,
    ),
  ],
);

export const storyMedia = pgTable(
  'story_media',
  {
    id: serial('id').primaryKey(),
    storyId: integer('story_id')
      .references(() => stories.id, { onDelete: 'cascade' })
      .notNull(),
    mediaType: text('media_type').notNull(), // IMAGE | VIDEO
    storageKey: text('storage_key').notNull().default(''),
    url: text('url').notNull(),
    thumbnailUrl: text('thumbnail_url').notNull().default(''),
    mimeType: text('mime_type').notNull().default('image/jpeg'),
    sizeBytes: integer('size_bytes').notNull().default(0),
    durationSec: integer('duration_sec').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('story_media_story_idx').on(table.storyId)],
);

export const storyPrivacy = pgTable(
  'story_privacy',
  {
    id: serial('id').primaryKey(),
    storyId: integer('story_id')
      .references(() => stories.id, { onDelete: 'cascade' })
      .notNull(),
    targetUserId: integer('target_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    ruleType: text('rule_type').notNull(), // ALLOW | HIDE
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('story_privacy_story_user_rule_idx').on(
      table.storyId,
      table.targetUserId,
      table.ruleType,
    ),
  ],
);

export const storyViews = pgTable(
  'story_views',
  {
    id: serial('id').primaryKey(),
    storyId: integer('story_id')
      .references(() => stories.id, { onDelete: 'cascade' })
      .notNull(),
    viewerUserId: integer('viewer_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    viewedAt: timestamp('viewed_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('story_views_story_viewer_idx').on(table.storyId, table.viewerUserId)],
);

export const storyReactions = pgTable(
  'story_reactions',
  {
    id: serial('id').primaryKey(),
    storyId: integer('story_id')
      .references(() => stories.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    reactionType: text('reaction_type').notNull().default('like'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('story_reactions_story_user_idx').on(table.storyId, table.userId)],
);

export const storyReplies = pgTable(
  'story_replies',
  {
    id: serial('id').primaryKey(),
    storyId: integer('story_id')
      .references(() => stories.id, { onDelete: 'cascade' })
      .notNull(),
    senderUserId: integer('sender_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    recipientUserId: integer('recipient_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    conversationId: integer('conversation_id').references(() => conversations.id, {
      onDelete: 'set null',
    }),
    messageId: integer('message_id').references(() => messages.id, {
      onDelete: 'set null',
    }),
    body: text('body').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('story_replies_story_idx').on(table.storyId)],
);

export const storyMutes = pgTable(
  'story_mutes',
  {
    id: serial('id').primaryKey(),
    ownerUserId: integer('owner_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    mutedUserId: integer('muted_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('story_mutes_owner_muted_idx').on(table.ownerUserId, table.mutedUserId)],
);

// 27. Active Security Sessions & Device Tracking
export const userSessions = pgTable(
  'user_sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tokenJti: text('token_jti').notNull().unique(),
    deviceLabel: text('device_label').notNull().default('Web Browser'),
    userAgent: text('user_agent').notNull().default(''),
    ipAddress: text('ip_address').notNull().default(''),
    isRevoked: boolean('is_revoked').notNull().default(false),
    lastActiveAt: timestamp('last_active_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    expiresAt: timestamp('expires_at').notNull(),
  },
  (table) => [
    index('user_sessions_user_idx').on(table.userId),
    uniqueIndex('user_sessions_jti_idx').on(table.tokenJti),
  ],
);

// 28. Live Payment Gateway Checkout Intents (bKash, Nagad, Rocket, Upay, Card, Bank, SSLCommerz, Stripe)
export const paymentIntents = pgTable(
  'payment_intents',
  {
    id: serial('id').primaryKey(),
    intentRef: text('intent_ref').notNull().unique(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    purpose: text('purpose').notNull().default('WALLET_TOPUP'), // WALLET_TOPUP | MARKETPLACE_ORDER | VERIFICATION_BADGE
    provider: text('provider').notNull(), // BKASH | NAGAD | ROCKET | UPAY | CARD | BANK
    gatewayMode: text('gateway_mode').notNull().default('SOMAJ_MFS_GATEWAY'), // SSLCOMMERZ_LIVE | STRIPE_LIVE | SOMAJ_MFS_GATEWAY
    amountBdt: doublePrecision('amount_bdt').notNull(),
    feeBdt: doublePrecision('fee_bdt').notNull().default(0),
    totalPayableBdt: doublePrecision('total_payable_bdt').notNull(),
    currency: text('currency').notNull().default('BDT'),
    senderAccount: text('sender_account').notNull().default(''),
    merchantAccount: text('merchant_account').notNull().default(''),
    gatewaySessionId: text('gateway_session_id').notNull().default(''),
    gatewayCheckoutUrl: text('gateway_checkout_url').notNull().default(''),
    gatewayTrxId: text('gateway_trx_id').notNull().default(''),
    relatedListingId: integer('related_listing_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status').notNull().default('PENDING'), // PENDING | PAID | FAILED | EXPIRED | CANCELLED
    paidAt: timestamp('paid_at'),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('payment_intents_user_idx').on(table.userId),
    uniqueIndex('payment_intents_ref_idx').on(table.intentRef),
  ],
);

// Relations
export const usersRelations = relations(users, ({ one, many }) => ({
  personalProfile: one(personalProfiles, {
    fields: [users.id],
    references: [personalProfiles.userId],
  }),
  professionalProfile: one(professionalProfiles, {
    fields: [users.id],
    references: [professionalProfiles.userId],
  }),
  ownedBusinesses: many(businesses),
  businessMemberships: many(businessMembers),
}));

export const businessesRelations = relations(businesses, ({ one, many }) => ({
  owner: one(users, {
    fields: [businesses.ownerUserId],
    references: [users.id],
  }),
  members: many(businessMembers),
  roles: many(businessRoles),
}));

export const businessMembersRelations = relations(businessMembers, ({ one }) => ({
  business: one(businesses, {
    fields: [businessMembers.businessId],
    references: [businesses.id],
  }),
  user: one(users, {
    fields: [businessMembers.userId],
    references: [users.id],
  }),
  role: one(businessRoles, {
    fields: [businessMembers.roleId],
    references: [businessRoles.id],
  }),
}));

export const projectsRelations = relations(projects, ({ many }) => ({
  milestones: many(projectMilestones),
}));

export const projectMilestonesRelations = relations(projectMilestones, ({ one }) => ({
  project: one(projects, {
    fields: [projectMilestones.projectId],
    references: [projects.id],
  }),
}));
