import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Ban,
  Bookmark,
  Briefcase,
  Camera,
  Check,
  ChevronDown,
  Copy,
  Edit3,
  ExternalLink,
  EyeOff,
  Flag,
  Globe,
  Globe2,
  GraduationCap,
  ImagePlus,
  Link2,
  Lock,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Pin,
  Plus,
  Share2,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Video,
  VolumeX,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatRelativePostTime } from '../lib/time.ts';
import {
  ActiveActor,
  ActorType,
  BootstrapPayload,
  Locale,
  PostItem,
  ProfileViewBundle,
  ReactionType,
} from '../types/somaj.ts';
import { ExpandablePostText } from './ExpandablePostText.tsx';
import { GiftPostModal, PostGiftsListModal } from './GiftPostModal.tsx';
import { PostCommentsSection } from './PostCommentsSection.tsx';
import { PostActionBar } from './PostReactions.tsx';
import { PostSharesModal } from './PostSharesModal.tsx';
import { ProfileAboutTab } from './ProfileAboutTab.tsx';
import { compressProfileImage, ProfileEditModal } from './ProfileEditModal.tsx';
import { ReportPostModal } from './ReportPostModal.tsx';
import { SharedPostEmbed } from './SharedPostEmbed.tsx';
import { SharePostModal } from './SharePostModal.tsx';
import { VerifiedBadge } from './VerifiedBadge.tsx';

interface ProfileViewProps {
  data: BootstrapPayload;
  locale: Locale;
  activeActor: ActiveActor | null;
  currentUserId: number | null;
  isSignedIn: boolean;
  targetProfile: { actorType: ActorType; actorId: number } | null;
  onSelectTargetProfile: (target: { actorType: ActorType; actorId: number }) => void;
  onNavigate: (
    view:
      | 'feed'
      | 'problems'
      | 'messenger'
      | 'marketplace'
      | 'pages'
      | 'communities',
  ) => void;
  onMessageUser?: (targetUserId: number) => void;
  onOpenWallet?: () => void;
  onOpenVerification?: () => void;
  onRefreshBootstrap: () => Promise<void>;
  onRequireSignIn: () => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

type ProfileTabId =
  | 'posts'
  | 'about'
  | 'photos'
  | 'videos'
  | 'connections'
  | 'followers'
  | 'following'
  | 'saved'
  | 'problems_link';

export function ProfileView({
  data,
  locale,
  activeActor,
  currentUserId,
  isSignedIn,
  targetProfile,
  onSelectTargetProfile,
  onNavigate,
  onMessageUser,
  onOpenWallet,
  onOpenVerification,
  onRefreshBootstrap,
  onRequireSignIn,
  onToast,
}: ProfileViewProps) {
  const coverUploadRef = useRef<HTMLInputElement | null>(null);
  const avatarUploadRef = useRef<HTMLInputElement | null>(null);
  const postPhotoRef = useRef<HTMLInputElement | null>(null);

  const [bundle, setBundle] = useState<ProfileViewBundle | null>(null);
  const [timelinePosts, setTimelinePosts] = useState<PostItem[]>([]);
  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [activeTab, setActiveTab] = useState<ProfileTabId>('posts');
  const [moreTabMenuOpen, setMoreTabMenuOpen] = useState(false);
  const [moreHeaderMenuOpen, setMoreHeaderMenuOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);

  // Cover reposition mode
  const [repositionMode, setRepositionMode] = useState(false);
  const [draftCoverY, setDraftCoverY] = useState(50);

  // Timeline Composer (Normal posts only)
  const [postBody, setPostBody] = useState('');
  const [postVisibility, setPostVisibility] = useState<'PUBLIC' | 'CONNECTIONS' | 'WORLD_ONLY'>(
    'PUBLIC',
  );
  const [postMedia, setPostMedia] = useState<string[]>([]);
  const [postLocation, setPostLocation] = useState('');
  const [posting, setPosting] = useState(false);

  // Timeline Post Interactions
  const [savedPostIds, setSavedPostIds] = useState<Set<number>>(
    () => new Set(data.account?.savedPostIds ?? []),
  );
  const [translatedPosts, setTranslatedPosts] = useState<Record<number, string>>({});
  const [openCommentsPostId, setOpenCommentsPostId] = useState<number | null>(null);
  const [editingPostId, setEditingPostId] = useState<number | null>(null);
  const [editPostBody, setEditPostBody] = useState('');
  const [postMenuId, setPostMenuId] = useState<number | null>(null);

  useEffect(() => {
    if (!moreTabMenuOpen && !moreHeaderMenuOpen && postMenuId === null) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (moreHeaderMenuOpen && !el?.closest('[data-dropdown-menu="profile-header"]')) {
        setMoreHeaderMenuOpen(false);
      }
      if (moreTabMenuOpen && !el?.closest('[data-dropdown-menu="profile-tabs"]')) {
        setMoreTabMenuOpen(false);
      }
      if (postMenuId !== null && !el?.closest('[data-dropdown-menu="profile-post"]')) {
        setPostMenuId(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreHeaderMenuOpen(false);
        setMoreTabMenuOpen(false);
        setPostMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [moreTabMenuOpen, moreHeaderMenuOpen, postMenuId]);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [avatarDraftUrl, setAvatarDraftUrl] = useState<string | null>(null);
  const [avatarDraftCaption, setAvatarDraftCaption] = useState('');
  const [avatarDraftSharePost, setAvatarDraftSharePost] = useState(true);
  const [savingAvatarDraft, setSavingAvatarDraft] = useState(false);
  const [sharingPost, setSharingPost] = useState<PostItem | null>(null);
  const [reportingPost, setReportingPost] = useState<PostItem | null>(null);
  const [viewingSharesPostId, setViewingSharesPostId] = useState<number | null>(null);
  const [giftingPost, setGiftingPost] = useState<PostItem | null>(null);
  const [viewingGiftsPostId, setViewingGiftsPostId] = useState<number | null>(null);

  useEffect(() => {
    setSavedPostIds(new Set(data.account?.savedPostIds ?? []));
  }, [data.account?.savedPostIds]);

  const resolvedTarget = React.useMemo<{ actorType: ActorType; actorId: number }>(() => {
    if (targetProfile) return targetProfile;
    if (data.account?.personalProfile) {
      return { actorType: 'PERSONAL', actorId: data.account.personalProfile.id };
    }
    if (activeActor) return { actorType: 'PERSONAL', actorId: activeActor.actorId };
    return { actorType: 'PERSONAL', actorId: 1 };
  }, [targetProfile, activeActor, data.account?.personalProfile]);

  const loadProfileBundle = useCallback(async () => {
    setLoading(true);
    try {
      const view = await apiRequest<ProfileViewBundle>(
        `/profiles/view/${resolvedTarget.actorType}/${resolvedTarget.actorId}?offset=0&limit=6`,
        { actor: activeActor, locale },
      );
      setBundle(view);
      setTimelinePosts(view.timelinePosts);
      setHasMorePosts(view.hasMorePosts);
      setDraftCoverY(view.coverPositionY ?? 50);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load profile', 'error');
    } finally {
      setLoading(false);
    }
  }, [resolvedTarget.actorType, resolvedTarget.actorId, activeActor, locale, onToast]);

  useEffect(() => {
    setActiveTab('posts');
    setMoreTabMenuOpen(false);
    setMoreHeaderMenuOpen(false);
    setRepositionMode(false);
    void loadProfileBundle();
  }, [resolvedTarget.actorType, resolvedTarget.actorId, currentUserId]);

  const refreshAll = async () => {
    await Promise.all([loadProfileBundle(), onRefreshBootstrap()]);
  };

  const handleLoadMorePosts = async () => {
    if (!bundle || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await apiRequest<ProfileViewBundle>(
        `/profiles/view/${bundle.actorType}/${bundle.actorId}?offset=${timelinePosts.length}&limit=6`,
        { actor: activeActor, locale },
      );
      setTimelinePosts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...next.timelinePosts.filter((p) => !seen.has(p.id))];
      });
      setHasMorePosts(next.hasMorePosts);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load older posts', 'error');
    } finally {
      setLoadingMore(false);
    }
  };

  // Helper to update cover/avatar/reposition preserving required schema fields
  const patchMediaOrPosition = async (patch: {
    coverUrl?: string;
    avatarUrl?: string;
    coverPositionY?: number;
    shareAvatarPost?: boolean;
    avatarCaption?: string;
  }) => {
    if (!bundle) return;
    try {
      const p = bundle.personalAbout;
      await apiRequest('/profiles/personal', {
        method: 'PATCH',
        body: {
          displayName: p?.displayName ?? bundle.displayName,
          bio: p?.bio ?? bundle.bioOrDescription,
          location: p?.location ?? bundle.location,
          privacyLevel: p?.privacyLevel ?? bundle.privacyLevel,
          interests: p?.interests ?? bundle.skillsOrInterests,
          ...patch,
        },
        actor: activeActor,
        locale,
      });
      await refreshAll();
      onToast(
        patch.avatarUrl && patch.shareAvatarPost !== false
          ? locale === 'bn'
            ? 'প্রোফাইল ছবি আপডেট ও প্রোফাইলে পোস্ট করা হয়েছে।'
            : 'Profile picture updated and posted to your timeline.'
          : locale === 'bn'
          ? 'প্রোফাইল ছবি আপডেট হয়েছে।'
          : 'Profile media updated.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update profile media', 'error');
    }
  };

  const handleHeaderImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'cover' | 'avatar',
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressProfileImage(file, kind === 'avatar' ? 512 : 1280);
      if (kind === 'avatar') {
        setAvatarDraftUrl(dataUrl);
        setAvatarDraftCaption('');
        setAvatarDraftSharePost(true);
      } else {
        await patchMediaOrPosition({ coverUrl: dataUrl });
      }
    } catch {
      onToast('Could not process selected image.', 'error');
    }
    e.target.value = '';
  };

  const handleSaveAvatarDraft = async () => {
    if (!avatarDraftUrl) return;
    setSavingAvatarDraft(true);
    try {
      await patchMediaOrPosition({
        avatarUrl: avatarDraftUrl,
        shareAvatarPost: avatarDraftSharePost,
        avatarCaption: avatarDraftCaption,
      });
      setAvatarDraftUrl(null);
      setAvatarDraftCaption('');
    } finally {
      setSavingAvatarDraft(false);
    }
  };

  const handleToggleFollow = async () => {
    if (!isSignedIn) return onRequireSignIn();
    if (!bundle) return;
    try {
      const res = await apiRequest<{ isFollowing: boolean }>('/profiles/follow', {
        method: 'POST',
        body: { targetActorType: bundle.actorType, targetActorId: bundle.actorId },
        actor: activeActor,
        locale,
      });
      await refreshAll();
      onToast(res.isFollowing ? `Following ${bundle.displayName}` : `Unfollowed ${bundle.displayName}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Follow action failed', 'error');
    }
  };

  const handleToggleConnect = async () => {
    if (!isSignedIn) return onRequireSignIn();
    if (!bundle) return;
    try {
      const res = await apiRequest<{ status: string }>('/profiles/connect', {
        method: 'POST',
        body: {
          targetUserId: bundle.ownerUserId,
          action: bundle.viewer.connectionStatus === 'PENDING_RECEIVED' ? 'ACCEPT' : 'TOGGLE',
        },
        actor: activeActor,
        locale,
      });
      await loadProfileBundle();
      onToast(
        res.status === 'CONNECTED'
          ? `Connected with ${bundle.displayName}`
          : 'Connection removed.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Connection action failed', 'error');
    }
  };

  const handleSafetyToggle = async (relationType: 'BLOCKED' | 'MUTED' | 'RESTRICTED') => {
    if (!isSignedIn) return onRequireSignIn();
    if (!bundle) return;
    setMoreHeaderMenuOpen(false);
    try {
      const res = await apiRequest<{ active: boolean; relationType: string }>('/profiles/safety', {
        method: 'POST',
        body: { targetUserId: bundle.ownerUserId, relationType },
        actor: activeActor,
        locale,
      });
      await refreshAll();
      onToast(
        res.active
          ? `${relationType.toLowerCase()} applied to ${bundle.displayName}`
          : `${relationType.toLowerCase()} removed for ${bundle.displayName}`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Safety control update failed', 'error');
    }
  };

  const handleCopyLink = async () => {
    if (!bundle) return;
    const shareUrl = `${window.location.origin}/@${bundle.handleOrSlug}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      onToast(
        locale === 'bn'
          ? `প্রোফাইল লিংক কপি হয়েছে: /@${bundle.handleOrSlug}`
          : 'Profile link copied to clipboard.',
      );
    } catch {
      onToast(`Profile link: ${shareUrl}`);
    }
    setMoreHeaderMenuOpen(false);
  };

  const handlePublishTimelinePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) return onRequireSignIn();
    if (!bundle) return;
    if (!postBody.trim() && postMedia.length === 0 && !postLocation.trim()) {
      return onToast('Write something or attach a photo to post.', 'error');
    }
    setPosting(true);
    try {
      const publishingActor: ActiveActor = {
        actorType: bundle.actorType,
        actorId: bundle.actorId,
        displayName: bundle.displayName,
        subtitle: bundle.subtitle,
      };
      await apiRequest('/posts', {
        method: 'POST',
        body: {
          postType: 'normal',
          normalFormat: postMedia.length > 0 ? 'photo' : postLocation.trim() ? 'checkin' : 'status',
          sourceLocale: locale,
          body: postBody,
          mediaUrls: postMedia,
          checkinLocation: postLocation,
          visibility: postVisibility,
        },
        actor: publishingActor,
        locale,
      });
      setPostBody('');
      setPostMedia([]);
      setPostLocation('');
      await refreshAll();
      onToast(`Posted as ${bundle.displayName}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to publish post', 'error');
    } finally {
      setPosting(false);
    }
  };

  const handlePostPhotoFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, 4 - postMedia.length);
    if (files.length === 0) return;
    try {
      const compressed = await Promise.all(files.map((f) => compressProfileImage(f, 1200)));
      setPostMedia((prev) => [...prev, ...compressed].slice(0, 4));
    } catch {
      onToast('Could not process selected photo.', 'error');
    }
    e.target.value = '';
  };

  const handleReact = async (postId: number, reactionType: ReactionType) => {
    if (!isSignedIn) return onRequireSignIn();
    try {
      await apiRequest(`/posts/${postId}/react`, {
        method: 'POST',
        body: { reactionType },
        actor: activeActor,
        locale,
      });
      await Promise.all([loadProfileBundle(), onRefreshBootstrap()]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Reaction failed', 'error');
    }
  };

  const handlePinPost = async (post: PostItem) => {
    if (!isSignedIn) return onRequireSignIn();
    setPostMenuId(null);
    try {
      const actorCtx: ActiveActor = {
        actorType: post.actorType,
        actorId: post.actorId,
        displayName: post.actorDisplayName,
        subtitle: '',
      };
      await apiRequest(`/posts/${post.id}/pin`, {
        method: 'POST',
        actor: actorCtx,
        locale,
      });
      await loadProfileBundle();
      onToast(post.isPinned ? 'Post unpinned.' : 'Post pinned to top of profile.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Pin action failed', 'error');
    }
  };

  const handleSavePost = async (postId: number) => {
    if (!isSignedIn) return onRequireSignIn();
    try {
      const res = await apiRequest<{ saved: boolean }>(`/posts/${postId}/save`, {
        method: 'POST',
        actor: activeActor,
        locale,
      });
      setSavedPostIds((prev) => {
        const next = new Set(prev);
        if (res.saved) next.add(postId);
        else next.delete(postId);
        return next;
      });
      await onRefreshBootstrap();
      if (bundle?.viewer.isOwnerOrAuthorizedMember) {
        await loadProfileBundle();
      }
      onToast(res.saved ? 'Post saved to your collection.' : 'Removed from saved posts.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed', 'error');
    }
  };

  const handleOpenShare = (post: PostItem) => {
    if (!isSignedIn) return onRequireSignIn();
    setSharingPost(post);
  };

  const handleOpenReport = (post: PostItem) => {
    if (!isSignedIn) return onRequireSignIn();
    setPostMenuId(null);
    setReportingPost(post);
  };

  const handleHidePost = async (postId: number) => {
    if (!isSignedIn) return onRequireSignIn();
    setPostMenuId(null);
    try {
      await apiRequest(`/posts/${postId}/hide`, {
        method: 'POST',
        actor: activeActor,
        locale,
      });
      setTimelinePosts((prev) => prev.filter((p) => p.id !== postId));
      await refreshAll();
      onToast(locale === 'bn' ? 'পোস্টটি আপনার ফিড থেকে লুকানো হয়েছে।' : 'Post hidden from your feed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Hide failed', 'error');
    }
  };

  const handleDeletePost = async (postId: number) => {
    setPostMenuId(null);
    try {
      await apiRequest(`/posts/${postId}`, { method: 'DELETE', actor: activeActor, locale });
      await refreshAll();
      onToast('Post deleted.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  const handleSavePostEdit = async (postId: number) => {
    if (!editPostBody.trim()) return;
    try {
      await apiRequest(`/posts/${postId}`, {
        method: 'PATCH',
        body: { body: editPostBody },
        actor: activeActor,
        locale,
      });
      setEditingPostId(null);
      setEditPostBody('');
      await refreshAll();
      onToast('Post updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleToggleComments = (postId: number) => {
    setOpenCommentsPostId((prev) => (prev === postId ? null : postId));
  };

  const handleTranslatePost = async (post: PostItem) => {
    if (translatedPosts[post.id]) {
      setTranslatedPosts((prev) => {
        const next = { ...prev };
        delete next[post.id];
        return next;
      });
      return;
    }
    try {
      const res = await apiRequest<{ translatedText: string }>('/translate', {
        method: 'POST',
        body: { text: post.body, targetLocale: post.sourceLocale === 'bn' ? 'en' : 'bn' },
        locale,
      });
      setTranslatedPosts((prev) => ({ ...prev, [post.id]: res.translatedText }));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Translation failed', 'error');
    }
  };

  const handlePollVote = async (postId: number, optionId: string) => {
    if (!isSignedIn) return onRequireSignIn();
    try {
      await apiRequest(`/posts/${postId}/poll-vote`, {
        method: 'POST',
        body: { optionId },
        actor: activeActor,
        locale,
      });
      await Promise.all([loadProfileBundle(), onRefreshBootstrap()]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Vote failed', 'error');
    }
  };

  const renderPostCard = (post: PostItem) => {
    const isAuthor = currentUserId !== null && post.authorUserId === currentUserId;
    const canPin = isAuthor || Boolean(bundle?.viewer.canPublish);
    const myReaction = data.account?.myReactions?.[post.id];
    const myPollChoice = data.account?.myPollVotes?.[post.id];
    const isSaved = savedPostIds.has(post.id);
    const translated = translatedPosts[post.id];
    const totalPollVotes = (post.pollOptions ?? []).reduce((s, o) => s + o.votes, 0);

    return (
      <article
        key={post.id}
        className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-4"
      >
        {post.isPinned && (
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] dark:text-blue-400">
            <Pin className="w-3.5 h-3.5" />
            <span>{locale === 'bn' ? 'পিন করা পোস্ট' : 'Pinned Post'}</span>
          </div>
        )}

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full overflow-hidden bg-slate-200 dark:bg-[#243B53] text-[#102A43] dark:text-white font-bold flex items-center justify-center shrink-0 text-sm">
              {bundle?.avatarUrl ? (
                <img
                  src={bundle.avatarUrl}
                  alt={post.actorDisplayName}
                  className="w-full h-full object-cover"
                />
              ) : (
                post.actorDisplayName.charAt(0).toUpperCase()
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-[#102A43] dark:text-white">
                <span>{post.actorDisplayName}</span>
                {bundle?.verified && <VerifiedBadge size="sm" locale={locale} />}
                {post.kind === 'PROFILE_PICTURE' && (
                  <span className="font-normal text-[#526077] dark:text-[#9FB3C8]">
                    {locale === 'bn'
                      ? 'প্রোফাইল ছবি পরিবর্তন করেছেন।'
                      : 'updated their profile picture.'}
                  </span>
                )}
                {post.feeling && (
                  <span className="font-normal text-[#526077] dark:text-[#9FB3C8]">
                    — is feeling {post.feeling}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#526077] dark:text-[#9FB3C8] mt-0.5 tabular-nums">
                <span title={new Date(post.createdAt).toLocaleString()}>
                  {formatRelativePostTime(post.createdAt, locale)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  {post.visibility === 'CONNECTIONS' ? (
                    <Users className="w-3 h-3" />
                  ) : post.visibility === 'WORLD_ONLY' ? (
                    <Lock className="w-3 h-3" />
                  ) : (
                    <Globe className="w-3 h-3" />
                  )}
                  {post.visibility || 'PUBLIC'}
                </span>
                {post.checkinLocation && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-[#12B8A6]" />
                      {post.checkinLocation}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div data-dropdown-menu="profile-post" className="relative flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleTranslatePost(post)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#243B53] hover:bg-slate-50 dark:hover:bg-[#163452]"
            >
              <Globe2 className="w-3.5 h-3.5 text-[#12B8A6]" />
              {translated ? 'Original' : post.sourceLocale === 'bn' ? 'EN' : 'বাংলা'}
            </button>

            <button
              type="button"
              onClick={() => setPostMenuId((cur) => (cur === post.id ? null : post.id))}
              aria-label="Post options"
              className="p-1.5 rounded-lg text-[#526077] hover:bg-slate-100 dark:hover:bg-[#163452]"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {postMenuId === post.id && (
              <div className="absolute right-0 top-9 z-20 w-44 bg-white dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] rounded-xl shadow-lg py-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setPostMenuId(null);
                    void handleSavePost(post.id);
                  }}
                  className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#163452]"
                >
                  <Bookmark className="w-3.5 h-3.5" />
                  {isSaved ? 'Unsave Post' : 'Save Post'}
                </button>
                {canPin && (
                  <button
                    type="button"
                    onClick={() => void handlePinPost(post)}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#163452]"
                  >
                    <Pin className="w-3.5 h-3.5" />
                    {post.isPinned ? 'Unpin from Profile' : 'Pin to Top'}
                  </button>
                )}
                {isAuthor && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setPostMenuId(null);
                        setEditingPostId(post.id);
                        setEditPostBody(post.body);
                      }}
                      className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#163452]"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit Post
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeletePost(post.id)}
                      className="w-full px-3.5 py-2 text-left flex items-center gap-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete Post
                    </button>
                  </>
                )}
                {!isAuthor && (
                  <button
                    type="button"
                    onClick={() => void handleHidePost(post.id)}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#163452]"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    {locale === 'bn' ? 'পোস্ট লুকান' : 'Hide Post'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleOpenReport(post)}
                  className="w-full px-3.5 py-2 text-left flex items-center gap-2 text-amber-600 hover:bg-slate-50 dark:hover:bg-[#163452]"
                >
                  <Flag className="w-3.5 h-3.5" />
                  {locale === 'bn' ? 'রিপোর্ট করুন' : 'Report Post'}
                </button>
              </div>
            )}
          </div>
        </div>

        {editingPostId === post.id ? (
          <div className="space-y-2">
            <textarea
              rows={3}
              value={editPostBody}
              onChange={(e) => setEditPostBody(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleSavePostEdit(post.id)}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setEditingPostId(null)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#243B53]"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : translated ? (
          <div className="p-3.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] text-sm">
            <div className="text-[11px] font-semibold text-[#12B8A6] mb-1">
              SOMAJ Global Language Bridge
            </div>
            <ExpandablePostText
              text={translated}
              locale={locale}
              className="text-sm text-[#172B4D] dark:text-slate-100 leading-relaxed whitespace-pre-line"
            />
          </div>
        ) : (
          post.body && <ExpandablePostText text={post.body} locale={locale} />
        )}

        {post.sharedPost && (
          <SharedPostEmbed
            sharedPost={post.sharedPost}
            locale={locale}
            onOpenProfile={(actorType, actorId) => onSelectTargetProfile({ actorType, actorId })}
            onOpenImage={setLightboxUrl}
          />
        )}

        {post.normalFormat === 'poll' && post.pollOptions && post.pollOptions.length > 0 && (
          <div className="space-y-2">
            {post.pollOptions.map((opt) => {
              const pct = totalPollVotes > 0 ? Math.round((opt.votes / totalPollVotes) * 100) : 0;
              const selected = myPollChoice === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => void handlePollVote(post.id, opt.id)}
                  className={`w-full text-left p-3 rounded-lg border relative overflow-hidden ${
                    selected
                      ? 'border-[#2563EB] bg-[#2563EB]/5'
                      : 'border-slate-200 dark:border-[#243B53]'
                  }`}
                >
                  <div
                    className="absolute inset-y-0 left-0 bg-[#2563EB]/10"
                    style={{ width: `${pct}%` }}
                  />
                  <div className="relative flex justify-between text-xs font-medium tabular-nums">
                    <span>{opt.label}</span>
                    <span>
                      {opt.votes} ({pct}%)
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {post.sharedLinkUrl && (
          <a
            href={post.sharedLinkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
          >
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">
                {post.sharedLinkTitle || post.sharedLinkUrl}
              </div>
              <div className="text-xs text-[#526077] dark:text-[#9FB3C8] truncate">
                {post.sharedLinkUrl}
              </div>
            </div>
            <ExternalLink className="w-4 h-4 text-[#2563EB] shrink-0" />
          </a>
        )}

        {post.mediaUrls && post.mediaUrls.length > 0 && (
          post.kind === 'PROFILE_PICTURE' && post.mediaUrls.length === 1 ? (
            <div className="py-6 px-4 rounded-xl border border-slate-200/80 dark:border-[#243B53] bg-gradient-to-b from-slate-100 to-slate-50 dark:from-[#0B192C] dark:to-[#102A43] flex items-center justify-center">
              <button
                type="button"
                onClick={() => setLightboxUrl(post.mediaUrls[0])}
                className="w-56 h-56 sm:w-72 sm:h-72 rounded-full overflow-hidden ring-4 ring-white dark:ring-[#163452] shadow-xl bg-slate-200 dark:bg-[#0B192C] hover:opacity-95 transition-opacity"
              >
                <img
                  src={post.mediaUrls[0]}
                  alt={`${post.actorDisplayName} profile picture`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </button>
            </div>
          ) : (
            <div
              className={`grid gap-2 ${
                post.mediaUrls.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
              }`}
            >
              {post.mediaUrls.map((url, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setLightboxUrl(url)}
                  className="overflow-hidden rounded-lg border border-slate-200 dark:border-[#243B53] bg-slate-100 dark:bg-[#0B192C]"
                >
                  <img
                    src={url}
                    alt={`Post photo ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-80 object-cover hover:opacity-95"
                  />
                </button>
              ))}
            </div>
          )
        )}

        {post.videoUrl && (
          <a
            href={post.videoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-xs font-medium"
          >
            <span className="inline-flex items-center gap-2 truncate">
              <Video className="w-4 h-4 text-rose-500 shrink-0" />
              {post.videoUrl}
            </span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          </a>
        )}

        <PostActionBar
          counts={post.reactionCounts}
          totalFallback={post.endorsementCount}
          myReaction={myReaction}
          commentCount={post.commentCount}
          shareCount={post.shareCount ?? 0}
          giftCount={post.giftCount ?? 0}
          giftTotalBdt={post.giftTotalBdt ?? 0}
          locale={locale}
          canGift={post.authorUserId !== currentUserId}
          onReact={(reactionType) => handleReact(post.id, reactionType)}
          onToggleComments={() => void handleToggleComments(post.id)}
          onShare={() => handleOpenShare(post)}
          onOpenGift={() => {
            if (!isSignedIn) return onRequireSignIn();
            setGiftingPost(post);
          }}
          onViewShares={() => setViewingSharesPostId(post.id)}
          onViewGifts={() => setViewingGiftsPostId(post.id)}
          extraActions={
            <button
              type="button"
              onClick={() => void handleSavePost(post.id)}
              aria-label={locale === 'bn' ? 'পোস্ট সেভ করুন' : 'Save post'}
              title={locale === 'bn' ? 'পোস্ট সেভ করুন' : 'Save post'}
              className={`inline-flex items-center px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452] transition-colors ${
                isSaved ? 'text-[#2563EB]' : 'text-[#526077] dark:text-[#9FB3C8] hover:text-[#2563EB]'
              }`}
            >
              <Bookmark className="w-4 h-4" />
            </button>
          }
        />

        {openCommentsPostId === post.id && (
          <PostCommentsSection
            postId={post.id}
            locale={locale}
            activeActor={activeActor}
            viewerAvatarUrl={data.account?.personalProfile?.avatarUrl}
            isSignedIn={isSignedIn}
            onRequireSignIn={onRequireSignIn}
            onOpenProfile={(actorType, actorId) => onSelectTargetProfile({ actorType, actorId })}
            onToast={onToast}
            onRefresh={loadProfileBundle}
          />
        )}
      </article>
    );
  };

  if (loading && !bundle) {
    return (
      <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl overflow-hidden animate-pulse">
        <div className="h-56 bg-slate-200 dark:bg-[#243B53]" />
        <div className="p-6 space-y-3">
          <div className="h-6 w-52 bg-slate-200 dark:bg-[#243B53] rounded" />
          <div className="h-4 w-80 bg-slate-100 dark:bg-[#0B192C] rounded" />
        </div>
      </div>
    );
  }

  if (!bundle) {
    return (
      <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-10 text-center text-sm text-[#526077]">
        Profile could not be loaded.
      </div>
    );
  }

  const isSelfUser = currentUserId !== null && currentUserId === bundle.ownerUserId;

  const primaryTabs: Array<{ id: ProfileTabId; label: string }> = [
    { id: 'posts', label: locale === 'bn' ? 'পোস্ট' : 'Posts' },
    { id: 'about', label: locale === 'bn' ? 'সম্পর্কে' : 'About' },
    { id: 'photos', label: locale === 'bn' ? 'ছবি' : 'Photos' },
    { id: 'videos', label: locale === 'bn' ? 'ভিডিও' : 'Videos' },
    { id: 'connections', label: locale === 'bn' ? 'পরিচিতজন' : 'Connections' },
    { id: 'followers', label: locale === 'bn' ? 'অনুসারী' : 'Followers' },
    { id: 'following', label: locale === 'bn' ? 'অনুসরণ' : 'Following' },
  ];

  return (
    <div className="space-y-5">
      {/* Facebook-Style Profile Header Card */}
      <section className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl overflow-hidden">
        {/* Large Cover Photo */}
        <div className="relative h-52 sm:h-64 md:h-72 bg-gradient-to-r from-[#102A43] via-[#1D4ED8] to-[#12B8A6]">
          {bundle.coverUrl && (
            <img
              src={bundle.coverUrl}
              alt={`${bundle.displayName} cover`}
              referrerPolicy="no-referrer"
              style={{
                objectPosition: `center ${repositionMode ? draftCoverY : bundle.coverPositionY}%`,
              }}
              className="w-full h-full object-cover"
            />
          )}

          {/* Cover Upload / Reposition / Remove Controls for Authorized Owners */}
          {bundle.viewer.canEdit && (
            <>
              <input
                ref={coverUploadRef}
                type="file"
                accept="image/*"
                onChange={(e) => void handleHeaderImageUpload(e, 'cover')}
                className="hidden"
              />
              {repositionMode ? (
                <div className="absolute inset-x-4 bottom-4 bg-slate-950/80 text-white rounded-xl p-3 flex flex-wrap items-center gap-3">
                  <span className="text-xs font-medium">
                    Drag focal slider ({draftCoverY}%)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={draftCoverY}
                    onChange={(e) => setDraftCoverY(Number(e.target.value))}
                    className="flex-1 min-w-[140px]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await patchMediaOrPosition({ coverPositionY: draftCoverY });
                      setRepositionMode(false);
                    }}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white"
                  >
                    Save Position
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftCoverY(bundle.coverPositionY);
                      setRepositionMode(false);
                    }}
                    className="px-3 py-1.5 text-xs rounded-lg bg-white/15"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="absolute right-4 bottom-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => coverUploadRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-950/75 text-white hover:bg-slate-950 backdrop-blur"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    {bundle.coverUrl ? 'Change Cover' : 'Add Cover Photo'}
                  </button>
                  {bundle.coverUrl && (
                    <>
                      <button
                        type="button"
                        onClick={() => setRepositionMode(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-950/75 text-white hover:bg-slate-950 backdrop-blur"
                      >
                        <ArrowUpDown className="w-3.5 h-3.5" />
                        Reposition
                      </button>
                      <button
                        type="button"
                        onClick={() => void patchMediaOrPosition({ coverUrl: '' })}
                        aria-label="Remove cover photo"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-slate-950/75 text-white hover:bg-red-700 backdrop-blur"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Identity Row: Circular Avatar + Name + Action Buttons */}
        <div className="px-5 sm:px-8 pb-5">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 -mt-12 sm:-mt-14 relative z-10">
            <div className="flex flex-col sm:flex-row sm:items-end gap-4">
              {/* Circular Overlapping Avatar */}
              <div className="relative w-28 h-28 sm:w-36 sm:h-36 rounded-full ring-4 ring-white dark:ring-[#102A43] bg-[#102A43] text-white flex items-center justify-center text-4xl font-extrabold overflow-hidden shrink-0 shadow-lg">
                {bundle.avatarUrl ? (
                  <img
                    src={bundle.avatarUrl}
                    alt={bundle.displayName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  bundle.displayName.charAt(0).toUpperCase()
                )}
                {bundle.viewer.canEdit && (
                  <>
                    <input
                      ref={avatarUploadRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handleHeaderImageUpload(e, 'avatar')}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => avatarUploadRef.current?.click()}
                      aria-label="Update profile picture"
                      className="absolute bottom-1.5 right-1.5 w-8 h-8 rounded-full bg-white dark:bg-[#0B192C] text-[#102A43] dark:text-white border border-slate-200 dark:border-[#243B53] shadow flex items-center justify-center hover:bg-slate-100"
                    >
                      <Camera className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>

              <div className="pb-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#102A43] dark:text-white">
                    {bundle.displayName}
                  </h1>
                  {bundle.verified && (
                    <VerifiedBadge size="md" locale={locale} />
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-[#526077] dark:text-[#9FB3C8]">
                  <button
                    type="button"
                    onClick={() => void handleCopyLink()}
                    title={
                      locale === 'bn'
                        ? 'প্রোফাইল লিংক কপি করতে ক্লিক করুন'
                        : 'Click to copy profile link'
                    }
                    className="inline-flex items-center gap-1 font-mono-tabular font-semibold text-[#2563EB] dark:text-blue-400 hover:underline"
                  >
                    <span>@{bundle.handleOrSlug}</span>
                    <Link2 className="w-3.5 h-3.5 opacity-80" />
                  </button>
                  {bundle.subtitle && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{bundle.subtitle}</span>
                    </>
                  )}
                </div>

                {/* Followers / Following / Connections Statistics */}
                <div className="flex flex-wrap items-center gap-3 pt-1 text-xs sm:text-sm font-medium text-[#102A43] dark:text-slate-200 tabular-nums">
                  <button
                    type="button"
                    onClick={() => setActiveTab('followers')}
                    className="hover:underline"
                  >
                    <span className="font-bold">{bundle.stats.followersCount}</span>{' '}
                    <span className="text-[#526077] dark:text-[#9FB3C8]">
                      {locale === 'bn' ? 'অনুসারী' : 'Followers'}
                    </span>
                  </button>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('following')}
                    className="hover:underline"
                  >
                    <span className="font-bold">{bundle.stats.followingCount}</span>{' '}
                    <span className="text-[#526077] dark:text-[#9FB3C8]">
                      {locale === 'bn' ? 'অনুসরণ' : 'Following'}
                    </span>
                  </button>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('connections')}
                    className="hover:underline"
                  >
                    <span className="font-bold">{bundle.stats.connectionsCount}</span>{' '}
                    <span className="text-[#526077] dark:text-[#9FB3C8]">
                      {locale === 'bn' ? 'পরিচিতজন' : 'Connections'}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {/* Profile Action Buttons */}
            <div className="flex flex-wrap items-center gap-2 pb-1">
              {bundle.viewer.canEdit && (
                <>
                  <button
                    type="button"
                    onClick={() => setEditModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
                  >
                    <Edit3 className="w-4 h-4" />
                    {locale === 'bn' ? 'প্রোফাইল সম্পাদনা' : 'Edit Profile'}
                  </button>
                  {!bundle.verified && onOpenVerification && (
                    <button
                      type="button"
                      onClick={onOpenVerification}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors whitespace-nowrap"
                    >
                      <VerifiedBadge size="xs" locale={locale} />
                      <span>
                        {locale === 'bn' ? 'সবুজ ব্যাজ নিন' : 'Get Green Badge'}
                      </span>
                    </button>
                  )}
                </>
              )}

              {!isSelfUser && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleToggleFollow()}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      bundle.viewer.isFollowing
                        ? 'bg-slate-100 dark:bg-[#163452] text-[#102A43] dark:text-white border border-slate-200 dark:border-[#243B53]'
                        : 'bg-[#2563EB] text-white hover:bg-blue-700'
                    }`}
                  >
                    {bundle.viewer.isFollowing ? (
                      <UserCheck className="w-4 h-4" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                    {bundle.viewer.isFollowing ? 'Following' : 'Follow'}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleToggleConnect()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:bg-slate-50 dark:hover:bg-[#163452] whitespace-nowrap"
                  >
                    <UserPlus className="w-4 h-4 text-[#12B8A6]" />
                    {bundle.viewer.connectionStatus === 'CONNECTED' ? 'Connected' : 'Connect'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (!isSignedIn) return onRequireSignIn();
                      if (onMessageUser) {
                        onMessageUser(bundle.ownerUserId);
                      } else {
                        onNavigate('messenger');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:bg-slate-50 dark:hover:bg-[#163452] whitespace-nowrap"
                  >
                    <MessageCircle className="w-4 h-4 text-[#2563EB]" />
                    Message
                  </button>
                </>
              )}

              {/* More Menu: Share, Copy Link, Mute, Restrict, Block */}
              <div data-dropdown-menu="profile-header" className="relative">
                <button
                  type="button"
                  onClick={() => setMoreHeaderMenuOpen((v) => !v)}
                  aria-label="More profile options"
                  className="p-2 rounded-lg border border-slate-200 dark:border-[#243B53] hover:bg-slate-50 dark:hover:bg-[#163452]"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
                {moreHeaderMenuOpen && (
                  <div className="absolute right-0 top-11 z-30 w-52 bg-white dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] rounded-xl shadow-lg py-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => void handleCopyLink()}
                      className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#163452]"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Copy Profile Link
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyLink()}
                      className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#163452]"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      Share Profile
                    </button>
                    {!isSelfUser && (
                      <>
                        <div className="my-1 border-t border-slate-100 dark:border-[#243B53]" />
                        <button
                          type="button"
                          onClick={() => void handleSafetyToggle('MUTED')}
                          className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#163452]"
                        >
                          <VolumeX className="w-3.5 h-3.5" />
                          {bundle.viewer.isMuted ? 'Unmute User' : 'Mute User'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSafetyToggle('RESTRICTED')}
                          className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#163452]"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" />
                          {bundle.viewer.isRestricted ? 'Unrestrict Access' : 'Restrict Access'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSafetyToggle('BLOCKED')}
                          className="w-full px-3.5 py-2 text-left flex items-center gap-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          {bundle.viewer.isBlocked ? 'Unblock User' : 'Block User'}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Public Bio + Clean Unboxed Metadata Strip */}
          {bundle.viewer.canView && (
            <div className="mt-4 pt-4 border-t border-slate-100 dark:border-[#243B53] space-y-2">
              {bundle.bioOrDescription && (
                <p className="text-sm text-[#172B4D] dark:text-slate-200 max-w-3xl leading-relaxed">
                  {bundle.bioOrDescription}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#526077] dark:text-[#9FB3C8]">
                {bundle.workplaceOrCategory && (
                  <span className="inline-flex items-center gap-1.5">
                    <Briefcase className="w-3.5 h-3.5 text-[#2563EB]" />
                    {bundle.workplaceOrCategory}
                  </span>
                )}
                {bundle.educationOrHours && (
                  <span className="inline-flex items-center gap-1.5">
                    <GraduationCap className="w-3.5 h-3.5 text-[#12B8A6]" />
                    {bundle.educationOrHours}
                  </span>
                )}
                {bundle.location && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#2563EB]" />
                    {bundle.location}
                  </span>
                )}
                {bundle.website && (
                  <a
                    href={
                      bundle.website.startsWith('http')
                        ? bundle.website
                        : `https://${bundle.website}`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[#2563EB] hover:underline"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    {bundle.website.replace(/^https?:\/\//, '')}
                  </a>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Horizontal Profile Navigation Tabs */}
        <div className="border-t border-slate-200 dark:border-[#243B53] px-3 sm:px-6 bg-white/95 dark:bg-[#102A43]/95 sticky top-16 z-20 flex items-center justify-between gap-2">
          <nav
            aria-label="Profile sections"
            className="flex items-center gap-1 overflow-x-auto py-1"
          >
            {primaryTabs.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    setMoreTabMenuOpen(false);
                  }}
                  className={`px-3.5 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    selected
                      ? 'border-[#2563EB] text-[#2563EB] dark:text-blue-400'
                      : 'border-transparent text-[#526077] dark:text-[#9FB3C8] hover:text-[#102A43] dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}

            {/* More Tab Dropdown (Saved Posts, Separated Problems) */}
            <div data-dropdown-menu="profile-tabs" className="relative shrink-0">
              <button
                type="button"
                onClick={() => setMoreTabMenuOpen((v) => !v)}
                className={`inline-flex items-center gap-1 px-3.5 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === 'saved' || activeTab === 'problems_link'
                    ? 'border-[#2563EB] text-[#2563EB] dark:text-blue-400'
                    : 'border-transparent text-[#526077] dark:text-[#9FB3C8] hover:text-[#102A43]'
                }`}
              >
                {locale === 'bn' ? 'আরও' : 'More'}
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              {moreTabMenuOpen && (
                <div className="absolute left-0 top-12 z-30 w-52 bg-white dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] rounded-xl shadow-lg py-1.5 text-xs">
                  {bundle.viewer.isOwnerOrAuthorizedMember && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('saved');
                        setMoreTabMenuOpen(false);
                      }}
                      className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#163452]"
                    >
                      <Bookmark className="w-3.5 h-3.5 text-[#2563EB]" />
                      Saved Posts ({bundle.savedPosts.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('problems_link');
                      setMoreTabMenuOpen(false);
                    }}
                    className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#163452]"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                    Problems ({bundle.stats.problemsCount})
                  </button>
                </div>
              )}
            </div>
          </nav>
        </div>
      </section>

      {/* Privacy / Blocked Guard */}
      {!bundle.viewer.canView ? (
        <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-10 text-center space-y-3">
          <EyeOff className="w-8 h-8 mx-auto text-[#526077]" />
          <h2 className="text-lg font-bold">
            {bundle.viewer.isBlocked
              ? 'Profile Unavailable'
              : `This profile is shared with ${bundle.privacyLevel === 'CONNECTIONS' ? 'Connections only' : 'Authorized owner only'}`}
          </h2>
          <p className="text-sm text-[#526077] dark:text-[#9FB3C8] max-w-md mx-auto">
            {bundle.viewer.isBlocked
              ? 'Safety settings prevent viewing this profile.'
              : 'Connect with this SOMAJ member to view their timeline posts, photos, and structured details.'}
          </p>
        </div>
      ) : activeTab === 'posts' ? (
        /* Two-Column Desktop / Stacked Mobile Layout */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column: Intro, Photos Preview, Connections/Team Preview, Separate Problems & Ideas */}
          <div className="lg:col-span-5 space-y-5">
            {/* Intro Summary Card */}
            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'পরিচিতি (Intro)' : 'Intro'}
                </h2>
                {bundle.viewer.canEdit && (
                  <button
                    type="button"
                    onClick={() => setEditModalOpen(true)}
                    className="text-xs font-semibold text-[#2563EB] hover:underline"
                  >
                    Edit Details
                  </button>
                )}
              </div>
              {bundle.bioOrDescription && (
                <p className="text-sm text-[#172B4D] dark:text-slate-200 leading-relaxed">
                  {bundle.bioOrDescription}
                </p>
              )}
              <div className="space-y-2 pt-1 text-xs text-[#526077] dark:text-[#9FB3C8]">
                {bundle.workplaceOrCategory && (
                  <div className="flex items-center gap-2">
                    <Briefcase className="w-4 h-4 text-[#2563EB] shrink-0" />
                    <span>{bundle.workplaceOrCategory}</span>
                  </div>
                )}
                {bundle.educationOrHours && (
                  <div className="flex items-center gap-2">
                    <GraduationCap className="w-4 h-4 text-[#12B8A6] shrink-0" />
                    <span>{bundle.educationOrHours}</span>
                  </div>
                )}
                {bundle.location && (
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-[#2563EB] shrink-0" />
                    <span>Lives in {bundle.location}</span>
                  </div>
                )}
                {bundle.skillsOrInterests.length > 0 && (
                  <div className="pt-1 text-[#102A43] dark:text-slate-200 font-medium">
                    {bundle.skillsOrInterests.slice(0, 6).join(' · ')}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('about')}
                className="w-full py-2 text-xs font-semibold rounded-lg bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB]"
              >
                See full About details
              </button>
            </div>

            {/* Photos Preview Card */}
            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'ছবি' : 'Photos'}
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('photos')}
                  className="text-xs font-semibold text-[#2563EB] hover:underline"
                >
                  See all ({bundle.photos.length})
                </button>
              </div>
              {bundle.photos.length === 0 ? (
                <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                  No photos shared on this timeline yet.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-1.5 rounded-lg overflow-hidden">
                  {bundle.photos.slice(0, 6).map((ph, idx) => (
                    <button
                      key={`${ph.postId}-${idx}`}
                      type="button"
                      onClick={() => setLightboxUrl(ph.url)}
                      className="aspect-square bg-slate-100 dark:bg-[#0B192C] overflow-hidden"
                    >
                      <img
                        src={ph.url}
                        alt={ph.caption || 'Profile photo'}
                        className="w-full h-full object-cover hover:opacity-90"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Connections Preview */}
            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'পরিচিতজন' : 'Connections'}
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('connections')}
                  className="text-xs font-semibold text-[#2563EB] hover:underline"
                >
                  See all
                </button>
              </div>
              {bundle.connections.length === 0 ? (
                <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                  No connections yet.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2.5">
                  {bundle.connections.slice(0, 6).map((person) => (
                    <button
                      key={person.userId}
                      type="button"
                      onClick={() =>
                        onSelectTargetProfile({
                          actorType: person.actorType,
                          actorId: person.actorId,
                        })
                      }
                      className="text-left space-y-1 group"
                    >
                      <div className="aspect-square rounded-lg overflow-hidden bg-slate-100 dark:bg-[#0B192C] flex items-center justify-center font-bold">
                        {person.avatarUrl ? (
                          <img
                            src={person.avatarUrl}
                            alt={person.displayName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          person.displayName.charAt(0).toUpperCase()
                        )}
                      </div>
                      <div className="text-xs font-semibold truncate group-hover:text-[#2563EB]">
                        {person.displayName}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Strict Destination Separation: Separate Problems & Ideas Router Card */}
            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#102A43] dark:text-white">
                Separated Ecosystem Contributions
              </h2>
              <p className="text-xs text-[#526077] dark:text-[#9FB3C8] leading-relaxed">
                Problem reports stay cleanly separated from normal social posts. Open the dedicated Problems tracker below.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('problems')}
                className="w-full p-3 rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-left hover:border-amber-500 transition-colors flex items-center justify-between"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {locale === 'bn' ? 'সমস্যা প্রতিবেদন' : 'Problems'}
                </div>
                <div className="text-lg font-bold font-mono-tabular">
                  {bundle.stats.problemsCount}
                </div>
              </button>
            </div>
          </div>

          {/* Right Main Column: Create Normal Post + Pinned + Normal Timeline */}
          <div className="lg:col-span-7 space-y-5">
            {bundle.viewer.canPublish && (
              <form
                onSubmit={handlePublishTimelinePost}
                className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#102A43] dark:text-white">
                    Publishing as {bundle.displayName}
                  </span>
                  <select
                    aria-label="Post audience visibility"
                    value={postVisibility}
                    onChange={(e) =>
                      setPostVisibility(
                        e.target.value as 'PUBLIC' | 'CONNECTIONS' | 'WORLD_ONLY',
                      )
                    }
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  >
                    <option value="PUBLIC">Public</option>
                    <option value="CONNECTIONS">Connections</option>
                    <option value="WORLD_ONLY">World Only</option>
                  </select>
                </div>

                <textarea
                  rows={3}
                  value={postBody}
                  onChange={(e) => setPostBody(e.target.value)}
                  placeholder={`Share a normal update, story, or photo as ${bundle.displayName}...`}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                />

                {postMedia.length > 0 && (
                  <div className="grid grid-cols-4 gap-2">
                    {postMedia.map((url, idx) => (
                      <div key={idx} className="relative aspect-square rounded-lg overflow-hidden">
                        <img src={url} alt="Upload" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setPostMedia((prev) => prev.filter((_, i) => i !== idx))}
                          className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2">
                    <input
                      ref={postPhotoRef}
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={(e) => void handlePostPhotoFiles(e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => postPhotoRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452]"
                    >
                      <ImagePlus className="w-4 h-4 text-[#12B8A6]" />
                      Photo
                    </button>
                    <input
                      value={postLocation}
                      onChange={(e) => setPostLocation(e.target.value)}
                      placeholder="Check-in location (optional)"
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] w-44"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={posting}
                    className="px-5 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {posting ? 'Posting...' : 'Post'}
                  </button>
                </div>
              </form>
            )}

            {/* Strict Normal Posts Timeline */}
            {timelinePosts.filter((p) => p.postType === 'normal').length === 0 ? (
              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-10 text-center text-sm text-[#526077] dark:text-[#9FB3C8]">
                No normal posts on this timeline yet.
              </div>
            ) : (
              <div className="space-y-4">
                {timelinePosts
                  .filter((p) => p.postType === 'normal')
                  .map((post) => renderPostCard(post))}
                {hasMorePosts && (
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void handleLoadMorePosts()}
                    className="w-full py-2.5 text-xs font-semibold rounded-xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB]"
                  >
                    {loadingMore ? 'Loading...' : 'Load Older Posts'}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      ) : activeTab === 'about' ? (
        <ProfileAboutTab
          bundle={bundle}
          locale={locale}
          onOpenEdit={() => setEditModalOpen(true)}
        />
      ) : activeTab === 'photos' ? (
        <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-bold">Photos ({bundle.photos.length})</h2>
          {bundle.photos.length === 0 ? (
            <p className="text-sm text-[#526077] dark:text-[#9FB3C8]">No photos posted yet.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {bundle.photos.map((ph, idx) => (
                <button
                  key={`${ph.postId}-${idx}`}
                  type="button"
                  onClick={() => setLightboxUrl(ph.url)}
                  className="aspect-square rounded-lg overflow-hidden border border-slate-200 dark:border-[#243B53]"
                >
                  <img src={ph.url} alt={ph.caption} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>
      ) : activeTab === 'videos' ? (
        <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-bold">Videos ({bundle.videos.length})</h2>
          {bundle.videos.length === 0 ? (
            <p className="text-sm text-[#526077] dark:text-[#9FB3C8]">No videos shared yet.</p>
          ) : (
            <div className="space-y-3">
              {bundle.videos.map((v, idx) => (
                <a
                  key={`${v.postId}-${idx}`}
                  href={v.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-3 p-4 rounded-xl border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Video className="w-5 h-5 text-rose-500 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{v.caption || v.url}</div>
                      <div className="text-xs text-[#526077] dark:text-[#9FB3C8] truncate">
                        {v.url}
                      </div>
                    </div>
                  </div>
                  <ExternalLink className="w-4 h-4 shrink-0" />
                </a>
              ))}
            </div>
          )}
        </div>
      ) : activeTab === 'connections' || activeTab === 'followers' || activeTab === 'following' ? (
        <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-bold capitalize">
            {activeTab} (
            {activeTab === 'connections'
              ? bundle.connections.length
              : activeTab === 'followers'
              ? bundle.followers.length
              : bundle.following.length}
            )
          </h2>
          {(() => {
            const list =
              activeTab === 'connections'
                ? bundle.connections
                : activeTab === 'followers'
                ? bundle.followers
                : bundle.following;
            if (list.length === 0) {
              return <p className="text-sm text-[#526077] dark:text-[#9FB3C8]">None yet.</p>;
            }
            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {list.map((person, idx) => (
                  <button
                    key={`${person.actorType}-${person.actorId}-${idx}`}
                    type="button"
                    onClick={() =>
                      onSelectTargetProfile({
                        actorType: person.actorType,
                        actorId: person.actorId,
                      })
                    }
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-[#243B53] flex items-center gap-3 text-left hover:border-[#2563EB]"
                  >
                    <div className="w-11 h-11 rounded-full overflow-hidden bg-slate-100 dark:bg-[#0B192C] font-bold flex items-center justify-center shrink-0">
                      {person.avatarUrl ? (
                        <img
                          src={person.avatarUrl}
                          alt={person.displayName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        person.displayName.charAt(0).toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold truncate">{person.displayName}</div>
                      <div className="text-xs text-[#526077] dark:text-[#9FB3C8] truncate">
                        {person.subtitle}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            );
          })()}
        </div>
      ) : activeTab === 'saved' ? (
        <div className="space-y-4">
          <h2 className="text-lg font-bold">Saved Posts ({bundle.savedPosts.length})</h2>
          {bundle.savedPosts.length === 0 ? (
            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-8 text-center text-sm text-[#526077]">
              No saved posts yet.
            </div>
          ) : (
            bundle.savedPosts.map((p) => renderPostCard(p))
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">Problem Reports by {bundle.displayName}</h2>
              <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                Problem reports live in SOMAJ&apos;s dedicated Problems destination to preserve verification status and safety.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('problems')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#102A43] dark:bg-[#2563EB] text-white"
            >
              Open Problems Destination
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
            {bundle.problemSummaries.length === 0 ? (
              <p className="text-sm text-[#526077] py-4">No public Problem reports under this identity.</p>
            ) : (
              bundle.problemSummaries.map((pr) => (
                <div key={pr.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <div className="font-semibold">{pr.title}</div>
                    <div className="text-xs text-[#526077]">{pr.location}</div>
                  </div>
                  <span className="text-xs font-semibold text-amber-600">
                    {pr.resolutionStatus}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Lightbox Modal */}
      {lightboxUrl && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            aria-label="Close lightbox"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="Full resolution preview"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[85vh] rounded-xl object-contain"
          />
        </div>
      )}

      {/* Edit Profile & Field-Level Privacy Modal */}
      {editModalOpen && bundle && (
        <ProfileEditModal
          bundle={bundle}
          locale={locale}
          activeActor={activeActor}
          hasPassword={Boolean(data.account?.user.hasPassword)}
          onClose={() => setEditModalOpen(false)}
          onSaved={refreshAll}
          onToast={onToast}
        />
      )}

      {/* Facebook-style Share, Report, and Shares List Modals */}
      <SharePostModal
        post={sharingPost}
        data={data}
        locale={locale}
        activeActor={activeActor}
        isSignedIn={isSignedIn}
        onClose={() => setSharingPost(null)}
        onRequireSignIn={onRequireSignIn}
        onRefresh={refreshAll}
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
        onPostHidden={(pid) => setTimelinePosts((prev) => prev.filter((p) => p.id !== pid))}
        onRefresh={refreshAll}
        onToast={onToast}
      />

      <PostSharesModal
        postId={viewingSharesPostId}
        locale={locale}
        onClose={() => setViewingSharesPostId(null)}
        onOpenProfile={(actorType, actorId) => onSelectTargetProfile({ actorType, actorId })}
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
          setTimelinePosts((prev) =>
            prev.map((p) => (p.id === updatedPost.id ? updatedPost : p)),
          );
          await onRefreshBootstrap();
        }}
        onToast={onToast}
      />

      <PostGiftsListModal
        postId={viewingGiftsPostId}
        locale={locale}
        onClose={() => setViewingGiftsPostId(null)}
      />

      {avatarDraftUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={locale === 'bn' ? 'প্রোফাইল ছবি আপডেট করুন' : 'Update Profile Picture'}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-[#243B53] flex items-center justify-between">
              <h2 className="text-base font-bold text-[#102A43] dark:text-white">
                {locale === 'bn' ? 'প্রোফাইল ছবি আপডেট করুন' : 'Update Profile Picture'}
              </h2>
              <button
                type="button"
                onClick={() => setAvatarDraftUrl(null)}
                aria-label="Close"
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="flex justify-center py-3 rounded-xl bg-gradient-to-b from-slate-100 to-slate-50 dark:from-[#0B192C] dark:to-[#163452]">
                <div className="w-40 h-40 rounded-full overflow-hidden ring-4 ring-white dark:ring-[#102A43] shadow-lg bg-slate-200">
                  <img
                    src={avatarDraftUrl}
                    alt="New profile picture preview"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
              <textarea
                rows={2}
                value={avatarDraftCaption}
                onChange={(e) => setAvatarDraftCaption(e.target.value)}
                placeholder={
                  locale === 'bn'
                    ? 'আপনার নতুন প্রোফাইল ছবি নিয়ে কিছু লিখুন (ঐচ্ছিক)...'
                    : 'Say something about your profile picture (optional)...'
                }
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
              />
              <label className="flex items-center gap-2.5 text-xs font-medium text-[#102A43] dark:text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={avatarDraftSharePost}
                  onChange={(e) => setAvatarDraftSharePost(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                />
                <span>
                  {locale === 'bn'
                    ? 'প্রোফাইলে এটি পোস্ট হিসেবে শেয়ার করুন'
                    : 'Share update to your profile timeline as a post'}
                </span>
              </label>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-[#243B53]">
                <button
                  type="button"
                  onClick={() => setAvatarDraftUrl(null)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:bg-slate-50 dark:hover:bg-[#163452]"
                >
                  {locale === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={savingAvatarDraft}
                  onClick={() => void handleSaveAvatarDraft()}
                  className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {savingAvatarDraft
                    ? locale === 'bn'
                      ? 'সেভ হচ্ছে...'
                      : 'Saving...'
                    : locale === 'bn'
                    ? 'সেভ করুন'
                    : 'Save'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
