import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  EyeOff,
  Flag,
  Globe,
  Mail,
  MapPin,
  MoreHorizontal,
  Plus,
  Search,
  Send,
  UserPlus,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { VerifiedBadge } from './VerifiedBadge.tsx';
import { normalizePermalinkInput } from '../lib/permalink.ts';
import { formatRelativePostTime } from '../lib/time.ts';
import {
  ActiveActor,
  ActorType,
  BootstrapPayload,
  Locale,
  PageItem,
  PostItem,
  ReactionType,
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

interface PagesViewProps {
  data?: BootstrapPayload;
  locale: Locale;
  activeActor: ActiveActor | null;
  isSignedIn: boolean;
  initialPageIdOrSlug: string | null;
  onClearInitialPage: () => void;
  onRefresh: () => Promise<void>;
  onRequireSignIn: () => void;
  onOpenProfile: (actorType: ActorType, actorId: number) => void;
  onOpenWallet?: () => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

const PAGE_CATEGORIES = [
  'Community Initiative',
  'Social Enterprise',
  'Public Figure',
  'Media & News',
  'Education & Research',
  'Local Brand',
  'Nonprofit',
];

export function PagesView({
  data,
  locale,
  activeActor,
  isSignedIn,
  initialPageIdOrSlug,
  onClearInitialPage,
  onRefresh,
  onRequireSignIn,
  onOpenProfile,
  onOpenWallet,
  onToast,
}: PagesViewProps) {
  const [pagesList, setPagesList] = useState<PageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'following' | 'mine'>('all');

  // Detail state
  const [selectedPage, setSelectedPage] = useState<PageItem | null>(null);
  const [pagePosts, setPagePosts] = useState<PostItem[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  // Create Page modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState(PAGE_CATEGORIES[0]);
  const [newSlug, setNewSlug] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newLocation, setNewLocation] = useState('Dhaka, Bangladesh');
  const [newWebsite, setNewWebsite] = useState('');
  const [newContactEmail, setNewContactEmail] = useState('');
  const [newAvatarUrl, setNewAvatarUrl] = useState('');
  const [newCoverUrl, setNewCoverUrl] = useState('');
  const [creating, setCreating] = useState(false);

  // Edit Page modal
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editWebsite, setEditWebsite] = useState('');
  const [editContactEmail, setEditContactEmail] = useState('');
  const [editAvatarUrl, setEditAvatarUrl] = useState('');
  const [editCoverUrl, setEditCoverUrl] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Page Post Composer (Owner only) & Interactions
  const [postBody, setPostBody] = useState('');
  const [posting, setPosting] = useState(false);
  const [openCommentsPostId, setOpenCommentsPostId] = useState<number | null>(null);
  const [postMenuId, setPostMenuId] = useState<number | null>(null);

  useEffect(() => {
    if (postMenuId === null) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (!el?.closest('[data-dropdown-menu="page-post"]')) {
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

  const loadPages = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (filterTab !== 'all') params.set('filter', filterTab);
      const list = await apiRequest<PageItem[]>(`/pages?${params.toString()}`, {
        actor: activeActor,
        locale,
      });
      setPagesList(list);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load pages', 'error');
    } finally {
      setLoading(false);
    }
  }, [searchQuery, filterTab, activeActor, locale, onToast]);

  const openPageDetail = useCallback(
    async (idOrSlug: number | string) => {
      setDetailLoading(true);
      try {
        const res = await apiRequest<{ page: PageItem; posts: PostItem[] }>(
          `/pages/${encodeURIComponent(String(idOrSlug))}`,
          { actor: activeActor, locale },
        );
        setSelectedPage(res.page);
        setPagePosts(res.posts);
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Page not found', 'error');
      } finally {
        setDetailLoading(false);
      }
    },
    [activeActor, locale, onToast],
  );

  useEffect(() => {
    void loadPages();
  }, [loadPages]);

  useEffect(() => {
    if (initialPageIdOrSlug) {
      void openPageDetail(initialPageIdOrSlug);
      onClearInitialPage();
    }
  }, [initialPageIdOrSlug, openPageDetail, onClearInitialPage]);

  const handleToggleFollow = async (page: PageItem) => {
    if (!isSignedIn) return onRequireSignIn();
    try {
      const res = await apiRequest<{ isFollowing: boolean }>(`/pages/${page.id}/follow`, {
        method: 'POST',
        actor: activeActor,
        locale,
      });
      await loadPages();
      if (selectedPage?.id === page.id) {
        await openPageDetail(page.id);
      }
      onToast(
        res.isFollowing
          ? locale === 'bn'
            ? `${page.name} পেজটি ফলো করেছেন।`
            : `Following ${page.name}.`
          : locale === 'bn'
          ? `${page.name} আনফলো করেছেন।`
          : `Unfollowed ${page.name}.`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update follow status', 'error');
    }
  };

  const handleCreatePage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) return onRequireSignIn();
    setCreating(true);
    try {
      const created = await apiRequest<PageItem>('/pages', {
        method: 'POST',
        body: {
          name: newName,
          category: newCategory,
          slug: newSlug ? normalizePermalinkInput(newSlug) : undefined,
          description: newDescription,
          location: newLocation,
          website: newWebsite,
          contactEmail: newContactEmail,
          avatarUrl: newAvatarUrl || undefined,
          coverUrl: newCoverUrl || undefined,
        },
        actor: activeActor,
        locale,
      });
      setCreateOpen(false);
      setNewName('');
      setNewSlug('');
      setNewDescription('');
      setNewWebsite('');
      setNewContactEmail('');
      setNewAvatarUrl('');
      setNewCoverUrl('');
      await loadPages();
      await openPageDetail(created.id);
      onToast(
        locale === 'bn'
          ? `পেজ "${created.name}" তৈরি হয়েছে।`
          : `Page "${created.name}" created.`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create page', 'error');
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (page: PageItem) => {
    setEditName(page.name);
    setEditCategory(page.category);
    setEditDescription(page.description);
    setEditLocation(page.location);
    setEditWebsite(page.website);
    setEditContactEmail(page.contactEmail);
    setEditAvatarUrl(page.avatarUrl);
    setEditCoverUrl(page.coverUrl);
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPage) return;
    setSavingEdit(true);
    try {
      await apiRequest(`/pages/${selectedPage.id}`, {
        method: 'PATCH',
        body: {
          name: editName,
          category: editCategory,
          description: editDescription,
          location: editLocation,
          website: editWebsite,
          contactEmail: editContactEmail,
          avatarUrl: editAvatarUrl,
          coverUrl: editCoverUrl,
        },
        actor: activeActor,
        locale,
      });
      setEditOpen(false);
      await Promise.all([openPageDetail(selectedPage.id), loadPages()]);
      onToast(locale === 'bn' ? 'পেজের তথ্য আপডেট হয়েছে।' : 'Page updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update page', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handlePublishPagePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) return onRequireSignIn();
    if (!selectedPage || !postBody.trim()) return;
    setPosting(true);
    try {
      await apiRequest(`/pages/${selectedPage.id}/posts`, {
        method: 'POST',
        body: {
          body: postBody.trim(),
          sourceLocale: locale,
        },
        actor: activeActor,
        locale,
      });
      setPostBody('');
      await Promise.all([openPageDetail(selectedPage.id), onRefresh()]);
      onToast(locale === 'bn' ? 'পেজে পোস্ট প্রকাশিত হয়েছে।' : 'Published update to Page.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to publish page update', 'error');
    } finally {
      setPosting(false);
    }
  };

  const handleCopyPermalink = (slug: string) => {
    const url = `${window.location.origin}/page/${slug}`;
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(url);
    }
    onToast(locale === 'bn' ? `পারমালিঙ্ক কপি হয়েছে: /page/${slug}` : `Copied link: /page/${slug}`);
  };

  const handlePickImage = async (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (val: string) => void,
    maxDim: number,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressProfileImage(file, maxDim);
      setter(dataUrl);
    } catch {
      onToast('Could not process selected image.', 'error');
    }
    e.target.value = '';
  };

  // -------------------------------------------------------------------------
  // PAGE DETAIL VIEW
  // -------------------------------------------------------------------------
  if (selectedPage) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedPage(null)}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#526077] dark:text-[#9FB3C8] hover:text-[#102A43] dark:hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" />
            {locale === 'bn' ? 'সব পেজ' : 'All Pages'}
          </button>
          <button
            type="button"
            onClick={() => handleCopyPermalink(selectedPage.slug)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] hover:border-[#2563EB]"
          >
            <Copy className="w-3.5 h-3.5 text-[#2563EB]" />
            /page/{selectedPage.slug}
          </button>
        </div>

        {/* Cover & Avatar Header */}
        <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl overflow-hidden">
          <div className="h-44 sm:h-56 bg-slate-200 dark:bg-[#0B192C]">
            {selectedPage.coverUrl ? (
              <img
                src={selectedPage.coverUrl}
                alt={selectedPage.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-r from-[#102A43] via-[#1D4ED8] to-[#12B8A6]" />
            )}
          </div>
          <div className="px-6 pb-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 -mt-10 sm:-mt-12 relative z-10">
              <div className="flex flex-col sm:flex-row sm:items-end gap-4">
                <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full ring-4 ring-white dark:ring-[#102A43] bg-[#102A43] text-white flex items-center justify-center text-3xl font-extrabold overflow-hidden shrink-0 shadow-md">
                  {selectedPage.avatarUrl ? (
                    <img
                      src={selectedPage.avatarUrl}
                      alt={selectedPage.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    selectedPage.name.charAt(0).toUpperCase()
                  )}
                </div>
                <div className="space-y-1 pb-1">
                  <div className="flex items-center gap-2">
                    <h1 className="text-2xl sm:text-3xl font-extrabold text-[#102A43] dark:text-white">
                      {selectedPage.name}
                    </h1>
                    {selectedPage.verified && (
                      <VerifiedBadge size="md" locale={locale} />
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#526077] dark:text-[#9FB3C8]">
                    <span className="font-semibold text-[#12B8A6]">{selectedPage.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">/page/{selectedPage.slug}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular font-semibold text-[#102A43] dark:text-slate-200">
                      {selectedPage.followerCount} {locale === 'bn' ? 'অনুসারী' : 'followers'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedPage.isOwner && (
                  <button
                    type="button"
                    onClick={() => openEditModal(selectedPage)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB]"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    {locale === 'bn' ? 'পেজ ও পারমালিঙ্ক এডিট' : 'Edit & Permalink'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleToggleFollow(selectedPage)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
                    selectedPage.isFollowing
                      ? 'bg-slate-100 dark:bg-[#0B192C] text-[#102A43] dark:text-white border border-slate-200 dark:border-[#243B53]'
                      : 'bg-[#2563EB] text-white hover:bg-blue-700'
                  }`}
                >
                  {selectedPage.isFollowing ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#12B8A6]" />
                      {locale === 'bn' ? 'অনুসরণ করছেন' : 'Following'}
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-3.5 h-3.5" />
                      {locale === 'bn' ? 'ফলো করুন' : 'Follow Page'}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Two-Column Page Body: About Left + Timeline Right */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <aside className="lg:col-span-4 bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-[#102A43] dark:text-white">
              {locale === 'bn' ? 'পেজ সম্পর্কে' : 'About Page'}
            </h2>
            <p className="text-xs text-[#526077] dark:text-[#9FB3C8] leading-relaxed">
              {selectedPage.description || 'No description provided yet.'}
            </p>
            <div className="space-y-2.5 text-xs text-[#526077] dark:text-[#9FB3C8] pt-2 border-t border-slate-100 dark:border-[#243B53]">
              {selectedPage.location && (
                <div className="flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5 text-[#12B8A6] shrink-0" />
                  <span>{selectedPage.location}</span>
                </div>
              )}
              {selectedPage.website && (
                <a
                  href={selectedPage.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 text-[#2563EB] hover:underline truncate"
                >
                  <Globe className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{selectedPage.website}</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
              )}
              {selectedPage.contactEmail && (
                <div className="flex items-center gap-2">
                  <Mail className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                  <span className="truncate">{selectedPage.contactEmail}</span>
                </div>
              )}
            </div>
          </aside>

          <div className="lg:col-span-8 space-y-4">
            {selectedPage.isOwner && (
              <form
                onSubmit={handlePublishPagePost}
                className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 space-y-3"
              >
                <div className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn'
                    ? `${selectedPage.name} পেজ হিসেবে পোস্ট করুন`
                    : `Publish an update as ${selectedPage.name}`}
                </div>
                <textarea
                  rows={3}
                  value={postBody}
                  onChange={(e) => setPostBody(e.target.value)}
                  placeholder={
                    locale === 'bn'
                      ? 'আপনার পেজের অনুসারীদের জন্য নতুন আপডেট লিখুন...'
                      : 'Share an announcement, milestone, or story with your page followers...'
                  }
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={posting || !postBody.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {posting ? 'Publishing...' : locale === 'bn' ? 'পোস্ট প্রকাশ' : 'Publish Update'}
                  </button>
                </div>
              </form>
            )}

            {detailLoading ? (
              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-6 text-sm text-[#526077]">
                Loading page timeline...
              </div>
            ) : pagePosts.length === 0 ? (
              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-8 text-center text-sm text-[#526077] dark:text-[#9FB3C8]">
                {locale === 'bn'
                  ? 'এই পেজে এখনো কোনো আপডেট প্রকাশিত হয়নি।'
                  : 'No updates published on this page yet.'}
              </div>
            ) : (
              pagePosts.map((post) => (
                <article
                  key={post.id}
                  className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 space-y-2.5"
                >
                  <div className="flex items-center justify-between text-xs text-[#526077] dark:text-[#9FB3C8]">
                    <span className="text-sm font-bold text-[#102A43] dark:text-white">
                      {post.actorDisplayName}
                    </span>
                    <div data-dropdown-menu="page-post" className="relative flex items-center gap-2">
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
                                setPagePosts((prev) => prev.filter((p) => p.id !== post.id));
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
                    myReaction={data?.account?.myReactions?.[post.id]}
                    commentCount={post.commentCount}
                    shareCount={post.shareCount ?? 0}
                    giftCount={post.giftCount ?? 0}
                    giftTotalBdt={post.giftTotalBdt ?? 0}
                    locale={locale}
                    canGift={post.authorUserId !== data?.account?.user.id}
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
                        setPagePosts((prev) =>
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
                      viewerAvatarUrl={data?.account?.personalProfile?.avatarUrl}
                      isSignedIn={isSignedIn}
                      onRequireSignIn={onRequireSignIn}
                      onOpenProfile={onOpenProfile}
                      onToast={onToast}
                      onCommentCountDelta={(pid, delta) => {
                        setPagePosts((prev) =>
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
        </div>

        {/* Edit Page & 60-Day Permalink Modal */}
        {editOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Edit Page"
            className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
              <div className="px-6 py-4 border-b border-slate-200 dark:border-[#243B53] flex items-center justify-between">
                <h2 className="text-base font-bold text-[#102A43] dark:text-white">
                  {locale === 'bn'
                    ? 'পেজ ও পারমালিঙ্ক সেটিংস'
                    : 'Page Settings & Permalink'}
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
                  entityLabel="Page"
                  prefix="/page/"
                  currentSlug={selectedPage.slug}
                  permalinkChangedAt={selectedPage.permalinkChangedAt ?? null}
                  locale={locale}
                  onCopyLink={() => handleCopyPermalink(selectedPage.slug)}
                  onSavePermalink={async (nextSlug) => {
                    await apiRequest(`/pages/${selectedPage.id}/permalink`, {
                      method: 'PATCH',
                      body: { permalink: nextSlug },
                      actor: activeActor,
                      locale,
                    });
                    await Promise.all([openPageDetail(selectedPage.id), loadPages()]);
                    onToast(
                      locale === 'bn'
                        ? `পেজ পারমালিঙ্ক "/page/${nextSlug}" হিসেবে সেভ হয়েছে।`
                        : `Page permalink updated to "/page/${nextSlug}".`,
                    );
                  }}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                      Page Name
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
                      Category
                    </span>
                    <select
                      value={editCategory}
                      onChange={(e) => setEditCategory(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                    >
                      {PAGE_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                    Description
                  </span>
                  <textarea
                    rows={3}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                      Location
                    </span>
                    <input
                      value={editLocation}
                      onChange={(e) => setEditLocation(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                      Website
                    </span>
                    <input
                      value={editWebsite}
                      onChange={(e) => setEditWebsite(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                      Contact Email
                    </span>
                    <input
                      value={editContactEmail}
                      onChange={(e) => setEditContactEmail(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] cursor-pointer">
                    <Camera className="w-4 h-4" />
                    <span>Change Avatar</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handlePickImage(e, setEditAvatarUrl, 512)}
                      className="hidden"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] cursor-pointer">
                    <Camera className="w-4 h-4" />
                    <span>Change Cover</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handlePickImage(e, setEditCoverUrl, 1280)}
                      className="hidden"
                    />
                  </label>
                </div>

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
                    {savingEdit ? 'Saving...' : 'Save Page'}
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
            setPagePosts((prev) =>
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
          currentUserId={data?.account?.user.id ?? null}
          isSignedIn={isSignedIn}
          onClose={() => setReportingPost(null)}
          onRequireSignIn={onRequireSignIn}
          onPostHidden={(pid) => setPagePosts((prev) => prev.filter((p) => p.id !== pid))}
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
          walletBalance={data?.account?.wallet?.balanceBdt ?? 0}
          currentReaction={giftingPost ? data?.account?.myReactions?.[giftingPost.id] : undefined}
          locale={locale}
          activeActor={activeActor}
          isSignedIn={isSignedIn}
          onClose={() => setGiftingPost(null)}
          onRequireSignIn={onRequireSignIn}
          onOpenWallet={() => onOpenWallet?.()}
          onGifted={async ({ post: updatedPost }) => {
            setPagePosts((prev) =>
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
  // PAGES DIRECTORY VIEW
  // -------------------------------------------------------------------------
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#102A43] dark:text-white flex items-center gap-2">
            <Flag className="w-6 h-6 text-[#2563EB]" />
            {locale === 'bn' ? 'পেজসমূহ (Pages)' : 'Pages'}
          </h1>
          <p className="text-sm text-[#526077] dark:text-[#9FB3C8] mt-1">
            {locale === 'bn'
              ? 'উদ্যোগ, সংস্থা ও পাবলিক ফিগারদের পেজ তৈরি করুন, অনুসরণ করুন এবং কাস্টম পারমালিঙ্ক পরিচালনা করুন।'
              : 'Discover and follow public initiatives, organizations, and brands with customizable /page/ permalinks.'}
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
          {locale === 'bn' ? 'নতুন পেজ' : 'Create Page'}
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
                ? 'পেজের নাম, ক্যাটাগরি বা পারমালিঙ্ক দিয়ে খুঁজুন...'
                : 'Search pages by name, category, or permalink...'
            }
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
          />
        </div>
        <div className="flex items-center gap-1 bg-[#F8FAFC] dark:bg-[#0B192C] p-1 rounded-lg border border-slate-200 dark:border-[#243B53]">
          {(
            [
              { id: 'all', en: 'All Pages', bn: 'সব পেজ' },
              { id: 'following', en: 'Following', bn: 'অনুসরণকৃত' },
              { id: 'mine', en: 'My Pages', bn: 'আমার পেজ' },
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

      {/* Pages Grid */}
      {loading && pagesList.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-64 rounded-xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] animate-pulse"
            />
          ))}
        </div>
      ) : pagesList.length === 0 ? (
        <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-10 text-center text-sm text-[#526077] dark:text-[#9FB3C8]">
          {locale === 'bn' ? 'কোনো পেজ পাওয়া যায়নি।' : 'No pages found.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {pagesList.map((page) => (
            <article
              key={page.id}
              className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl overflow-hidden flex flex-col"
            >
              <button
                type="button"
                onClick={() => void openPageDetail(page.id)}
                className="h-28 w-full bg-slate-100 dark:bg-[#0B192C] overflow-hidden relative text-left"
              >
                {page.coverUrl ? (
                  <img
                    src={page.coverUrl}
                    alt={page.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-r from-[#102A43] to-[#2563EB]" />
                )}
              </button>
              <div className="px-5 pb-5 flex-1 flex flex-col justify-between space-y-4">
                <div>
                  <div className="flex items-end gap-3 -mt-7 relative z-10 mb-2">
                    <div className="w-14 h-14 rounded-full ring-2 ring-white dark:ring-[#102A43] bg-[#102A43] text-white font-bold flex items-center justify-center overflow-hidden shrink-0">
                      {page.avatarUrl ? (
                        <img
                          src={page.avatarUrl}
                          alt={page.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        page.name.charAt(0).toUpperCase()
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void openPageDetail(page.id)}
                      className="text-left text-base font-bold text-[#102A43] dark:text-white hover:text-[#2563EB] truncate"
                    >
                      {page.name}
                    </button>
                    {page.verified && (
                      <VerifiedBadge size="sm" locale={locale} />
                    )}
                  </div>
                  <div className="text-xs text-[#12B8A6] font-semibold mt-0.5">
                    {page.category}
                  </div>
                  <div className="text-xs font-mono-tabular text-[#526077] dark:text-[#9FB3C8] mt-0.5">
                    /page/{page.slug} · {page.followerCount}{' '}
                    {locale === 'bn' ? 'অনুসারী' : 'followers'}
                  </div>
                  <p className="text-xs text-[#526077] dark:text-[#9FB3C8] mt-2 line-clamp-2 leading-relaxed">
                    {page.description}
                  </p>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-[#243B53]">
                  <button
                    type="button"
                    onClick={() => void openPageDetail(page.id)}
                    className="flex-1 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB]"
                  >
                    {locale === 'bn' ? 'পেজ দেখুন' : 'View Page'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleFollow(page)}
                    className={`flex-1 py-2 text-xs font-semibold rounded-lg ${
                      page.isFollowing
                        ? 'bg-slate-100 dark:bg-[#0B192C] text-[#102A43] dark:text-white'
                        : 'bg-[#2563EB] text-white hover:bg-blue-700'
                    }`}
                  >
                    {page.isFollowing
                      ? locale === 'bn'
                        ? 'অনুসরণকৃত'
                        : 'Following'
                      : locale === 'bn'
                      ? 'ফলো'
                      : 'Follow'}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Create Page Modal */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create Page"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-[#243B53] flex items-center justify-between">
              <h2 className="text-base font-bold text-[#102A43] dark:text-white">
                {locale === 'bn' ? 'নতুন পেজ তৈরি করুন' : 'Create a SOMAJ Page'}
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
            <form onSubmit={handleCreatePage} className="overflow-y-auto p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                    Page Name
                  </span>
                  <input
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. Bengal Clean Energy"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                    Category
                  </span>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  >
                    {PAGE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                  Custom Permalink (Optional)
                </span>
                <div className="flex items-center rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] overflow-hidden">
                  <span className="px-3 py-2 text-xs font-mono-tabular text-[#526077] border-r border-slate-200 dark:border-[#243B53]">
                    /page/
                  </span>
                  <input
                    value={newSlug}
                    onChange={(e) => setNewSlug(e.target.value)}
                    placeholder={normalizePermalinkInput(newName) || 'bengal-clean-energy'}
                    className="flex-1 px-3 py-2 text-sm bg-transparent focus:outline-none"
                  />
                </div>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                  Description
                </span>
                <textarea
                  rows={3}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Tell people what your Page does..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                    Location
                  </span>
                  <input
                    value={newLocation}
                    onChange={(e) => setNewLocation(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                    Website
                  </span>
                  <input
                    value={newWebsite}
                    onChange={(e) => setNewWebsite(e.target.value)}
                    placeholder="https://..."
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                    Contact Email
                  </span>
                  <input
                    value={newContactEmail}
                    onChange={(e) => setNewContactEmail(e.target.value)}
                    placeholder="team@..."
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] cursor-pointer">
                  <Camera className="w-4 h-4" />
                  <span>{newAvatarUrl ? 'Avatar Selected' : 'Upload Page Avatar'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handlePickImage(e, setNewAvatarUrl, 512)}
                    className="hidden"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] cursor-pointer">
                  <Camera className="w-4 h-4" />
                  <span>{newCoverUrl ? 'Cover Selected' : 'Upload Cover Photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handlePickImage(e, setNewCoverUrl, 1280)}
                    className="hidden"
                  />
                </label>
              </div>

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
                  {creating ? 'Creating...' : 'Create Page'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
