import {
  NormalPostFormat,
  PostType,
  ProblemResolutionStatus,
  ProblemStatus,
  ProblemUrgency,
  ProblemVerificationStatus,
} from '../lib/taxonomy.ts';

export type ActorType = 'PERSONAL' | 'PROFESSIONAL' | 'BUSINESS';
export type Locale = 'en' | 'bn';

export interface ActiveActor {
  actorType: ActorType;
  actorId: number;
  displayName: string;
  subtitle: string;
  roleSlug?: string;
  isOwner?: boolean;
  permissions?: string[];
}

export type FieldPrivacyScope = 'PUBLIC' | 'CONNECTIONS' | 'ONLY_ME';

export interface SocialLinkItem {
  label: string;
  url: string;
}

export interface ExperienceItem {
  role: string;
  org: string;
  period: string;
  summary: string;
}

export interface EducationItem {
  school: string;
  degree: string;
  year: string;
}

export interface CertificationItem {
  title: string;
  issuer: string;
  year: string;
}

export interface PersonalProfile {
  id: number;
  userId: number;
  handle: string;
  displayName: string;
  avatarUrl: string;
  coverUrl: string;
  coverPositionY: number;
  bio: string;
  location: string;
  hometown: string;
  placesLived: string[];
  workplace: string;
  education: string;
  website: string;
  contactEmail: string;
  contactPhone: string;
  languages: string[];
  socialLinks: SocialLinkItem[];
  interests: string[];
  verified: boolean;
  verifiedType?: string;
  verifiedExpiresAt?: string | null;
  privacyLevel: 'PUBLIC' | 'CONNECTIONS' | 'PRIVATE';
  fieldPrivacy: Record<string, FieldPrivacyScope>;
  permalinkChangedAt?: string | null;
}

export interface ProfessionalProfile {
  id: number;
  userId: number;
  handle: string;
  displayName: string;
  avatarUrl: string;
  coverUrl: string;
  coverPositionY: number;
  headline: string;
  summary: string;
  location: string;
  website: string;
  contactEmail: string;
  availability: 'AVAILABLE' | 'COLLABORATING' | 'UNAVAILABLE';
  skills: string[];
  experience: ExperienceItem[];
  education: EducationItem[];
  certifications: CertificationItem[];
  services: string[];
  professionalLinks: SocialLinkItem[];
  portfolioUrl: string;
  verifiedTier: string;
  privacyLevel: 'PUBLIC' | 'CONNECTIONS' | 'PRIVATE';
  fieldPrivacy: Record<string, FieldPrivacyScope>;
}

export interface BusinessSummary {
  id: number;
  slug: string;
  displayName: string;
  legalName: string;
  avatarUrl: string;
  coverUrl: string;
  coverPositionY: number;
  businessType: string;
  description: string;
  website: string;
  contactEmail: string;
  contactPhone: string;
  address: string;
  location: string;
  businessHours: string;
  privacyLevel: 'PUBLIC' | 'CONNECTIONS' | 'PRIVATE';
  fieldPrivacy: Record<string, FieldPrivacyScope>;
  verificationStatus: string;
  isOwner: boolean;
  roleName: string;
  roleSlug: string;
  permissions: string[];
}

export interface PermalinkCooldown {
  canEdit: boolean;
  daysRemaining: number;
  lastChangedAt: string | null;
  nextEditableAt: string | null;
}

export interface WorldItem {
  id: number;
  slug: string;
  permalinkChangedAt?: string | null;
  name: string;
  nameBn: string;
  description: string;
  category: string;
  visibility: string;
  primaryLocale: string;
  coverImage: string;
  memberCount: number;
  createdByUserId?: number | null;
  isJoined?: boolean;
  isAdmin?: boolean;
  cooldown?: PermalinkCooldown;
}

export interface PageItem {
  id: number;
  ownerUserId: number;
  slug: string;
  permalinkChangedAt?: string | null;
  name: string;
  category: string;
  description: string;
  avatarUrl: string;
  coverUrl: string;
  website: string;
  location: string;
  contactEmail: string;
  verified: boolean;
  followerCount: number;
  createdAt: string;
  isFollowing?: boolean;
  isOwner?: boolean;
  cooldown?: PermalinkCooldown;
}

export type ReactionType =
  | 'like'
  | 'love'
  | 'care'
  | 'haha'
  | 'wow'
  | 'sad'
  | 'angry'
  | 'insightful'
  | 'celebrate';

export interface ReactionCounts {
  like: number;
  love: number;
  care?: number;
  haha?: number;
  wow?: number;
  sad?: number;
  angry?: number;
  insightful?: number;
  celebrate?: number;
}

export type CommentSortMode = 'relevant' | 'newest' | 'all';

export interface CommentReactionCounts {
  like: number;
  love: number;
  care?: number;
  haha?: number;
  wow?: number;
  sad?: number;
  angry?: number;
}

export interface PostCommentItem {
  id: number;
  postId: number;
  parentCommentId: number | null;
  replyToCommentId: number | null;
  replyToAuthorName: string;
  authorUserId: number;
  actorType: ActorType;
  actorId: number;
  actorDisplayName: string;
  authorAvatarUrl: string;
  authorHandle: string;
  authorVerified: boolean;
  isPostAuthor: boolean;
  isAuthorViewer: boolean;
  canDelete: boolean;
  sourceLocale: string;
  body: string;
  mediaUrl: string;
  reactionCounts: CommentReactionCounts;
  totalReactions: number;
  myReaction: ReactionType | null;
  editedAt: string | null;
  createdAt: string;
  replies: PostCommentItem[];
}

export interface PollOptionItem {
  id: string;
  label: string;
  votes: number;
}

export interface SharedPostSnapshot {
  id: number;
  authorUserId: number;
  actorType: ActorType;
  actorId: number;
  actorDisplayName: string;
  postType: PostType;
  normalFormat: NormalPostFormat;
  sourceLocale: string;
  title: string;
  body: string;
  mediaUrls: string[];
  videoUrl: string;
  feeling: string;
  activityText: string;
  checkinLocation: string;
  sharedLinkUrl: string;
  sharedLinkTitle: string;
  problemCategory?: string;
  problemLocation?: string;
  ideaCategory?: string;
  isAnonymous?: boolean;
  unavailable?: boolean;
  createdAt: string;
}

export interface ProblemAttachmentItem {
  url: string;
  type: 'image' | 'video' | 'document';
  name: string;
  mimeType: string;
  sizeBytes: number;
}

export interface ProblemUpdateItem {
  id: number;
  postId: number;
  authorUserId: number;
  actorDisplayName: string;
  updateKind: 'REPORTED_INFO' | 'VERIFIED_INFO' | 'RESOLUTION_UPDATE';
  body: string;
  isAnonymous: boolean;
  createdAt: string;
}

export interface ProblemVerificationItem {
  id: number;
  postId: number;
  reviewerDisplayName: string;
  previousStatus: string;
  newStatus: string;
  verificationStatus: string;
  notes: string;
  createdAt: string;
}

export type ProblemVerificationVerdict =
  | 'CONFIRMED'
  | 'NEEDS_INFO'
  | 'DISPUTED'
  | 'STILL_UNRESOLVED';

export interface ProblemVerificationVoteItem {
  id: number;
  postId: number;
  voterDisplayName: string;
  verdict: ProblemVerificationVerdict;
  note: string;
  evidenceUrl: string;
  isMine: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProblemVerificationSummary {
  confirmedCount: number;
  needsInfoCount: number;
  disputedCount: number;
  stillUnresolvedCount: number;
  myVote: {
    verdict: ProblemVerificationVerdict;
    note: string;
    evidenceUrl: string;
  } | null;
}

export interface ProblemDetailPayload {
  problem: PostItem;
  updates: ProblemUpdateItem[];
  verifications: ProblemVerificationItem[];
  communityVerifications?: ProblemVerificationVoteItem[];
  verificationSummary?: ProblemVerificationSummary;
  canModerate: boolean;
}

export interface PostItem {
  id: number;
  authorUserId: number;
  actorType: ActorType;
  actorId: number;
  actorDisplayName: string;
  authorAvatarUrl?: string;
  authorVerified?: boolean;
  worldId: number | null;
  pageId?: number | null;
  sharedPostId?: number | null;
  sharedPost?: SharedPostSnapshot | null;
  postType: PostType;
  normalFormat: NormalPostFormat;
  kind: string;
  sourceLocale: string;
  title: string;
  body: string;
  mediaUrls: string[];
  videoUrl: string;
  feeling: string;
  activityText: string;
  checkinLocation: string;
  sharedLinkUrl: string;
  sharedLinkTitle: string;
  pollOptions: PollOptionItem[];
  problemCategory: string;
  problemSubcategory: string;
  problemLocation: string;
  problemCountry?: string;
  problemDivision?: string;
  problemDistrict?: string;
  problemArea?: string;
  problemPreciseLocation?: string;
  problemSharePreciseLocation?: boolean;
  problemUrgency?: ProblemUrgency | string;
  problemSuggestedSolution?: string;
  problemTags?: string[];
  problemAttachments?: ProblemAttachmentItem[];
  problemIsDraft?: boolean;
  problemStatus?: ProblemStatus | string;
  problemConfirmCount?: number;
  problemDisputeCount?: number;
  verificationStatus: ProblemVerificationStatus;
  resolutionStatus: ProblemResolutionStatus;
  isSensitive: boolean;
  isAnonymous: boolean;
  identityProtected?: boolean;
  isAuthorViewer?: boolean;
  ideaCategory: string;
  linkedProblemPostId: number | null;
  linkedIdeaEngineId: number | null;
  visibility: 'PUBLIC' | 'CONNECTIONS' | 'WORLD_ONLY' | 'ONLY_ME';
  reactionCounts: ReactionCounts;
  endorsementCount: number;
  commentCount: number;
  shareCount: number;
  giftCount?: number;
  giftTotalBdt?: number;
  isPinned: boolean;
  createdAt: string;
}

export interface IdeaItem {
  id: number;
  creatorUserId: number;
  actorType: ActorType;
  actorId: number;
  actorDisplayName: string;
  worldId: number | null;
  category: string;
  linkedProblemPostId: number | null;
  title: string;
  problemStatement: string;
  proposedSolution: string;
  targetImpact: string;
  stage: 'SEED' | 'VALIDATION' | 'BLUEPRINT' | 'MOBILIZATION' | 'EXECUTION' | 'IMPACT';
  validationVotes: number;
  sourceLocale: string;
  convertedProjectId: number | null;
  createdAt: string;
}

export interface IdeaCollaborationRequestItem {
  id: number;
  ideaId: number;
  ideaPostId: number | null;
  requesterUserId: number;
  actorType: ActorType;
  actorId: number;
  actorDisplayName: string;
  roleOffered: string;
  message: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  createdAt: string;
}

export interface MilestoneItem {
  id: number;
  projectId: number;
  title: string;
  deliverableSpec: string;
  status: 'OPEN' | 'IN_REVIEW' | 'APPROVED';
  assigneeUserId: number | null;
  assigneeName: string;
  dueDate: string;
}

export interface ProjectItem {
  id: number;
  ideaId: number | null;
  leadUserId: number;
  actorType: ActorType;
  actorId: number;
  actorDisplayName: string;
  worldId: number | null;
  title: string;
  scope: string;
  status: string;
  neededSkills: string[];
  milestones: MilestoneItem[];
  createdAt: string;
}

export interface ContributionEntry {
  id: number;
  recipientUserId: number;
  recipientName: string;
  sourceType: string;
  sourceId: number;
  issuerName: string;
  hoursOrUnits: number;
  summary: string;
  verificationCode: string;
  issuedAt: string;
}

export interface CourseItem {
  id: number;
  actorName: string;
  title: string;
  skillTag: string;
  level: string;
  durationHours: number;
  enrolledCount: number;
  locale: string;
}

export type MarketplaceCategory =
  | 'ALL'
  | 'ELECTRONICS'
  | 'MOBILE_GADGETS'
  | 'COMPUTERS'
  | 'APPLIANCES'
  | 'VEHICLES'
  | 'PROPERTY'
  | 'HOME'
  | 'FASHION'
  | 'WATCHES_JEWELRY'
  | 'BEAUTY_CARE'
  | 'HEALTH_MEDICAL'
  | 'GROCERIES_FOOD'
  | 'AGRICULTURE'
  | 'BOOKS_STATIONERY'
  | 'KIDS_BABY'
  | 'SPORTS_FITNESS'
  | 'ARTS_CRAFTS'
  | 'MUSIC_AUDIO'
  | 'CAMERAS_PHOTO'
  | 'TOOLS_HARDWARE'
  | 'PET_SUPPLIES'
  | 'GAMING_TOYS'
  | 'SERVICES'
  | 'DIGITAL'
  | 'EDUCATION'
  | 'JOBS_GIGS'
  | 'EVENTS_TICKETS'
  | 'INDUSTRIAL_B2B'
  | 'GENERAL';

export type MarketplaceCondition = 'NEW' | 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'SERVICE';

export interface MarketplaceListing {
  id: number;
  sellerUserId?: number | null;
  actorType: ActorType;
  actorId?: number;
  sellerName: string;
  sellerHandle?: string;
  sellerAvatarUrl?: string;
  sellerVerified?: boolean;
  listingType: 'SERVICE' | 'DIGITAL' | 'BOUNTY' | 'GOODS';
  category: Exclude<MarketplaceCategory, 'ALL'> | string;
  condition: MarketplaceCondition | string;
  title: string;
  description: string;
  priceUsd: number;
  priceBdt: number;
  discountPercent?: number;
  finalPriceBdt?: number;
  stockQuantity?: number;
  colors?: string[];
  sizes?: string[];
  deliveryChargeInsideDhaka?: number;
  deliveryChargeOutsideDhaka?: number;
  location: string;
  imageUrl: string;
  mediaUrls?: string[];
  colorImages?: Record<string, string>;
  impactTag: string;
  isPromoted?: boolean;
  promotedUntil?: string | null;
  viewCount?: number;
  avgRating?: number;
  reviewCount?: number;
  status?: 'ACTIVE' | 'SOLD' | 'PAUSED' | string;
  isSaved?: boolean;
  createdAt?: string;
}

export interface MarketplaceReview {
  id: number;
  listingId: number;
  orderId?: number | null;
  reviewerUserId: number;
  reviewerName: string;
  rating: number;
  comment: string;
  imageUrls: string[];
  createdAt: string;
}

export interface MarketplaceCoupon {
  id: number;
  sellerUserId: number;
  code: string;
  discountType: 'PERCENT' | 'FLAT_BDT' | string;
  discountValue: number;
  minOrderBdt: number;
  maxUses: number;
  usedCount: number;
  isActive: boolean;
  expiresAt?: string | null;
  createdAt: string;
}

export interface MarketplaceOrder {
  id: number;
  listingId: number;
  listingTitle?: string;
  listingImageUrl?: string;
  sellerUserId?: number | null;
  sellerName?: string;
  buyerUserId?: number;
  buyerName: string;
  quantity?: number;
  selectedColor?: string;
  selectedSize?: string;
  unitPriceBdt?: number;
  discountPercent?: number;
  couponCode?: string;
  couponDiscountBdt?: number;
  amountUsd: number;
  amountBdt: number;
  paymentMethod?: 'WALLET' | 'COD' | 'ESCROW' | string;
  deliveryZone?: 'INSIDE_DHAKA' | 'OUTSIDE_DHAKA' | string;
  deliveryChargeBdt?: number;
  deliveryChargePaid?: boolean;
  deliveryChargePaymentMethod?: string;
  codDueBdt?: number;
  deliveryAddress?: string;
  contactPhone?: string;
  note?: string;
  courierName?: string;
  trackingCode?: string;
  disputeReason?: string;
  disputeStatus?: string;
  cancelledReason?: string;
  status: string;
  createdAt: string;
}

export interface VolunteerOpportunity {
  id: number;
  hostName: string;
  title: string;
  location: string;
  isRemote: boolean;
  hoursCredit: number;
  requiredSkill: string;
  spotsTotal: number;
  spotsFilled: number;
  startsAt: string;
}

export interface ConversationItem {
  id: number;
  kind: string;
  title: string;
  businessId: number | null;
  projectId: number | null;
}

export interface MessageItem {
  id: number;
  conversationId: number;
  senderActorType: string;
  senderName: string;
  sourceLocale: string;
  body: string;
  createdAt: string;
}

export interface MessengerAttachment {
  id?: number;
  messageId?: number;
  attachmentType: 'IMAGE' | 'VIDEO' | 'FILE' | 'VOICE';
  storageKey: string;
  url: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationMs: number;
  createdAt?: string;
}

export interface MessengerReactionGroup {
  emoji: string;
  count: number;
  userIds: number[];
  reactedByMe?: boolean;
}

export interface MessengerMessage {
  id: number;
  conversationId: number;
  senderUserId: number | null;
  senderActorType: 'PERSONAL';
  senderName: string;
  senderHandle: string;
  senderAvatarUrl: string;
  sourceLocale: string;
  messageType: 'TEXT' | 'IMAGE' | 'VIDEO' | 'FILE' | 'VOICE' | 'SYSTEM';
  body: string;
  isDeleted: boolean;
  editedAt: string | null;
  replyTo: {
    id: number;
    senderName: string;
    body: string;
    messageType: string;
  } | null;
  forwardedFromSenderName: string | null;
  attachments: MessengerAttachment[];
  reactions: MessengerReactionGroup[];
  deliveryStatus: 'SENT' | 'DELIVERED' | 'SEEN';
  seenByUserIds: number[];
  createdAt: string;
}

export interface MessengerMember {
  userId: number;
  displayName: string;
  handle: string;
  avatarUrl: string;
  role: 'ADMIN' | 'MEMBER';
  isOnline: boolean;
  lastActiveAt: string | null;
}

export interface MessengerConversation {
  id: number;
  kind: string;
  title: string;
  avatarUrl: string;
  isGroup: boolean;
  lastMessageAt: string;
  lastMessagePreview: string;
  unreadCount: number;
  isPinned: boolean;
  isMuted: boolean;
  isArchived: boolean;
  myRole: 'ADMIN' | 'MEMBER';
  peerUserId: number | null;
  peerHandle: string;
  isOnline: boolean;
  lastActiveAt: string | null;
  messageRequest: {
    id: number;
    status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'BLOCKED';
    senderUserId: number;
    recipientUserId: number;
    isIncoming: boolean;
  } | null;
  members: MessengerMember[];
}

export interface MessengerPresenceContact {
  userId: number;
  displayName: string;
  handle: string;
  avatarUrl: string;
  isOnline: boolean;
  lastActiveAt: string | null;
}

export interface MessengerUserSearchResult extends MessengerPresenceContact {
  workplace: string;
  verified: boolean;
  isConnected: boolean;
}

export interface MessengerPrivacySettings {
  messagingPrivacy: 'EVERYONE' | 'CONNECTIONS' | 'NOBODY';
  muteAllPush: boolean;
  showReadReceipts: boolean;
}

export interface MessengerInboxPayload {
  conversations: MessengerConversation[];
  activeNow: MessengerPresenceContact[];
  unreadTotal: number;
  pendingRequestsCount: number;
  myPrivacy: MessengerPrivacySettings;
}

export interface MessengerRealtimeEvent {
  type: string;
  conversationId?: number;
  data: unknown;
}

export interface NotificationItem {
  id: number;
  eventType: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export interface ProfileDirectoryEntry {
  actorType: ActorType;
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
}

export interface BusinessReviewItem {
  id: number;
  businessId: number;
  authorUserId: number;
  authorName: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface ProfilePersonRef {
  userId: number;
  actorType: ActorType;
  actorId: number;
  displayName: string;
  handle: string;
  avatarUrl: string;
  subtitle: string;
}

export interface ProfileViewBundle {
  actorType: ActorType;
  actorId: number;
  ownerUserId: number;
  handleOrSlug: string;
  displayName: string;
  subtitle: string;
  avatarUrl: string;
  coverUrl: string;
  coverPositionY: number;
  verified: boolean;
  bioOrDescription: string;
  location: string;
  website: string;
  workplaceOrCategory: string;
  educationOrHours: string;
  skillsOrInterests: string[];
  privacyLevel: 'PUBLIC' | 'CONNECTIONS' | 'PRIVATE';
  fieldPrivacy: Record<string, FieldPrivacyScope>;
  stats: {
    followersCount: number;
    followingCount: number;
    connectionsCount: number;
    postsCount: number;
    problemsCount: number;
    ideasCount: number;
  };
  viewer: {
    canView: boolean;
    isOwnerOrAuthorizedMember: boolean;
    canEdit: boolean;
    canPublish: boolean;
    canManageProducts: boolean;
    canViewAnalytics: boolean;
    isFollowing: boolean;
    connectionStatus: 'NONE' | 'PENDING_SENT' | 'PENDING_RECEIVED' | 'CONNECTED';
    isBlocked: boolean;
    isMuted: boolean;
    isRestricted: boolean;
  };
  personalAbout?: PersonalProfile | null;
  professionalAbout?: ProfessionalProfile | null;
  businessAbout?: (BusinessSummary & { teamCount: number }) | null;
  timelinePosts: PostItem[];
  hasMorePosts: boolean;
  totalTimelinePosts: number;
  savedPosts: PostItem[];
  problemSummaries: Array<{ id: number; title: string; location: string; resolutionStatus: string }>;
  ideaSummaries: Array<{ id: number; title: string; ideaCategory: string; createdAt: string }>;
  photos: Array<{ url: string; postId: number; caption: string }>;
  videos: Array<{ url: string; postId: number; caption: string }>;
  connections: ProfilePersonRef[];
  followers: ProfilePersonRef[];
  following: ProfilePersonRef[];
  products: MarketplaceListing[];
  reviews: BusinessReviewItem[];
  team: Array<{
    userId: number;
    displayName: string;
    roleName: string;
    isOwner: boolean;
    avatarUrl: string;
    handle: string;
  }>;
}

export interface PublicPersonSummary {
  id: number;
  userId: number;
  handle: string;
  displayName: string;
  avatarUrl: string;
  location: string;
  workplace: string;
  verified: boolean;
  updatedAt: string;
}

export type PaymentProvider = 'BKASH' | 'ROCKET' | 'NAGAD' | 'UPAY' | 'CARD' | 'BANK';
export type GiftType = 'STAR' | 'ROSE' | 'TROPHY' | 'DIAMOND' | 'CROWN';

export interface UserSettings {
  id: number;
  userId: number;
  defaultPostVisibility: 'PUBLIC' | 'CONNECTIONS' | 'WORLD_ONLY';
  whoCanMessage: 'EVERYONE' | 'CONNECTIONS';
  whoCanConnect: 'EVERYONE' | 'FRIENDS_OF_FRIENDS';
  searchableByUsername: boolean;
  showOnlineStatus: boolean;
  notifyReactionsAndGifts: boolean;
  notifyCommentsAndReplies: boolean;
  notifyShares: boolean;
  notifyMessages: boolean;
  notifyWalletAndAds: boolean;
  adPersonalization: boolean;
  autoExpandPosts: boolean;
  loginAlerts: boolean;
  twoFactorEnabled: boolean;
  updatedAt: string;
}

export interface UserWallet {
  id: number;
  userId: number;
  balanceBdt: number;
  totalDeposited: number;
  totalGiftsReceived: number;
  totalGiftsSent: number;
  totalTransferredIn: number;
  totalTransferredOut: number;
  totalAdSpend: number;
  totalWithdrawn: number;
  updatedAt: string;
}

export interface PaymentMethodItem {
  id: number;
  userId: number;
  provider: PaymentProvider;
  label: string;
  accountIdentifier: string;
  accountHolderName: string;
  isDefault: boolean;
  createdAt: string;
}

export interface WalletTransactionItem {
  id: number;
  userId: number;
  txType:
    | 'DEPOSIT'
    | 'GIFT_SENT'
    | 'GIFT_RECEIVED'
    | 'TRANSFER_SENT'
    | 'TRANSFER_RECEIVED'
    | 'WITHDRAWAL'
    | 'AD_SPEND'
    | 'VERIFICATION_FEE'
    | 'MARKETPLACE_PURCHASE'
    | 'MARKETPLACE_SALE';
  amountBdt: number;
  netAmountBdt: number;
  serviceChargeBdt: number;
  balanceAfterBdt: number;
  provider: string;
  accountReference: string;
  counterpartyUserId: number | null;
  counterpartyLabel: string;
  relatedPostId: number | null;
  note: string;
  status: 'COMPLETED' | 'PENDING' | 'FAILED';
  gatewayRef?: string;
  gatewayTrxId?: string;
  createdAt: string;
}

export interface PostGiftItem {
  id: number;
  postId: number;
  giftType: GiftType;
  reactionType: string;
  amountBdt: number;
  recipientAmountBdt: number;
  serviceChargeBdt: number;
  message: string;
  createdAt: string;
  senderDisplayName: string;
  senderHandle: string;
  senderAvatarUrl: string;
}

export interface AdCampaignItem {
  id: number;
  userId: number;
  postId: number | null;
  title: string;
  body: string;
  targetAudience: string;
  ctaLabel: string;
  ctaUrl: string;
  budgetBdt: number;
  spentBdt: number;
  durationDays: number;
  impressions: number;
  clicks: number;
  status: 'ACTIVE' | 'PAUSED' | 'COMPLETED';
  createdAt: string;
}

export interface VerificationSubscriptionItem {
  id: number;
  userId: number;
  planType: 'MONTHLY_PAID' | 'FREE_CELEBRITY' | 'FREE_ORGANIZATION' | 'ADMIN_GRANTED';
  monthlyFeeBdt: number;
  status: 'ACTIVE' | 'EXPIRED' | 'CANCELLED';
  autoRenew: boolean;
  startedAt: string;
  expiresAt: string | null;
  lastBilledAt: string | null;
  createdAt: string;
}

export interface VerificationApplicationItem {
  id: number;
  userId: number;
  applicantCategory: 'CELEBRITY' | 'ORGANIZATION';
  applicantName: string;
  organizationOrTitle: string;
  referenceLinks: string;
  justification: string;
  contactInfo: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewerUserId: number | null;
  reviewerNote: string;
  reviewedAt: string | null;
  createdAt: string;
  applicantHandle?: string;
}

export interface VerificationBundle {
  verified: boolean;
  verifiedType: string;
  verifiedExpiresAt: string | null;
  monthlyFeeBdt: number;
  subscription: VerificationSubscriptionItem | null;
  applications: VerificationApplicationItem[];
}

export interface UserSessionItem {
  id: number;
  deviceLabel: string;
  ipAddress: string;
  isCurrent: boolean;
  lastActiveAt: string;
  createdAt: string;
  expiresAt: string;
}

export interface SecurityEventItem {
  id: number;
  action: string;
  resourceType: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface SecurityOverviewPayload {
  hasPassword: boolean;
  hasWalletPin: boolean;
  twoFactorEnabled: boolean;
  recoveryCodesRemaining: number;
  loginAlerts: boolean;
  activeSessions: UserSessionItem[];
  recentSecurityEvents: SecurityEventItem[];
}

export interface PaymentProviderMeta {
  id: PaymentProvider;
  labelEn: string;
  labelBn: string;
  merchantAccount: string;
  accountTypeEn: string;
  accountTypeBn: string;
  feeRatePercent: number;
  instructionsEn: string;
  instructionsBn: string;
}

export interface PaymentConfigPayload {
  sslcommerzLive: boolean;
  stripeLive: boolean;
  mfsGatewayLive: boolean;
  currency: string;
  minDepositBdt: number;
  maxDepositBdt: number;
  minWithdrawBdt: number;
  maxWithdrawBdt: number;
  providers: PaymentProviderMeta[];
}

export interface PaymentIntentItem {
  id: number;
  intentRef: string;
  userId: number;
  purpose: 'WALLET_TOPUP' | 'MARKETPLACE_ORDER' | 'VERIFICATION_BADGE';
  provider: PaymentProvider;
  gatewayMode: 'SSLCOMMERZ_LIVE' | 'STRIPE_LIVE' | 'SOMAJ_MFS_GATEWAY';
  amountBdt: number;
  feeBdt: number;
  totalPayableBdt: number;
  currency: string;
  senderAccount: string;
  merchantAccount: string;
  gatewaySessionId: string;
  gatewayCheckoutUrl: string;
  gatewayTrxId: string;
  relatedListingId: number | null;
  metadata?: Record<string, unknown>;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED' | 'CANCELLED';
  paidAt: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface BootstrapPayload {
  account: {
    user: {
      id: number;
      uid: string;
      email: string;
      phone?: string;
      displayName: string;
      preferredLocale: string;
      platformRole: string;
      hasPassword?: boolean;
      hasWalletPin?: boolean;
      twoFactorEnabled?: boolean;
    };
    personalProfile: PersonalProfile | null;
    notifications: NotificationItem[];
    orders: MarketplaceOrder[];
    myReactions: Record<number, ReactionType>;
    myPollVotes: Record<number, string>;
    savedPostIds: number[];
    savedListingIds?: number[];
    joinedWorldIds: number[];
    wallet?: UserWallet | null;
    settings?: UserSettings | null;
    verification?: VerificationBundle | null;
  } | null;
  worlds: WorldItem[];
  popularPages?: PageItem[];
  publicPeople?: PublicPersonSummary[];
  feedPosts: PostItem[];
  problemPosts: PostItem[];
  ideaPosts: PostItem[];
  ideas: IdeaItem[];
  collaborationRequests: IdeaCollaborationRequestItem[];
  projects: ProjectItem[];
  courses: CourseItem[];
  marketplaceListings: MarketplaceListing[];
  volunteerOpportunities: VolunteerOpportunity[];
  conversations: ConversationItem[];
  contributionLedger: ContributionEntry[];
}

export interface GlobalSearchPerson {
  id: number;
  userId: number;
  handle: string;
  displayName: string;
  avatarUrl: string;
  bio: string;
  location: string;
  workplace: string;
  education: string;
  verified: boolean;
  followerCount: number;
  isFollowing: boolean;
  isConnected: boolean;
}

export interface GlobalSearchResult {
  query: string;
  people: GlobalSearchPerson[];
  posts: PostItem[];
  pages: PageItem[];
  communities: WorldItem[];
  problems: PostItem[];
  ideas: PostItem[];
  products: MarketplaceListing[];
  counts: {
    all: number;
    people: number;
    posts: number;
    pages: number;
    communities: number;
    problems: number;
    ideas: number;
    products: number;
  };
}

export type ReelTab = 'for_you' | 'trending' | 'following' | 'saved' | 'my_reels';
export type ReelMediaType = 'VIDEO' | 'PHOTO_REEL';
export type ReelVisibility = 'PUBLIC' | 'CONNECTIONS' | 'ONLY_ME';

export interface ReelItem {
  id: number;
  authorUserId: number;
  actorType: ActorType;
  actorId: number;
  actorDisplayName: string;
  authorAvatarUrl: string;
  authorHandle: string;
  authorVerified: boolean;
  caption: string;
  hashtags: string[];
  category: string;
  audioTrack: string;
  mediaType: ReelMediaType;
  videoUrl: string;
  thumbnailUrl: string;
  durationSec: number;
  visibility: ReelVisibility;
  reactionCounts: ReactionCounts;
  totalReactions: number;
  myReaction: ReactionType | null;
  commentCount: number;
  shareCount: number;
  viewCount: number;
  isPromoted: boolean;
  isSaved: boolean;
  isFollowingAuthor: boolean;
  isOwn: boolean;
  createdAt: string;
}

export interface ReelCommentItem {
  id: number;
  reelId: number;
  parentCommentId: number | null;
  replyToCommentId: number | null;
  replyToAuthorName: string;
  authorUserId: number;
  actorType: ActorType;
  actorId: number;
  authorDisplayName: string;
  authorAvatarUrl: string;
  authorHandle: string;
  authorVerified: boolean;
  isReelAuthor: boolean;
  body: string;
  reactionCounts: CommentReactionCounts;
  totalReactions: number;
  myReaction: ReactionType | null;
  createdAt: string;
  replies: ReelCommentItem[];
}

export interface ReelsCursorPayload {
  reels: ReelItem[];
  nextCursor: string | null;
  hasMore: boolean;
}

export type StoryType = 'PHOTO' | 'VIDEO' | 'TEXT';
export type StoryAudienceType = 'PUBLIC' | 'CONNECTIONS' | 'CUSTOM' | 'ONLY_ME';
export type StoryStatus = 'ACTIVE' | 'ARCHIVED' | 'DELETED';

export interface StorySticker {
  id: string;
  emoji: string;
  x: number;
  y: number;
}

export interface StoryMediaItem {
  id: number;
  storyId: number;
  mediaType: 'IMAGE' | 'VIDEO';
  storageKey: string;
  url: string;
  thumbnailUrl: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
}

export interface StoryItem {
  id: number;
  publicId: string;
  authorUserId: number;
  authorProfileId?: number;
  authorDisplayName: string;
  authorHandle: string;
  authorAvatarUrl: string;
  authorVerified: boolean;
  storyType: StoryType;
  caption: string;
  textOverlay: string;
  textColor: string;
  backgroundStyle: string;
  stickers: StorySticker[];
  audioTrack: string;
  durationSec: number;
  audienceType: StoryAudienceType;
  allowedUserIds?: number[];
  excludedUserIds?: number[];
  archiveEnabled: boolean;
  status: StoryStatus;
  media: StoryMediaItem | null;
  viewCount: number;
  reactionCount: number;
  replyCount: number;
  hasViewed: boolean;
  myReaction: ReactionType | null;
  canShare: boolean;
  isOwn: boolean;
  isExpired: boolean;
  expiresAt: string;
  createdAt: string;
}

export interface StoryCreatorGroup {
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
  coverStoryType: StoryType;
  coverTextOverlay: string;
  stories: StoryItem[];
}

export interface StoriesFeedPayload {
  groups: StoryCreatorGroup[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface StoryViewerItem {
  viewerUserId: number;
  displayName: string;
  handle: string;
  avatarUrl: string;
  verified: boolean;
  reactionType: ReactionType | null;
  viewedAt: string;
}

export interface StoryConnectionCandidate {
  userId: number;
  displayName: string;
  handle: string;
  avatarUrl: string;
  verified: boolean;
}

export interface StoryMuteItem {
  userId: number;
  displayName: string;
  handle: string;
  avatarUrl: string;
  verified: boolean;
  mutedAt: string;
}

export interface StoryArchivePayload {
  activeStories: StoryItem[];
  archivedStories: StoryItem[];
  mutedCreators: StoryMuteItem[];
}
