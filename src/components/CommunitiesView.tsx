import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  Compass,
  Copy,
  Edit3,
  EyeOff,
  Flag,
  Globe,
  Lock,
  MoreHorizontal,
  Plus,
  Search,
  Send,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { normalizePermalinkInput } from '../lib/permalink.ts';
import { formatRelativePostTime } from '../lib/time.ts';
import {
  ActiveActor,
  ActorType,
  BootstrapPayload,
  Locale,
  PostItem,
  ReactionType,
  WorldItem,
} from '../types/somaj.ts';
import { ExpandablePostText } from './ExpandablePostText.tsx';
import { GiftPostModal, PostGiftsListModal } from './GiftPostModal.tsx';
import { PermalinkEditor } from './PermalinkEditor.tsx';
import { PostCommentsSection } from './PostCommentsSection.tsx';
import { PostActionBar } from './PostReactions.tsx';
import { PostSharesModal } from './PostSharesModal.tsx';
import { compressProfileImage } from './ProfileEditModal.tsx';
import { ReportPostModal } from './ReportPostModal.tsx';
import { SharedPostEmbed } from './SharedPostEmbed.tsx';
import { SharePostModal } from './SharePostModal.tsx';

interface CommunitiesViewProps {
  data: BootstrapPayload;
  locale: Locale;
  activeActor: ActiveActor | null;
  currentUserId: number | null;
  isSignedIn: boolean;
  initialCommunityIdOrSlug: string | null;
  onClearInitialCommunity: () => void;
  onRefresh: () => Promise<void>;
  onRequireSignIn: () => void;
  onOpenProfile: (actorType: ActorType, actorId: number) => void;
  onOpenWallet?: () => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

const COMMUNITY_CATEGORIES = [
  'Civic Technology',
  'Climate & Environment',
  'Rural Economy',
  'Craft & Heritage',
  'Education & Youth',
  'Public Health',
  'Local Governance',
];

export function CommunitiesView({
  data,
  locale,
  activeActor,
  currentUserId,
  isSignedIn,
  initialCommunityIdOrSlug,
  onClearInitialCommunity,
  onRefresh,
  onRequireSignIn,
  onOpenProfile,
  onOpenWallet,
  onToast,
}: CommunitiesViewProps) {
  const [communities, setCommunities] = useState<WorldItem[]>(data.worlds ?? []);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'joined' | 'managed'>('all');

  // Selected Community Detail
  const [selectedCommunity, setSelectedCommunity] = useState<WorldItem | null>(null);
  const [communityPosts, setCommunityPosts] = useState<PostItem[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  // Create Community Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newNameBn, setNewNameBn] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [newCategory, setNewCategory] = useState(COMMUNITY_CATEGORIES[0]);
  const [newVisibility, setNewVisibility] = useState<'PUBLIC' | 'PRIVATE'>('PUBLIC');
  const [newDescription, setNewDescription] = useState('');
  const [newCover, setNewCover] = useState('');
  const [creating, setCreating] = useState(false);

  // Edit Community Modal
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editNameBn, setEditNameBn] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editVisibility, setEditVisibility] = useState<'PUBLIC' | 'PRIVATE'>('PUBLIC');
  const [editDescription, setEditDescription] = useState('');
  const [editCover, setEditCover] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Community Post Composer & Interactions
  const [postBody, setPostBody] = useState('');
  const [posting, setPosting] = useState(false);
  const [openCommentsPostId, setOpenCommentsPostId] = useState<number | null>(null);
  const [postMenuId, setPostMenuId] = useState<number | null>(null);

  useEffect(() => {
    if (postMenuId === null) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (!el?.closest('[data-dropdown-menu="community-post"]')) {
        setPostMenuId(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPostMenuId(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [postMenuId]);
  const [sharingPost, setSharingPost] = useState<PostItem | null>(null);
  const [reportingPost, setReportingPost] = useState<PostItem | null>(null);
  const [viewingSharesPostId, setViewingSharesPostId] = useState<number | null>(null);
  const [giftingPost, setGiftingPost] = useState<PostItem | null>(null);
  const [viewingGiftsPostId, setViewingGiftsPostId] = useState<number | null>(null);

  const loadCommunities = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (filterTab !== 'all') params.set('filter', filterTab);
      const list = await apiRequest<WorldItem[]>(`/communities?${params.toString()}`, {
        actor: activeActor,
        locale,
      });
      setCommunities(list);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load communities', 'error');
    } finally {
      setLoading(false);
    }
  }, [searchQuery, filterTab, activeActor, locale, onToast]);

  const openCommunityDetail = useCallback(
    async (idOrSlug: number | string) => {
      setDetailLoading(true);
      try {
        const res = await apiRequest<{ community: WorldItem; posts: PostItem[] }>(
          `/communities/${encodeURIComponent(String(idOrSlug))}`,
          { actor: activeActor, locale },
        );
        setSelectedCommunity(res.community);
        setCommunityPosts(res.posts);
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Community not found', 'error');
      } finally {
        setDetailLoading(false);
      }
    },
    [activeActor, locale, onToast],
  );

  useEffect(() => {
    void loadCommunities();
  }, [loadCommunities]);

  useEffect(() => {
    if (initialCommunityIdOrSlug) {
      void openCommunityDetail(initialCommunityIdOrSlug);
      onClearInitialCommunity();
    }
  }, [initialCommunityIdOrSlug, openCommunityDetail, onClearInitialCommunity]);

  const handleToggleJoin = async (community: WorldItem) => {
    if (!isSignedIn) return onRequireSignIn();
    try {
      const res = await apiRequest<{ joined: boolean }>(`/communities/${community.id}/join`, {
        method: 'POST',
        actor: activeActor,
        locale,
      });
      await Promise.all([loadCommunities(), onRefresh()]);
      if (selectedCommunity?.id === community.id) {
        await openCommunityDetail(community.id);
      }
      onToast(
        res.joined
          ? locale === 'bn'
            ? `${community.name} কমিউনিটিতে যোগ দিয়েছেন।`
            : `Joined ${community.name}.`
          : locale === 'bn'
          ? `${community.name} থেকে বের হয়েছেন।`
          : `Left ${community.name}.`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update membership', 'error');
    }
  };

  const handleCreateCommunity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) return onRequireSignIn();
    setCreating(true);
    try {
      const created = await apiRequest<WorldItem>('/communities', {
        method: 'POST',
        body: {
          name: newName,
          nameBn: newNameBn || newName,
          slug: newSlug ? normalizePermalinkInput(newSlug) : undefined,
          category: newCategory,
          visibility: newVisibility,
          primaryLocale: locale,
          description: newDescription,
          coverImage: newCover || undefined,
        },
        actor: activeActor,
        locale,
      });
      setCreateOpen(false);
      setNewName('');
      setNewNameBn('');
      setNewSlug('');
      setNewDescription('');
      setNewCover('');
      await Promise.all([loadCommunities(), onRefresh()]);
      await openCommunityDetail(created.id);
      onToast(
        locale === 'bn'
          ? `কমিউনিটি "${created.name}" তৈরি হয়েছে।`
          : `Community "${created.name}" created.`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create community', 'error');
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (c: WorldItem) => {
    setEditName(c.name);
    setEditNameBn(c.nameBn);
    setEditCategory(c.category);
    setEditVisibility(c.visibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC');
    setEditDescription(c.description);
    setEditCover(c.coverImage);
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCommunity) return;
    setSavingEdit(true);
    try {
      await apiRequest(`/communities/${selectedCommunity.id}`, {
        method: 'PATCH',
        body: {
          name: editName,
          nameBn: editNameBn,
          category: editCategory,
          visibility: editVisibility,
          description: editDescription,
          coverImage: editCover,
        },
        actor: activeActor,
        locale,
      });
      setEditOpen(false);
      await Promise.all([
        openCommunityDetail(selectedCommunity.id),
        loadCommunities(),
        onRefresh(),
      ]);
      onToast(locale === 'bn' ? 'কমিউনিটি তথ্য আপডেট হয়েছে।' : 'Community updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update community', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handlePublishCommunityPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) return onRequireSignIn();
    if (!selectedCommunity || !postBody.trim()) return;
    setPosting(true);
    try {
      await apiRequest('/posts', {
        method: 'POST',
        body: {
          postType: 'normal',
          normalFormat: 'status',
          sourceLocale: locale,
          body: postBody.trim(),
          worldId: selectedCommunity.id,
          visibility: 'WORLD_ONLY',
        },
        actor: activeActor,
        locale,
      });
      setPostBody('');
      await Promise.all([openCommunityDetail(selectedCommunity.id), onRefresh()]);
      onToast(locale === 'bn' ? 'কমিউনিটিতে পোস্ট প্রকাশিত হয়েছে।' : 'Posted to community.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to post in community', 'error');
    } finally {
      setPosting(false);
    }
  };

  const handleCopyPermalink = (slug: string) => {
    const url = `${window.location.origin}/community/${slug}`;
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(url);
    }
    onToast(locale === 'bn' ? `পারমালিঙ্ক কপি হয়েছে: /community/${slug}` : `Copied link: /community/${slug}`);
  };

  const handlePickImage = async (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (val: string) => void,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressProfileImage(file, 1200);
      setter(dataUrl);
    } catch {
      onToast('Could not process selected image.', 'error');
    }
    e.target.value = '';
  };

  // -------------------------------------------------------------------------
  // COMMUNITY DETAIL VIEW
  // -------------------------------------------------------------------------
  if (selectedCommunity) {
    const title = locale === 'bn' && selectedCommunity.nameBn ? selectedCommunity.nameBn : selectedCommunity.name;
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedCommunity(null)}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#526077] dark:text-[#9FB3C8] hover:text-[#102A43] dark:hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" />
            {locale === 'bn' ? 'সব কমিউনিটি' : 'All Communities'}
          </button>
          <button
            type="button"
            onClick={() => handleCopyPermalink(selectedCommunity.slug)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] hover:border-[#2563EB]"
          >
            <Copy className="w-3.5 h-3.5 text-[#2563EB]" />
            /community/{selectedCommunity.slug}
          </button>
        </div>

        {/* Cover & Header Card */}
        <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl overflow-hidden">
          <div className="h-44 sm:h-56 bg-slate-200 dark:bg-[#0B192C]">
            {selectedCommunity.coverImage ? (
              <img
                src={selectedCommunity.coverImage}
                alt={selectedCommunity.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-r from-[#102A43] via-[#2563EB] to-[#12B8A6]" />
            )}
          </div>
          <div className="p-6 flex flex-col md:flex-row md:items-start justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#12B8A6]">
                <span>{selectedCommunity.category}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-[#526077] dark:text-[#9FB3C8]">
                  {selectedCommunity.visibility === 'PRIVATE' ? (
                    <Lock className="w-3 h-3" />
                  ) : (
                    <Globe className="w-3 h-3" />
                  )}
                  {selectedCommunity.visibility}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular text-[#526077] dark:text-[#9FB3C8]">
                  {selectedCommunity.memberCount} {locale === 'bn' ? 'সদস্য' : 'members'}
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-[#102A43] dark:text-white">
                {title}
              </h1>
              <p className="text-sm text-[#526077] dark:text-[#9FB3C8] leading-relaxed">
                {selectedCommunity.description}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {selectedCommunity.isAdmin && (
                <button
                  type="button"
                  onClick={() => openEditModal(selectedCommunity)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB]"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  {locale === 'bn' ? 'কমিউনিটি ও পারমালিঙ্ক এডিট' : 'Edit & Permalink'}
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleToggleJoin(selectedCommunity)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
                  selectedCommunity.isJoined
                    ? 'bg-slate-100 dark:bg-[#0B192C] text-[#102A43] dark:text-white border border-slate-200 dark:border-[#243B53]'
                    : 'bg-[#2563EB] text-white hover:bg-blue-700'
                }`}
              >
                {selectedCommunity.isJoined ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#12B8A6]" />
                    {locale === 'bn' ? 'সদস্য (Joined)' : 'Joined'}
                  </>
                ) : (
                  <>
                    <Users className="w-3.5 h-3.5" />
                    {locale === 'bn' ? 'কমিউনিটিতে যোগ দিন' : 'Join Community'}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Community Composer (for joined members) */}
        <form
          onSubmit={handlePublishCommunityPost}
          className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 space-y-3"
        >
          <div className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
            {locale === 'bn'
              ? `${title} কমিউনিটিতে আলোচনা শুরু করুন`
              : `Start a discussion in ${title}`}
          </div>
          <textarea
            rows={3}
            value={postBody}
            onChange={(e) => setPostBody(e.target.value)}
            placeholder={
              locale === 'bn'
                ? 'কমিউনিটির সদস্যদের সাথে আপনার মতামত শেয়ার করুন...'
                : 'Share an update, question, or civic insight with community members...'
            }
            className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-[#526077] dark:text-[#9FB3C8]">
              {selectedCommunity.isJoined
                ? locale === 'bn'
                  ? 'আপনি এই কমিউনিটির সদস্য'
                  : 'Visible to community members'
                : locale === 'bn'
                ? 'পোস্ট করতে কমিউনিটিতে যোগ দিন'
                : 'Join this community to participate'}
            </span>
            <button
              type="submit"
              disabled={posting || !postBody.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {posting ? 'Posting...' : locale === 'bn' ? 'পোস্ট করুন' : 'Post'}
            </button>
          </div>
        </form>

        {/* Community Posts Timeline */}
        <div className="space-y-4">
          {detailLoading ? (
            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-6 text-sm text-[#526077]">
              Loading community feed...
            </div>
          ) : communityPosts.length === 0 ? (
            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-8 text-center text-sm text-[#526077] dark:text-[#9FB3C8]">
              {locale === 'bn'
                ? 'এই কমিউনিটিতে এখনো কোনো পোস্ট নেই। প্রথম পোস্টটি আপনিই করুন!'
                : 'No posts in this community yet. Start the conversation above.'}
            </div>
          ) : (
            communityPosts.map((post) => (
              <article
                key={post.id}
                className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 space-y-2.5"
              >
                <div className="flex items-center justify-between text-xs text-[#526077] dark:text-[#9FB3C8]">
                  <button
                    type="button"
                    onClick={() => onOpenProfile(post.actorType, post.actorId)}
                    className="text-sm font-bold text-[#102A43] dark:text-white hover:text-[#2563EB]"
                  >
                    {post.actorDisplayName}
                  </button>
                  <div data-dropdown-menu="community-post" className="relative flex items-center gap-2">
                    <span
                      title={new Date(post.createdAt).toLocaleString()}
                      className="font-mono-tabular"
                    >
                      {formatRelativePostTime(post.createdAt, locale)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPostMenuId((cur) => (cur === post.id ? null : post.id))}
                      aria-label="Post options"
                      className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452]"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                    {postMenuId === post.id && (
                      <div className="absolute right-0 top-7 z-20 w-40 bg-white dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] rounded-xl shadow-lg py-1 text-xs">
                        <button
                          type="button"
                          onClick={async () => {
                            if (!isSignedIn) return onRequireSignIn();
                            setPostMenuId(null);
                            try {
                              await apiRequest(`/posts/${post.id}/hide`, {
                                method: 'POST',
                                actor: activeActor,
                                locale,
                              });
                              setCommunityPosts((prev) => prev.filter((p) => p.id !== post.id));
                              onToast(
                                locale === 'bn'
                                  ? 'পোস্টটি লুকানো হয়েছে।'
                                  : 'Post hidden from your feed.',
                              );
                            } catch (err) {
                              onToast(err instanceof Error ? err.message : 'Failed', 'error');
                            }
                          }}
                          className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#163452]"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          {locale === 'bn' ? 'পোস্ট লুকান' : 'Hide Post'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!isSignedIn) return onRequireSignIn();
                            setPostMenuId(null);
                            setReportingPost(post);
                          }}
                          className="w-full px-3 py-2 text-left flex items-center gap-2 text-amber-600 hover:bg-slate-50 dark:hover:bg-[#163452]"
                        >
                          <Flag className="w-3.5 h-3.5" />
                          {locale === 'bn' ? 'রিপোর্ট করুন' : 'Report Post'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                <ExpandablePostText text={post.body} locale={locale} />
                {post.sharedPost && (
                  <SharedPostEmbed
                    sharedPost={post.sharedPost}
                    locale={locale}
                    onOpenProfile={onOpenProfile}
                  />
                )}

                <PostActionBar
                  counts={post.reactionCounts}
                  totalFallback={post.endorsementCount}
                  myReaction={data.account?.myReactions?.[post.id]}
                  commentCount={post.commentCount}
                  shareCount={post.shareCount ?? 0}
                  giftCount={post.giftCount ?? 0}
                  giftTotalBdt={post.giftTotalBdt ?? 0}
                  locale={locale}
                  canGift={post.authorUserId !== currentUserId}
                  onReact={async (reactionType: ReactionType) => {
                    if (!isSignedIn) return onRequireSignIn();
                    try {
                      const res = await apiRequest<{ post: PostItem }>(
                        `/posts/${post.id}/react`,
                        {
                          method: 'POST',
                          body: { reactionType },
                          actor: activeActor,
                          locale,
                        },
                      );
                      setCommunityPosts((prev) =>
                        prev.map((p) => (p.id === post.id ? res.post : p)),
                      );
                      await onRefresh();
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : 'Reaction failed', 'error');
                    }
                  }}
                  onToggleComments={() =>
                    setOpenCommentsPostId((prev) => (prev === post.id ? null : post.id))
                  }
                  onShare={() => {
                    if (!isSignedIn) return onRequireSignIn();
                    setSharingPost(post);
                  }}
                  onOpenGift={() => {
                    if (!isSignedIn) return onRequireSignIn();
                    setGiftingPost(post);
                  }}
                  onViewShares={() => setViewingSharesPostId(post.id)}
                  onViewGifts={() => setViewingGiftsPostId(post.id)}
                />

                {openCommentsPostId === post.id && (
                  <PostCommentsSection
                    postId={post.id}
                    locale={locale}
                    activeActor={activeActor}
                    viewerAvatarUrl={data.account?.personalProfile?.avatarUrl}
                    isSignedIn={isSignedIn}
                    onRequireSignIn={onRequireSignIn}
                    onOpenProfile={onOpenProfile}
                    onToast={onToast}
                    onCommentCountDelta={(pid, delta) => {
                      setCommunityPosts((prev) =>
                        prev.map((p) =>
                          p.id === pid
                            ? { ...p, commentCount: Math.max(0, p.commentCount + delta) }
                            : p,
                        ),
                      );
                    }}
                    onRefresh={onRefresh}
                  />
                )}
              </article>
            ))
          )}
        </div>

        {/* Edit Community & 60-Day Permalink Modal */}
        {editOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Edit Community"
            className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
              <div className="px-6 py-4 border-b border-slate-200 dark:border-[#243B53] flex items-center justify-between">
                <h2 className="text-base font-bold text-[#102A43] dark:text-white">
                  {locale === 'bn'
                    ? 'কমিউনিটি ও পারমালিঙ্ক সেটিংস'
                    : 'Community Settings & Permalink'}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  aria-label="Close"
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleSaveEdit} className="overflow-y-auto p-6 space-y-4">
                <PermalinkEditor
                  entityLabel="Community"
                  prefix="/community/"
                  currentSlug={selectedCommunity.slug}
                  permalinkChangedAt={selectedCommunity.permalinkChangedAt ?? null}
                  locale={locale}
                  onCopyLink={() => handleCopyPermalink(selectedCommunity.slug)}
                  onSavePermalink={async (nextSlug) => {
                    await apiRequest(`/communities/${selectedCommunity.id}/permalink`, {
                      method: 'PATCH',
                      body: { permalink: nextSlug },
                      actor: activeActor,
                      locale,
                    });
                    await Promise.all([
                      openCommunityDetail(selectedCommunity.id),
                      loadCommunities(),
                      onRefresh(),
                    ]);
                    onToast(
                      locale === 'bn'
                        ? `কমিউনিটি পারমালিঙ্ক "/community/${nextSlug}" হিসেবে সেভ হয়েছে।`
                        : `Community permalink updated to "/community/${nextSlug}".`,
                    );
                  }}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                      Community Name (English)
                    </span>
                    <input
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                      Community Name (বাংলা)
                    </span>
                    <input
                      value={editNameBn}
                      onChange={(e) => setEditNameBn(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                      Category
                    </span>
                    <select
                      value={editCategory}
                      onChange={(e) => setEditCategory(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                    >
                      {COMMUNITY_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                      Visibility
                    </span>
                    <select
                      value={editVisibility}
                      onChange={(e) =>
                        setEditVisibility(e.target.value as 'PUBLIC' | 'PRIVATE')
                      }
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                    >
                      <option value="PUBLIC">Public</option>
                      <option value="PRIVATE">Private</option>
                    </select>
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                    Description
                  </span>
                  <textarea
                    rows={3}
                    required
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  />
                </label>

                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#2563EB] cursor-pointer">
                  <Camera className="w-4 h-4" />
                  <span>Change Cover Image</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handlePickImage(e, setEditCover)}
                    className="hidden"
                  />
                </label>

                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditOpen(false)}
                    className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white"
                  >
                    {savingEdit ? 'Saving...' : 'Save Details'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        <SharePostModal
          post={sharingPost}
          data={data}
          locale={locale}
          activeActor={activeActor}
          isSignedIn={isSignedIn}
          onClose={() => setSharingPost(null)}
          onRequireSignIn={onRequireSignIn}
          onShared={({ postId, shareCount }) => {
            setCommunityPosts((prev) =>
              prev.map((p) => (p.id === postId ? { ...p, shareCount } : p)),
            );
          }}
          onRefresh={onRefresh}
          onToast={onToast}
        />

        <ReportPostModal
          post={reportingPost}
          locale={locale}
          activeActor={activeActor}
          currentUserId={currentUserId}
          isSignedIn={isSignedIn}
          onClose={() => setReportingPost(null)}
          onRequireSignIn={onRequireSignIn}
          onPostHidden={(pid) =>
            setCommunityPosts((prev) => prev.filter((p) => p.id !== pid))
          }
          onRefresh={onRefresh}
          onToast={onToast}
        />

        <PostSharesModal
          postId={viewingSharesPostId}
          locale={locale}
          onClose={() => setViewingSharesPostId(null)}
          onOpenProfile={onOpenProfile}
        />

        <GiftPostModal
          post={giftingPost}
          walletBalance={data.account?.wallet?.balanceBdt ?? 0}
          currentReaction={giftingPost ? data.account?.myReactions?.[giftingPost.id] : undefined}
          locale={locale}
          activeActor={activeActor}
          isSignedIn={isSignedIn}
          onClose={() => setGiftingPost(null)}
          onRequireSignIn={onRequireSignIn}
          onOpenWallet={() => onOpenWallet?.()}
          onGifted={async ({ post: updatedPost }) => {
            setCommunityPosts((prev) =>
              prev.map((p) => (p.id === updatedPost.id ? updatedPost : p)),
            );
            await onRefresh();
          }}
          onToast={onToast}
        />

        <PostGiftsListModal
          postId={viewingGiftsPostId}
          locale={locale}
          onClose={() => setViewingGiftsPostId(null)}
        />
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // COMMUNITIES DIRECTORY VIEW
  // -------------------------------------------------------------------------
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#102A43] dark:text-white flex items-center gap-2">
            <Compass className="w-6 h-6 text-[#2563EB]" />
            {locale === 'bn' ? 'কমিউনিটিজ (Communities)' : 'Communities'}
          </h1>
          <p className="text-sm text-[#526077] dark:text-[#9FB3C8] mt-1">
            {locale === 'bn'
              ? 'বিষয়ভিত্তিক কমিউনিটিতে যোগ দিন, নতুন কমিউনিটি তৈরি করুন এবং কাস্টম পারমালিঙ্ক পরিচালনা করুন।'
              : 'Join civic & interest-based communities, collaborate on initiatives, and manage custom /community/ permalinks.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (!isSignedIn) return onRequireSignIn();
            setCreateOpen(true);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 shrink-0"
        >
          <Plus className="w-4 h-4" />
          {locale === 'bn' ? 'নতুন কমিউনিটি' : 'Create Community'}
        </button>
      </div>

      {/* Search & Filter Bar */}
      <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#526077] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              locale === 'bn'
                ? 'কমিউনিটির নাম বা ক্যাটাগরি দিয়ে খুঁজুন...'
                : 'Search communities by name, slug, or category...'
            }
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
          />
        </div>
        <div className="flex items-center gap-1 bg-[#F8FAFC] dark:bg-[#0B192C] p-1 rounded-lg border border-slate-200 dark:border-[#243B53]">
          {(
            [
              { id: 'all', en: 'All', bn: 'সব' },
              { id: 'joined', en: 'Joined', bn: 'যুক্ত আছি' },
              { id: 'managed', en: 'Managed', bn: 'পরিচালিত' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilterTab(t.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                filterTab === t.id
                  ? 'bg-white dark:bg-[#102A43] text-[#2563EB] dark:text-white shadow-xs'
                  : 'text-[#526077] dark:text-[#9FB3C8]'
              }`}
            >
              {locale === 'bn' ? t.bn : t.en}
            </button>
          ))}
        </div>
      </div>

      {/* Communities Grid */}
      {loading && communities.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-64 rounded-xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] animate-pulse"
            />
          ))}
        </div>
      ) : communities.length === 0 ? (
        <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-10 text-center text-sm text-[#526077] dark:text-[#9FB3C8]">
          {locale === 'bn' ? 'কোনো কমিউনিটি পাওয়া যায়নি।' : 'No communities match this filter.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {communities.map((c) => (
            <article
              key={c.id}
              className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl overflow-hidden flex flex-col"
            >
              <button
                type="button"
                onClick={() => void openCommunityDetail(c.id)}
                className="h-36 w-full bg-slate-100 dark:bg-[#0B192C] overflow-hidden text-left"
              >
                <img
                  src={c.coverImage || '/src/assets/images/world_civic_tech_1794686312657.jpg'}
                  alt={c.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover hover:scale-[1.02] transition-transform"
                />
              </button>
              <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-[#526077] dark:text-[#9FB3C8]">
                    <span className="font-semibold text-[#12B8A6]">{c.category}</span>
                    <span className="font-mono-tabular">{c.memberCount} members</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void openCommunityDetail(c.id)}
                    className="text-left text-base font-bold text-[#102A43] dark:text-white hover:text-[#2563EB] line-clamp-1"
                  >
                    {locale === 'bn' && c.nameBn ? c.nameBn : c.name}
                  </button>
                  <div className="text-xs font-mono-tabular text-[#526077] dark:text-[#9FB3C8]">
                    /community/{c.slug}
                  </div>
                  <p className="text-xs text-[#526077] dark:text-[#9FB3C8] line-clamp-2 leading-relaxed">
                    {c.description}
                  </p>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-[#243B53]">
                  <button
                    type="button"
                    onClick={() => void openCommunityDetail(c.id)}
                    className="flex-1 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB]"
                  >
                    {locale === 'bn' ? 'প্রবেশ করুন' : 'Open'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleJoin(c)}
                    className={`flex-1 py-2 text-xs font-semibold rounded-lg ${
                      c.isJoined
                        ? 'bg-slate-100 dark:bg-[#0B192C] text-[#102A43] dark:text-white'
                        : 'bg-[#2563EB] text-white hover:bg-blue-700'
                    }`}
                  >
                    {c.isJoined
                      ? locale === 'bn'
                        ? 'যুক্ত (Joined)'
                        : 'Joined'
                      : locale === 'bn'
                      ? 'যোগ দিন'
                      : 'Join'}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Create Community Modal */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create Community"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-[#243B53] flex items-center justify-between">
              <h2 className="text-base font-bold text-[#102A43] dark:text-white">
                {locale === 'bn' ? 'নতুন কমিউনিটি তৈরি করুন' : 'Create a New Community'}
              </h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close"
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateCommunity} className="overflow-y-auto p-6 space-y-4">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                  Community Name
                </span>
                <input
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Dhaka Urban Cyclists"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                  Bengali Name (Optional)
                </span>
                <input
                  value={newNameBn}
                  onChange={(e) => setNewNameBn(e.target.value)}
                  placeholder="যেমন: ঢাকা সাইক্লিস্ট কমিউনিটি"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                  Custom Permalink (Optional)
                </span>
                <div className="flex items-center rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] overflow-hidden">
                  <span className="px-3 py-2 text-xs font-mono-tabular text-[#526077] border-r border-slate-200 dark:border-[#243B53]">
                    /community/
                  </span>
                  <input
                    value={newSlug}
                    onChange={(e) => setNewSlug(e.target.value)}
                    placeholder={normalizePermalinkInput(newName) || 'dhaka-cyclists'}
                    className="flex-1 px-3 py-2 text-sm bg-transparent focus:outline-none"
                  />
                </div>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                    Category
                  </span>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  >
                    {COMMUNITY_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                    Visibility
                  </span>
                  <select
                    value={newVisibility}
                    onChange={(e) =>
                      setNewVisibility(e.target.value as 'PUBLIC' | 'PRIVATE')
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  >
                    <option value="PUBLIC">Public</option>
                    <option value="PRIVATE">Private</option>
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                  Description
                </span>
                <textarea
                  rows={3}
                  required
                  minLength={10}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Describe the purpose and focus of this community..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
              </label>

              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#2563EB] cursor-pointer">
                <Camera className="w-4 h-4" />
                <span>{newCover ? 'Cover Selected (Change)' : 'Upload Cover Photo'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handlePickImage(e, setNewCover)}
                  className="hidden"
                />
              </label>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white"
                >
                  {creating ? 'Creating...' : 'Create Community'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
