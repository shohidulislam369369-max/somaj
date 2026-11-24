import React, { useRef, useState } from 'react';
import {
  BarChart2,
  Clapperboard,
  Edit3,
  ExternalLink,
  EyeOff,
  Flag,
  Globe,
  Globe2,
  HelpCircle,
  ImagePlus,
  Link2,
  Lock,
  MapPin,
  MoreHorizontal,
  Play,
  Plus,
  Send,
  Smile,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { NormalPostFormat } from '../lib/taxonomy.ts';
import { formatRelativePostTime } from '../lib/time.ts';
import {
  ActiveActor,
  ActorType,
  BootstrapPayload,
  Locale,
  PostItem,
  ReactionType,
  ReelItem,
} from '../types/somaj.ts';
import { ExpandablePostText } from './ExpandablePostText.tsx';
import { GiftPostModal, PostGiftsListModal } from './GiftPostModal.tsx';
import { PostCommentsSection } from './PostCommentsSection.tsx';
import { PostActionBar } from './PostReactions.tsx';
import { PostSharesModal } from './PostSharesModal.tsx';
import { ReportPostModal } from './ReportPostModal.tsx';
import { SharedPostEmbed } from './SharedPostEmbed.tsx';
import { SharePostModal } from './SharePostModal.tsx';
import { StoriesSection } from './StoriesSection.tsx';
import { VerifiedBadge } from './VerifiedBadge.tsx';

interface FeedSectionProps {
  data: BootstrapPayload;
  locale: Locale;
  activeActor: ActiveActor | null;
  currentUserId: number | null;
  isSignedIn: boolean;
  focusComposerSignal: number;
  onRefresh: () => Promise<void>;
  onRequireSignIn: () => void;
  onOpenProfile?: (actorType: ActorType, actorId: number) => void;
  onOpenWallet?: () => void;
  onOpenReels?: (options?: { reelId?: number; openCreate?: boolean }) => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

const FEELINGS = [
  { value: '', en: 'None', bn: 'কোনোটি নয়' },
  { value: 'Inspired', en: 'Inspired', bn: 'অনুপ্রাণিত' },
  { value: 'Grateful', en: 'Grateful', bn: 'কৃতজ্ঞ' },
  { value: 'Celebrating', en: 'Celebrating', bn: 'উদযাপন করছি' },
  { value: 'Thoughtful', en: 'Thoughtful', bn: 'চিন্তাশীল' },
  { value: 'Hopeful', en: 'Hopeful', bn: 'আশাবাদী' },
  { value: 'Relaxed', en: 'Relaxed', bn: 'স্বস্তিতে' },
];

const ACTIVITIES = [
  { value: '', en: 'None', bn: 'কোনোটি নয়' },
  { value: 'Reading a book', en: 'Reading a book', bn: 'বই পড়ছি' },
  { value: 'Attending a community meetup', en: 'Attending a community meetup', bn: 'কমিউনিটি আড্ডায় আছি' },
  { value: 'Traveling', en: 'Traveling', bn: 'ভ্রমণ করছি' },
  { value: 'Exploring local crafts', en: 'Exploring local crafts', bn: 'স্থানীয় কারুশিল্প দেখছি' },
  { value: 'Learning a new skill', en: 'Learning a new skill', bn: 'নতুন দক্ষতা শিখছি' },
];

async function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1200;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas unavailable'));
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('Could not read image'));
      img.src = reader.result as string;
    };
    reader.onerror = () => reject(new Error('File read error'));
    reader.readAsDataURL(file);
  });
}

export function FeedSection({
  data,
  locale,
  activeActor,
  currentUserId,
  isSignedIn,
  focusComposerSignal,
  onRefresh,
  onRequireSignIn,
  onOpenProfile,
  onOpenWallet,
  onOpenReels,
  onToast,
}: FeedSectionProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [feedReels, setFeedReels] = useState<ReelItem[]>([]);

  React.useEffect(() => {
    let active = true;
    void apiRequest<{ reels: ReelItem[] }>('/reels?tab=for_you&limit=8', {
      actor: activeActor,
      locale,
    })
      .then((res) => {
        if (active) setFeedReels(res.reels ?? []);
      })
      .catch(() => {
        // ignore non-critical feed reels fetch error
      });
    return () => {
      active = false;
    };
  }, [activeActor?.actorId, activeActor?.actorType, locale]);

  // Composer State (strictly normal posts only)
  const [normalFormat, setNormalFormat] = useState<NormalPostFormat>('status');
  const [body, setBody] = useState('');
  const [worldId, setWorldId] = useState<number>(0);
  const [feeling, setFeeling] = useState('');
  const [activityText, setActivityText] = useState('');
  const [checkinLocation, setCheckinLocation] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [sharedLinkUrl, setSharedLinkUrl] = useState('');
  const [sharedLinkTitle, setSharedLinkTitle] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [visibility, setVisibility] = useState<'PUBLIC' | 'CONNECTIONS' | 'WORLD_ONLY'>('PUBLIC');
  const [mediaUrls, setMediaUrls] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Feed Interactions
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [postMenuId, setPostMenuId] = useState<number | null>(null);
  const [translatedPosts, setTranslatedPosts] = useState<Record<number, string>>({});
  const [openCommentsPostId, setOpenCommentsPostId] = useState<number | null>(null);

  React.useEffect(() => {
    if (postMenuId === null) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (!el?.closest('[data-dropdown-menu="feed-post"]')) {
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

  // Edit & Modal States
  const [editingPostId, setEditingPostId] = useState<number | null>(null);
  const [editBody, setEditBody] = useState('');
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [sharingPost, setSharingPost] = useState<PostItem | null>(null);
  const [reportingPost, setReportingPost] = useState<PostItem | null>(null);
  const [viewingSharesPostId, setViewingSharesPostId] = useState<number | null>(null);
  const [giftingPost, setGiftingPost] = useState<PostItem | null>(null);
  const [viewingGiftsPostId, setViewingGiftsPostId] = useState<number | null>(null);

  React.useEffect(() => {
    if (focusComposerSignal > 0) {
      setComposerExpanded(true);
      setTimeout(() => {
        textareaRef.current?.focus();
        textareaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 40);
    }
  }, [focusComposerSignal]);

  const handlePhotoFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, 4 - mediaUrls.length);
    if (files.length === 0) return;
    try {
      const compressed = await Promise.all(files.map(compressImageFile));
      setMediaUrls((prev) => [...prev, ...compressed].slice(0, 4));
      if (normalFormat === 'status') setNormalFormat('photo');
    } catch {
      onToast('Could not process selected image.', 'error');
    }
    e.target.value = '';
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) return onRequireSignIn();

    const cleanedPollOptions = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (normalFormat === 'poll' && cleanedPollOptions.length < 2) {
      return onToast(
        locale === 'bn' ? 'পোলে কমপক্ষে ২টি অপশন দিন।' : 'Add at least 2 poll options.',
        'error',
      );
    }

    if (
      !body.trim() &&
      mediaUrls.length === 0 &&
      !videoUrl.trim() &&
      !sharedLinkUrl.trim() &&
      !checkinLocation.trim()
    ) {
      return onToast(
        locale === 'bn' ? 'কিছু লিখুন অথবা মিডিয়া যোগ করুন।' : 'Write something or attach media.',
        'error',
      );
    }

    setSubmitting(true);
    try {
      await apiRequest('/posts', {
        method: 'POST',
        body: {
          worldId: worldId > 0 ? worldId : null,
          postType: 'normal',
          normalFormat: mediaUrls.length > 0 && normalFormat === 'status' ? 'photo' : normalFormat,
          sourceLocale: locale,
          body,
          mediaUrls,
          videoUrl,
          feeling,
          activityText,
          checkinLocation,
          sharedLinkUrl,
          sharedLinkTitle,
          pollOptions: normalFormat === 'poll' ? cleanedPollOptions : [],
          visibility,
        },
        actor: activeActor,
        locale,
      });
      setBody('');
      setMediaUrls([]);
      setVideoUrl('');
      setFeeling('');
      setActivityText('');
      setCheckinLocation('');
      setSharedLinkUrl('');
      setSharedLinkTitle('');
      setPollOptions(['', '']);
      setNormalFormat('status');
      await onRefresh();
      onToast(locale === 'bn' ? 'আপনার সাধারণ পোস্ট প্রকাশিত হয়েছে!' : 'Post published to Feed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to publish post', 'error');
    } finally {
      setSubmitting(false);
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
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Poll vote failed', 'error');
    }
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
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Reaction failed', 'error');
    }
  };

  const handleSaveEdit = async (postId: number) => {
    if (!editBody.trim()) return;
    try {
      await apiRequest(`/posts/${postId}`, {
        method: 'PATCH',
        body: { body: editBody },
        actor: activeActor,
        locale,
      });
      setEditingPostId(null);
      setEditBody('');
      await onRefresh();
      onToast(locale === 'bn' ? 'পোস্ট আপডেট হয়েছে।' : 'Post updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update post', 'error');
    }
  };

  const handleDeletePost = async (postId: number) => {
    try {
      await apiRequest(`/posts/${postId}`, {
        method: 'DELETE',
        actor: activeActor,
        locale,
      });
      await onRefresh();
      onToast(locale === 'bn' ? 'পোস্ট মুছে ফেলা হয়েছে।' : 'Post deleted.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete post', 'error');
    }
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
      const target = post.sourceLocale === 'bn' ? 'en' : 'bn';
      const res = await apiRequest<{ translatedText: string }>('/translate', {
        method: 'POST',
        body: { text: post.body, targetLocale: target },
        locale,
      });
      setTranslatedPosts((prev) => ({ ...prev, [post.id]: res.translatedText }));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Language Bridge failed', 'error');
    }
  };

  const handleToggleComments = (postId: number) => {
    setOpenCommentsPostId((prev) => (prev === postId ? null : postId));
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
      await onRefresh();
      onToast(locale === 'bn' ? 'পোস্টটি আপনার ফিড থেকে লুকানো হয়েছে।' : 'Post hidden from your feed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not hide post', 'error');
    }
  };

  // Strict guard: only normal posts ever render in Feed
  const normalPosts = React.useMemo(
    () => (data.feedPosts ?? []).filter((p) => p.postType === 'normal'),
    [data.feedPosts],
  );

  const myReactions = data.account?.myReactions ?? {};
  const myPollVotes = data.account?.myPollVotes ?? {};
  const myProfile = data.account?.personalProfile ?? null;
  const actorName = myProfile?.displayName ?? activeActor?.displayName ?? 'Member';
  const actorFirstName = actorName.split(' ')[0];
  const actorAvatar = myProfile?.avatarUrl ?? '';
  const actorInitial = actorName.charAt(0).toUpperCase();

  const peopleByUserId = React.useMemo(() => {
    const map = new Map<
      number,
      { handle: string; avatarUrl: string; verified: boolean; displayName: string }
    >();
    for (const p of data.publicPeople ?? []) {
      map.set(p.userId, p);
    }
    return map;
  }, [data.publicPeople]);

  const showExtendedComposer =
    composerExpanded ||
    body.length > 0 ||
    mediaUrls.length > 0 ||
    normalFormat !== 'status';

  return (
    <div className="space-y-4">
      {/* Facebook-style Horizontal Swipeable Stories Strip at the top of Feed */}
      <StoriesSection
        locale={locale}
        isSignedIn={isSignedIn}
        currentUserId={currentUserId}
        authorName={myProfile?.displayName ?? actorName}
        authorAvatarUrl={myProfile?.avatarUrl ?? ''}
        onRequireSignIn={onRequireSignIn}
        onOpenProfile={onOpenProfile}
        onRefreshFeed={onRefresh}
        onToast={onToast}
      />

      {/* Compact Facebook-style Normal Social Post Composer (Logged-in Feed or Prompted) */}
      <form
        onSubmit={handlePublish}
        className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-4 sm:p-5 space-y-3 shadow-2xs"
      >
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={() => {
              if (myProfile) onOpenProfile?.('PERSONAL', myProfile.id);
              else if (!isSignedIn) onRequireSignIn();
            }}
            aria-label="Open my profile"
            className="w-10 h-10 rounded-full overflow-hidden bg-[#102A43] dark:bg-[#2563EB] text-white font-bold flex items-center justify-center shrink-0 text-sm"
          >
            {actorAvatar ? (
              <img
                src={actorAvatar}
                alt={actorName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              actorInitial
            )}
          </button>

          <div className="flex-1 min-w-0 space-y-2.5">
            {showExtendedComposer && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs sm:text-sm font-semibold text-[#102A43] dark:text-white">
                  {isSignedIn
                    ? actorName
                    : locale === 'bn'
                    ? 'অতিথি ব্যবহারকারী'
                    : 'Guest Visitor'}
                  {(feeling || activityText) && (
                    <span className="font-normal text-[#526077] dark:text-[#9FB3C8]">
                      {' '}
                      — {feeling ? `${locale === 'bn' ? 'অনুভূতি:' : 'feeling'} ${feeling}` : ''}
                      {feeling && activityText ? ' · ' : ''}
                      {activityText}
                    </span>
                  )}
                  {checkinLocation && (
                    <span className="font-normal text-[#526077] dark:text-[#9FB3C8]">
                      {' '}
                      · {locale === 'bn' ? 'স্থান:' : 'at'} {checkinLocation}
                    </span>
                  )}
                </div>

                <select
                  aria-label="Post audience visibility"
                  value={visibility}
                  onChange={(e) =>
                    setVisibility(e.target.value as 'PUBLIC' | 'CONNECTIONS' | 'WORLD_ONLY')
                  }
                  className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#172B4D] dark:text-slate-200"
                >
                  <option value="PUBLIC">{locale === 'bn' ? 'পাবলিক' : 'Public'}</option>
                  <option value="CONNECTIONS">{locale === 'bn' ? 'পরিচিতজন' : 'Connections'}</option>
                  <option value="WORLD_ONLY">
                    {locale === 'bn' ? 'নির্বাচিত কমিউনিটি' : 'Community Only'}
                  </option>
                </select>
              </div>
            )}

            <textarea
              ref={textareaRef}
              rows={showExtendedComposer ? 3 : 1}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onFocus={() => {
                if (!isSignedIn) {
                  onRequireSignIn();
                } else {
                  setComposerExpanded(true);
                }
              }}
              placeholder={
                normalFormat === 'question'
                  ? locale === 'bn'
                    ? 'কমিউনিটির কাছে একটি প্রশ্ন জিজ্ঞাসা করুন...'
                    : 'Ask the community a question...'
                  : normalFormat === 'poll'
                  ? locale === 'bn'
                    ? 'পোলের প্রশ্নটি লিখুন...'
                    : 'Ask a poll question...'
                  : locale === 'bn'
                  ? `আপনার মনে কী আছে, ${isSignedIn ? actorFirstName : 'বন্ধু'}?`
                  : isSignedIn
                  ? `What's on your mind, ${actorFirstName}?`
                  : `What's on your mind? Sign in to post...`
              }
              className={`w-full px-4 py-2.5 text-sm border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#172B4D] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB] transition-all resize-none ${
                showExtendedComposer ? 'rounded-xl' : 'rounded-full cursor-pointer'
              }`}
            />

            {/* Format-specific inputs */}
            {normalFormat === 'poll' && (
              <div className="p-3.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] space-y-2">
                <div className="text-xs font-semibold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'পোলের অপশনসমূহ' : 'Poll Options'}
                </div>
                {pollOptions.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      value={opt}
                      onChange={(e) => {
                        const copy = [...pollOptions];
                        copy[idx] = e.target.value;
                        setPollOptions(copy);
                      }}
                      placeholder={`${locale === 'bn' ? 'অপশন' : 'Option'} ${idx + 1}`}
                      className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43]"
                    />
                    {pollOptions.length > 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPollOptions((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="p-1 text-[#526077] hover:text-red-600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
                {pollOptions.length < 6 && (
                  <button
                    type="button"
                    onClick={() => setPollOptions((prev) => [...prev, ''])}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {locale === 'bn' ? 'আরও অপশন যোগ করুন' : 'Add option'}
                  </button>
                )}
              </div>
            )}

            {normalFormat === 'video' && (
              <input
                type="url"
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder={
                  locale === 'bn'
                    ? 'ভিডিও URL দিন (MP4 বা শেয়ার লিংক)...'
                    : 'Paste video URL (MP4 or external stream link)...'
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
              />
            )}

            {normalFormat === 'checkin' && (
              <input
                value={checkinLocation}
                onChange={(e) => setCheckinLocation(e.target.value)}
                placeholder={
                  locale === 'bn'
                    ? 'আপনি এখন কোথায় আছেন? (যেমন: ঢাকা, সিলেট)...'
                    : 'Where are you checking in from? (e.g. Dhaka, Chittagong)...'
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
              />
            )}

            {normalFormat === 'link' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="url"
                  value={sharedLinkUrl}
                  onChange={(e) => setSharedLinkUrl(e.target.value)}
                  placeholder="https://..."
                  className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
                <input
                  value={sharedLinkTitle}
                  onChange={(e) => setSharedLinkTitle(e.target.value)}
                  placeholder={locale === 'bn' ? 'লিংকের শিরোনাম...' : 'Link headline or label...'}
                  className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
              </div>
            )}

            {normalFormat === 'activity' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={feeling}
                  onChange={(e) => setFeeling(e.target.value)}
                  className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                >
                  {FEELINGS.map((f) => (
                    <option key={f.value || 'none'} value={f.value}>
                      {locale === 'bn' ? `অনুভূতি: ${f.bn}` : `Feeling: ${f.en}`}
                    </option>
                  ))}
                </select>
                <select
                  value={activityText}
                  onChange={(e) => setActivityText(e.target.value)}
                  className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                >
                  {ACTIVITIES.map((a) => (
                    <option key={a.value || 'none'} value={a.value}>
                      {locale === 'bn' ? `কার্যক্রম: ${a.bn}` : `Activity: ${a.en}`}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Image Previews */}
            {mediaUrls.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                {mediaUrls.map((url, idx) => (
                  <div
                    key={idx}
                    className="relative aspect-square rounded-lg overflow-hidden border border-slate-200 dark:border-[#243B53] bg-slate-100 dark:bg-[#0B192C]"
                  >
                    <img
                      src={url}
                      alt={`Attachment ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setMediaUrls((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove photo"
                      className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-black"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Rich Normal Formats Toolbar */}
        <div className="pt-2.5 border-t border-slate-100 dark:border-[#243B53] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => void handlePhotoFiles(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => {
                if (!isSignedIn) return onRequireSignIn();
                setComposerExpanded(true);
                fileInputRef.current?.click();
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452]"
            >
              <ImagePlus className="w-4 h-4 text-[#12B8A6]" />
              {locale === 'bn' ? 'ছবি' : 'Photo'}
            </button>
            <button
              type="button"
              onClick={() => {
                setComposerExpanded(true);
                setNormalFormat((f) => (f === 'video' ? 'status' : 'video'));
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg ${
                normalFormat === 'video'
                  ? 'bg-[#2563EB]/10 text-[#2563EB]'
                  : 'hover:bg-slate-100 dark:hover:bg-[#163452]'
              }`}
            >
              <Video className="w-4 h-4 text-rose-500" />
              {locale === 'bn' ? 'ভিডিও' : 'Video'}
            </button>
            <button
              type="button"
              onClick={() => {
                setComposerExpanded(true);
                setNormalFormat((f) => (f === 'poll' ? 'status' : 'poll'));
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg ${
                normalFormat === 'poll'
                  ? 'bg-[#2563EB]/10 text-[#2563EB]'
                  : 'hover:bg-slate-100 dark:hover:bg-[#163452]'
              }`}
            >
              <BarChart2 className="w-4 h-4 text-[#2563EB]" />
              {locale === 'bn' ? 'পোল' : 'Poll'}
            </button>
            <button
              type="button"
              onClick={() => {
                setComposerExpanded(true);
                setNormalFormat((f) => (f === 'activity' ? 'status' : 'activity'));
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg ${
                normalFormat === 'activity'
                  ? 'bg-[#2563EB]/10 text-[#2563EB]'
                  : 'hover:bg-slate-100 dark:hover:bg-[#163452]'
              }`}
            >
              <Smile className="w-4 h-4 text-amber-500" />
              {locale === 'bn' ? 'অনুভূতি/কাজ' : 'Feeling'}
            </button>
            <button
              type="button"
              onClick={() => {
                setComposerExpanded(true);
                setNormalFormat((f) => (f === 'checkin' ? 'status' : 'checkin'));
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg ${
                normalFormat === 'checkin'
                  ? 'bg-[#2563EB]/10 text-[#2563EB]'
                  : 'hover:bg-slate-100 dark:hover:bg-[#163452]'
              }`}
            >
              <MapPin className="w-4 h-4 text-emerald-600" />
              {locale === 'bn' ? 'লোকেশন' : 'Location'}
            </button>
            <button
              type="button"
              onClick={() => {
                setComposerExpanded(true);
                setNormalFormat((f) => (f === 'link' ? 'status' : 'link'));
              }}
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg ${
                normalFormat === 'link'
                  ? 'bg-[#2563EB]/10 text-[#2563EB]'
                  : 'hover:bg-slate-100 dark:hover:bg-[#163452]'
              }`}
            >
              <Link2 className="w-4 h-4 text-slate-600 dark:text-slate-300" />
              {locale === 'bn' ? 'লিংক' : 'Link'}
            </button>

            {showExtendedComposer && (
              <select
                aria-label="Tag Community"
                value={worldId}
                onChange={(e) => setWorldId(Number(e.target.value))}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
              >
                <option value={0}>
                  {locale === 'bn' ? 'সব সময়রেখা' : 'Main Feed'}
                </option>
                {data.worlds.map((w) => (
                  <option key={w.id} value={w.id}>
                    {locale === 'bn' ? w.nameBn : w.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-1.5 text-xs sm:text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {submitting
              ? locale === 'bn'
                ? 'পোস্ট হচ্ছে...'
                : 'Posting...'
              : locale === 'bn'
              ? 'পোস্ট করুন'
              : 'Create Post'}
          </button>
        </div>
      </form>

      {/* Facebook-Style Reels Preview Shelf */}
      {onOpenReels && (
        <section
          aria-label={locale === 'bn' ? 'রিলস' : 'Reels'}
          className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-4 space-y-3 shadow-2xs"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#2563EB] to-[#EC4899] text-white flex items-center justify-center">
                <Clapperboard className="w-4 h-4" />
              </span>
              <h2 className="text-sm font-bold text-[#102A43] dark:text-white">
                {locale === 'bn' ? 'রিলস ও শর্ট ভিডিও' : 'Reels and short videos'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onOpenReels({})}
              className="text-xs font-semibold text-[#2563EB] dark:text-blue-400 hover:underline"
            >
              {locale === 'bn' ? 'সব দেখুন' : 'See all'}
            </button>
          </div>

          <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => onOpenReels({ openCreate: true })}
              className="w-28 sm:w-32 aspect-[9/16] rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] hover:border-[#2563EB] overflow-hidden flex flex-col justify-between shrink-0 group transition-colors"
            >
              <div className="flex-1 w-full bg-gradient-to-br from-[#2563EB]/15 to-[#EC4899]/15 flex items-center justify-center">
                <span className="w-10 h-10 rounded-full bg-[#2563EB] text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform">
                  <Plus className="w-5 h-5" />
                </span>
              </div>
              <div className="p-2 text-center bg-white dark:bg-[#102A43] border-t border-slate-100 dark:border-[#243B53]">
                <span className="text-[11px] font-bold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'রিল তৈরি করুন' : 'Create Reel'}
                </span>
              </div>
            </button>

            {feedReels.map((reel) => (
              <button
                key={reel.id}
                type="button"
                onClick={() => onOpenReels({ reelId: reel.id })}
                className="w-28 sm:w-32 aspect-[9/16] rounded-xl overflow-hidden relative bg-slate-900 border border-slate-200 dark:border-[#243B53] shrink-0 group text-left"
              >
                {reel.thumbnailUrl ? (
                  <img
                    src={reel.thumbnailUrl}
                    alt={reel.caption || reel.actorDisplayName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <video
                    src={reel.videoUrl}
                    muted
                    className="w-full h-full object-cover"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />
                <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/55 text-white text-[10px] font-semibold">
                  {reel.category}
                </span>
                <div className="absolute bottom-2 inset-x-2 space-y-0.5">
                  <div className="inline-flex items-center gap-1 text-[10px] font-bold text-white/95 font-mono-tabular">
                    <Play className="w-3 h-3 fill-white" />
                    <span>
                      {reel.viewCount >= 1000
                        ? `${(reel.viewCount / 1000).toFixed(1).replace(/\.0$/, '')}K`
                        : reel.viewCount}
                    </span>
                  </div>
                  <div className="text-[11px] font-semibold text-white truncate">
                    {reel.actorDisplayName}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Normal Feed Stream */}
      <div className="space-y-4">
        {normalPosts.length === 0 ? (
          <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-10 text-center text-sm text-[#526077] dark:text-[#9FB3C8]">
            {locale === 'bn'
              ? 'ফিডে এখনো কোনো সাধারণ পোস্ট নেই।'
              : 'No posts in the feed yet.'}
          </div>
        ) : (
          normalPosts.map((post) => {
            const world = data.worlds.find((w) => w.id === post.worldId);
            const authorMeta = peopleByUserId.get(post.authorUserId);
            const translated = translatedPosts[post.id];
            const isAuthor = currentUserId !== null && post.authorUserId === currentUserId;
            const myReaction = myReactions[post.id];
            const myPollChoice = myPollVotes[post.id];
            const totalPollVotes = (post.pollOptions ?? []).reduce((s, o) => s + o.votes, 0);

            return (
              <article
                key={post.id}
                className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-3.5 shadow-2xs"
              >
                {/* Author Header with Avatar, Username, Timestamp, Visibility & Post Menu */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenProfile?.(post.actorType, post.actorId)}
                      aria-label={`View ${post.actorDisplayName}'s profile`}
                      className="w-10 h-10 rounded-full overflow-hidden bg-slate-200 dark:bg-[#243B53] text-[#102A43] dark:text-white font-bold flex items-center justify-center shrink-0 text-sm hover:ring-2 hover:ring-[#2563EB] transition-shadow"
                    >
                      {authorMeta?.avatarUrl ? (
                        <img
                          src={authorMeta.avatarUrl}
                          alt={post.actorDisplayName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        post.actorDisplayName.charAt(0).toUpperCase()
                      )}
                    </button>
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-[#102A43] dark:text-white">
                        <button
                          type="button"
                          onClick={() => onOpenProfile?.(post.actorType, post.actorId)}
                          className="hover:underline text-left"
                        >
                          {post.actorDisplayName}
                        </button>
                        {authorMeta?.verified && (
                          <VerifiedBadge size="sm" locale={locale} />
                        )}
                        {post.kind === 'PROFILE_PICTURE' ? (
                          <span className="font-normal text-xs text-[#526077] dark:text-[#9FB3C8]">
                            {locale === 'bn'
                              ? 'প্রোফাইল ছবি পরিবর্তন করেছেন।'
                              : 'updated their profile picture.'}
                          </span>
                        ) : (
                          <>
                            {post.feeling && (
                              <span className="font-normal text-xs text-[#526077] dark:text-[#9FB3C8]">
                                — {locale === 'bn' ? 'অনুভূতি:' : 'feeling'} {post.feeling}
                              </span>
                            )}
                            {post.activityText && (
                              <span className="font-normal text-xs text-[#526077] dark:text-[#9FB3C8]">
                                · {post.activityText}
                              </span>
                            )}
                          </>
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
                        {world && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{locale === 'bn' ? world.nameBn : world.name}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div data-dropdown-menu="feed-post" className="relative flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleTranslatePost(post)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#243B53] hover:bg-slate-50 dark:hover:bg-[#163452] whitespace-nowrap"
                    >
                      <Globe2 className="w-3.5 h-3.5 text-[#12B8A6]" />
                      {translated
                        ? 'Original'
                        : post.sourceLocale === 'bn'
                        ? 'EN'
                        : 'বাংলা'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPostMenuId((cur) => (cur === post.id ? null : post.id))}
                      aria-label="Post options menu"
                      className="p-1.5 rounded-lg text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-100 dark:hover:bg-[#163452]"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>

                    {postMenuId === post.id && (
                      <div className="absolute right-0 top-9 z-20 w-44 bg-white dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] rounded-xl shadow-lg py-1 text-xs">
                        {isAuthor && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setPostMenuId(null);
                                setEditingPostId(post.id);
                                setEditBody(post.body);
                              }}
                              className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#163452]"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              {locale === 'bn' ? 'পোস্ট এডিট' : 'Edit Post'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPostMenuId(null);
                                void handleDeletePost(post.id);
                              }}
                              className="w-full px-3.5 py-2 text-left flex items-center gap-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              {locale === 'bn' ? 'পোস্ট মুছুন' : 'Delete Post'}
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

                {/* Format context line for Question / Activity */}
                {post.normalFormat === 'question' && (
                  <div className="text-xs font-semibold text-[#2563EB] flex items-center gap-1.5">
                    <HelpCircle className="w-3.5 h-3.5" />
                    {locale === 'bn' ? 'কমিউনিটি প্রশ্ন' : 'Community Question'}
                  </div>
                )}

                {editingPostId === post.id ? (
                  <div className="space-y-2">
                    <textarea
                      rows={3}
                      value={editBody}
                      onChange={(e) => setEditBody(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(post.id)}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white"
                      >
                        Save Changes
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
                  <div className="p-4 rounded-lg bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] text-sm leading-relaxed">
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

                {/* Reshared Post Embed */}
                {post.sharedPost && (
                  <SharedPostEmbed
                    sharedPost={post.sharedPost}
                    locale={locale}
                    onOpenProfile={onOpenProfile}
                    onOpenImage={setLightboxImage}
                  />
                )}

                {/* Interactive Poll Options */}
                {post.normalFormat === 'poll' && post.pollOptions && post.pollOptions.length > 0 && (
                  <div className="space-y-2 pt-1">
                    {post.pollOptions.map((opt) => {
                      const pct =
                        totalPollVotes > 0 ? Math.round((opt.votes / totalPollVotes) * 100) : 0;
                      const selected = myPollChoice === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void handlePollVote(post.id, opt.id)}
                          className={`w-full text-left p-3 rounded-lg border transition-colors relative overflow-hidden ${
                            selected
                              ? 'border-[#2563EB] bg-[#2563EB]/5'
                              : 'border-slate-200 dark:border-[#243B53] hover:bg-slate-50 dark:hover:bg-[#163452]'
                          }`}
                        >
                          <div
                            className="absolute inset-y-0 left-0 bg-[#2563EB]/10 transition-all"
                            style={{ width: `${pct}%` }}
                          />
                          <div className="relative flex items-center justify-between gap-3 text-xs font-medium tabular-nums">
                            <span className="text-[#102A43] dark:text-white">{opt.label}</span>
                            <span className="text-[#526077] dark:text-[#9FB3C8]">
                              {opt.votes} ({pct}%)
                            </span>
                          </div>
                        </button>
                      );
                    })}
                    <div className="text-xs text-[#526077] dark:text-[#9FB3C8] tabular-nums">
                      {totalPollVotes} {locale === 'bn' ? 'মোট ভোট' : 'total votes'}
                    </div>
                  </div>
                )}

                {/* Shared Link Preview */}
                {post.sharedLinkUrl && (
                  <a
                    href={post.sharedLinkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] hover:border-[#2563EB] transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#102A43] dark:text-white truncate">
                        {post.sharedLinkTitle || post.sharedLinkUrl}
                      </div>
                      <div className="text-xs text-[#526077] dark:text-[#9FB3C8] truncate">
                        {post.sharedLinkUrl}
                      </div>
                    </div>
                    <ExternalLink className="w-4 h-4 text-[#2563EB] shrink-0" />
                  </a>
                )}

                {/* Video Link / Player */}
                {post.videoUrl && (
                  <div className="rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#0B192C] overflow-hidden">
                    {post.videoUrl.match(/\.(mp4|webm|ogg)$/i) ? (
                      <video controls className="w-full max-h-[380px]" src={post.videoUrl} />
                    ) : (
                      <a
                        href={post.videoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between p-4 text-white text-xs hover:underline"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Video className="w-4 h-4 text-[#12B8A6]" />
                          {post.videoUrl}
                        </span>
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    )}
                  </div>
                )}

                {/* Photo Grid */}
                {post.mediaUrls && post.mediaUrls.length > 0 && (
                  post.kind === 'PROFILE_PICTURE' && post.mediaUrls.length === 1 ? (
                    <div className="py-6 px-4 rounded-xl border border-slate-200/80 dark:border-[#243B53] bg-gradient-to-b from-slate-100 to-slate-50 dark:from-[#0B192C] dark:to-[#102A43] flex items-center justify-center">
                      <button
                        type="button"
                        onClick={() => setLightboxImage(post.mediaUrls[0])}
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
                          onClick={() => setLightboxImage(url)}
                          className="block w-full overflow-hidden rounded-lg border border-slate-200 dark:border-[#243B53] bg-slate-100 dark:bg-[#0B192C]"
                        >
                          <img
                            src={url}
                            alt={`Post photo ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            className={`w-full object-cover ${
                              post.mediaUrls.length === 1 ? 'max-h-[440px]' : 'h-56'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                  )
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
                />

                {/* Facebook-Style Comments & Nested Replies */}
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
                    onRefresh={onRefresh}
                  />
                )}
              </article>
            );
          })
        )}
      </div>

      {/* Photo Lightbox Modal */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label="Close image preview"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImage}
            alt="Full size post preview"
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[90vh] rounded-lg object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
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
        onGifted={async () => {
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
