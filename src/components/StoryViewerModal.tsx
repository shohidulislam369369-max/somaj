import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Eye,
  Flag,
  Globe,
  Lock,
  MoreHorizontal,
  Music,
  Pause,
  Play,
  Send,
  Share2,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  VolumeOff,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatRelativePostTime } from '../lib/time.ts';
import {
  ActorType,
  Locale,
  ReactionType,
  StoryAudienceType,
  StoryCreatorGroup,
  StoryItem,
  StoryViewerItem,
} from '../types/somaj.ts';
import { FACEBOOK_REACTIONS } from './PostReactions.tsx';
import { VerifiedBadge } from './VerifiedBadge.tsx';

interface StoryViewerModalProps {
  groups: StoryCreatorGroup[];
  initialGroupIndex: number;
  initialStoryIndex?: number;
  locale: Locale;
  isSignedIn: boolean;
  onClose: () => void;
  onRequireSignIn: () => void;
  onOpenProfile?: (actorType: ActorType, actorId: number) => void;
  onOpenArchive?: () => void;
  onStoryViewed: (storyId: number, viewCount: number) => void;
  onStoryReacted: (storyId: number, myReaction: ReactionType | null, reactionCount: number) => void;
  onStoryDeleted: (storyId: number) => void;
  onCreatorMutedOrBlocked: (targetUserId: number) => void;
  onRefreshFeed: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

export function StoryViewerModal({
  groups,
  initialGroupIndex,
  initialStoryIndex = 0,
  locale,
  isSignedIn,
  onClose,
  onRequireSignIn,
  onOpenProfile,
  onOpenArchive,
  onStoryViewed,
  onStoryReacted,
  onStoryDeleted,
  onCreatorMutedOrBlocked,
  onRefreshFeed,
  onToast,
}: StoryViewerModalProps) {
  const bn = locale === 'bn';
  const [groupIdx, setGroupIdx] = useState(() =>
    Math.max(0, Math.min(initialGroupIndex, Math.max(0, groups.length - 1))),
  );
  const [storyIdx, setStoryIdx] = useState(() => Math.max(0, initialStoryIndex));
  const [progress, setProgress] = useState(0); // 0..1
  const [isManualPaused, setIsManualPaused] = useState(false);
  const [isHoldPaused, setIsHoldPaused] = useState(false);
  const [isTabHidden, setIsTabHidden] = useState(
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false,
  );
  const [isMuted, setIsMuted] = useState(true);
  const [videoDurationSec, setVideoDurationSec] = useState<number | null>(null);

  // Overlays & Interactions (auto-pause playback while open)
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showViewersDrawer, setShowViewersDrawer] = useState(false);
  const [viewersList, setViewersList] = useState<StoryViewerItem[]>([]);
  const [loadingViewers, setLoadingViewers] = useState(false);
  const [showAudienceModal, setShowAudienceModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportCategory, setReportCategory] = useState('harassment');
  const [reportReason, setReportReason] = useState('');
  const [replyText, setReplyText] = useState('');
  const [isReplyFocused, setIsReplyFocused] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [sharingFeed, setSharingFeed] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const holdTriggeredRef = useRef(false);
  const recordedViewIdsRef = useRef<Set<number>>(new Set());

  const currentGroup = groups[groupIdx] ?? null;
  const currentStory: StoryItem | null = currentGroup?.stories[storyIdx] ?? null;

  const isOverlayOpen =
    showMoreMenu || showViewersDrawer || showAudienceModal || showReportModal || isReplyFocused;
  const isPaused = isManualPaused || isHoldPaused || isTabHidden || isOverlayOpen;

  // Lock page scroll while Story Viewer is open
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Browser back button & tab visibility handling (mount-only)
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.history.pushState({ somajStoryViewer: true }, '', window.location.href);
    }
    const onPopState = () => {
      onClose();
    };
    const onVisibility = () => {
      setIsTabHidden(document.visibilityState === 'hidden');
    };
    window.addEventListener('popstate', onPopState);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('popstate', onPopState);
      document.removeEventListener('visibilitychange', onVisibility);
      if (typeof window !== 'undefined' && window.history.state?.somajStoryViewer) {
        window.history.replaceState({}, '', window.location.pathname + window.location.search);
      }
    };
  }, [onClose]);

  const goNextStory = useCallback(() => {
    if (!currentGroup) {
      onClose();
      return;
    }
    if (storyIdx + 1 < currentGroup.stories.length) {
      setStoryIdx((i) => i + 1);
      setProgress(0);
    } else if (groupIdx + 1 < groups.length) {
      const nextGroup = groups[groupIdx + 1];
      const firstUnseen = nextGroup.stories.findIndex((s) => !s.hasViewed);
      setGroupIdx((g) => g + 1);
      setStoryIdx(firstUnseen >= 0 ? firstUnseen : 0);
      setProgress(0);
    } else {
      onClose();
    }
  }, [currentGroup, storyIdx, groupIdx, groups, onClose]);

  const goPrevStory = useCallback(() => {
    if (storyIdx > 0) {
      setStoryIdx((i) => i - 1);
      setProgress(0);
    } else if (groupIdx > 0) {
      const prevGroup = groups[groupIdx - 1];
      setGroupIdx((g) => g - 1);
      setStoryIdx(Math.max(0, prevGroup.stories.length - 1));
      setProgress(0);
    } else {
      setProgress(0);
    }
  }, [storyIdx, groupIdx, groups]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showReportModal) setShowReportModal(false);
        else if (showAudienceModal) setShowAudienceModal(false);
        else if (showViewersDrawer) setShowViewersDrawer(false);
        else if (showMoreMenu) setShowMoreMenu(false);
        else onClose();
      } else if (e.key === 'ArrowRight') {
        goNextStory();
      } else if (e.key === 'ArrowLeft') {
        goPrevStory();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    showReportModal,
    showAudienceModal,
    showViewersDrawer,
    showMoreMenu,
    onClose,
    goNextStory,
    goPrevStory,
  ]);

  // Close More menu on outside click
  useEffect(() => {
    if (!showMoreMenu) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setShowMoreMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [showMoreMenu]);

  // Reset progress when active story changes & record unique view
  useEffect(() => {
    setProgress(0);
    setVideoDurationSec(null);
    setShowViewersDrawer(false);
    setShowMoreMenu(false);
    setShowAudienceModal(false);
    setShowReportModal(false);

    if (!currentStory) return;
    if (isSignedIn && !currentStory.isOwn && !recordedViewIdsRef.current.has(currentStory.id)) {
      recordedViewIdsRef.current.add(currentStory.id);
      void apiRequest<{ storyId: number; viewCount: number }>(`/stories/${currentStory.id}/view`, {
        method: 'POST',
        locale,
      })
        .then((res) => {
          onStoryViewed(currentStory.id, res.viewCount);
        })
        .catch(() => {
          // ignore view tracking errors silently
        });
    }
  }, [currentStory?.id]);

  const goNextGroup = useCallback(() => {
    if (groupIdx + 1 < groups.length) {
      const nextGroup = groups[groupIdx + 1];
      const firstUnseen = nextGroup.stories.findIndex((s) => !s.hasViewed);
      setGroupIdx((g) => g + 1);
      setStoryIdx(firstUnseen >= 0 ? firstUnseen : 0);
      setProgress(0);
    } else {
      onClose();
    }
  }, [groupIdx, groups, onClose]);

  const goPrevGroup = useCallback(() => {
    if (groupIdx > 0) {
      const prevGroup = groups[groupIdx - 1];
      const firstUnseen = prevGroup.stories.findIndex((s) => !s.hasViewed);
      setGroupIdx((g) => g - 1);
      setStoryIdx(firstUnseen >= 0 ? firstUnseen : 0);
      setProgress(0);
    } else {
      setStoryIdx(0);
      setProgress(0);
    }
  }, [groupIdx, groups]);

  // Synchronize video play/pause & mute state
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !currentStory || currentStory.storyType !== 'VIDEO') return;
    v.muted = isMuted;
    if (isPaused) {
      v.pause();
    } else {
      void v.play().catch(() => {
        // autoplay policy fallback: keep muted
        v.muted = true;
        setIsMuted(true);
        void v.play().catch(() => {});
      });
    }
  }, [isPaused, isMuted, currentStory?.id]);

  // Photo / Text story auto-advance timer (rAF)
  useEffect(() => {
    if (!currentStory || currentStory.storyType === 'VIDEO' || isPaused) return;
    const durationMs = Math.max(3000, (currentStory.durationSec || 5) * 1000);
    let lastTs = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dt = now - lastTs;
      lastTs = now;
      setProgress((prev) => {
        const next = prev + dt / durationMs;
        if (next >= 1) {
          queueMicrotask(() => goNextStory());
          return 1;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [currentStory?.id, currentStory?.storyType, currentStory?.durationSec, isPaused, goNextStory]);

  if (!currentGroup || !currentStory) return null;

  // Touch & Pointer gesture handlers (Tap left/right, Swipe left/right between creators, Press-and-hold pause)
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input, textarea, select, a, [data-story-ui="true"]')) {
      return;
    }
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY, time: Date.now() };
    holdTriggeredRef.current = false;
    if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
    holdTimerRef.current = window.setTimeout(() => {
      holdTriggeredRef.current = true;
      setIsHoldPaused(true);
    }, 180);
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (isHoldPaused) {
      setIsHoldPaused(false);
    }
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) return;

    const touch = e.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const elapsed = Date.now() - start.time;

    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      if (dx < 0) goNextGroup();
      else goPrevGroup();
      return;
    }

    if (!holdTriggeredRef.current && elapsed < 240 && Math.abs(dx) < 16 && Math.abs(dy) < 16) {
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = (touch.clientX - rect.left) / Math.max(1, rect.width);
      if (relX < 0.32) goPrevStory();
      else goNextStory();
    }
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, input, textarea, select, a, [data-story-ui="true"]')) {
      return;
    }
    touchStartRef.current = { x: e.clientX, y: e.clientY, time: Date.now() };
    holdTriggeredRef.current = false;
    if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
    holdTimerRef.current = window.setTimeout(() => {
      holdTriggeredRef.current = true;
      setIsHoldPaused(true);
    }, 180);
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (isHoldPaused) {
      setIsHoldPaused(false);
    }
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || holdTriggeredRef.current) return;
    const dx = Math.abs(e.clientX - start.x);
    const dy = Math.abs(e.clientY - start.y);
    if (dx < 12 && dy < 12) {
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
      if (relX < 0.32) goPrevStory();
      else goNextStory();
    }
  };

  const handleReact = async (reactionType: ReactionType) => {
    if (!isSignedIn) return onRequireSignIn();
    try {
      const res = await apiRequest<{
        storyId: number;
        myReaction: ReactionType | null;
        reactionCount: number;
      }>(`/stories/${currentStory.id}/react`, {
        method: 'POST',
        body: { reactionType },
        locale,
      });
      onStoryReacted(currentStory.id, res.myReaction, res.reactionCount);
      if (res.myReaction) {
        const meta = FACEBOOK_REACTIONS.find((r) => r.type === res.myReaction);
        onToast(`${meta?.emoji || '👍'} ${bn ? 'রিয়েক্ট পাঠানো হয়েছে' : 'Reaction sent'}`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to react', 'error');
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) return onRequireSignIn();
    const clean = replyText.trim();
    if (!clean) return;
    setSendingReply(true);
    try {
      await apiRequest(`/stories/${currentStory.id}/reply`, {
        method: 'POST',
        body: { body: clean, sourceLocale: locale },
        locale,
      });
      setReplyText('');
      setIsReplyFocused(false);
      onToast(
        bn
          ? `মেসেঞ্জারে ${currentStory.authorDisplayName}-কে রিপ্লাই পাঠানো হয়েছে।`
          : `Reply sent to ${currentStory.authorDisplayName} in Messenger!`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to send reply', 'error');
    } finally {
      setSendingReply(false);
    }
  };

  const handleOpenViewers = async () => {
    if (!currentStory.isOwn) return;
    setShowViewersDrawer(true);
    setLoadingViewers(true);
    try {
      const rows = await apiRequest<StoryViewerItem[]>(`/stories/${currentStory.id}/viewers`, {
        locale,
      });
      setViewersList(rows);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load viewers', 'error');
    } finally {
      setLoadingViewers(false);
    }
  };

  const handleShareToFeed = async () => {
    if (!isSignedIn) return onRequireSignIn();
    setShowMoreMenu(false);
    setSharingFeed(true);
    try {
      await apiRequest(`/stories/${currentStory.id}/share`, {
        method: 'POST',
        body: {},
        locale,
      });
      await onRefreshFeed();
      onToast(bn ? 'স্টোরিটি আপনার ফিডে শেয়ার করা হয়েছে।' : 'Story shared to your Feed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to share story', 'error');
    } finally {
      setSharingFeed(false);
    }
  };

  const handleMuteCreator = async () => {
    if (!isSignedIn) return onRequireSignIn();
    setShowMoreMenu(false);
    try {
      const res = await apiRequest<{ muted: boolean }>(`/stories/mute/${currentStory.authorUserId}`, {
        method: 'POST',
        locale,
      });
      if (res.muted) {
        onCreatorMutedOrBlocked(currentStory.authorUserId);
        onToast(
          bn
            ? `${currentStory.authorDisplayName}-এর স্টোরি মিউট করা হয়েছে।`
            : `Muted stories from ${currentStory.authorDisplayName}.`,
        );
        onClose();
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to mute creator', 'error');
    }
  };

  const handleBlockCreator = async () => {
    if (!isSignedIn) return onRequireSignIn();
    setShowMoreMenu(false);
    try {
      await apiRequest('/safety/block', {
        method: 'POST',
        body: { targetUserId: currentStory.authorUserId },
        locale,
      });
      onCreatorMutedOrBlocked(currentStory.authorUserId);
      await onRefreshFeed();
      onToast(bn ? `${currentStory.authorDisplayName}-কে ব্লক করা হয়েছে।` : `Blocked ${currentStory.authorDisplayName}.`);
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to block user', 'error');
    }
  };

  const handleDeleteStory = async () => {
    setShowMoreMenu(false);
    try {
      await apiRequest(`/stories/${currentStory.id}`, { method: 'DELETE', locale });
      onStoryDeleted(currentStory.id);
      onToast(bn ? 'স্টোরি মুছে ফেলা হয়েছে।' : 'Story deleted.');
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete story', 'error');
    }
  };

  const handleUpdateAudience = async (nextAudience: StoryAudienceType) => {
    if (nextAudience === 'CUSTOM') return;
    try {
      await apiRequest(`/stories/${currentStory.id}/audience`, {
        method: 'PATCH',
        body: {
          audienceType: nextAudience,
          allowedUserIds: currentStory.allowedUserIds ?? [],
          excludedUserIds: currentStory.excludedUserIds ?? [],
        },
        locale,
      });
      setShowAudienceModal(false);
      await onRefreshFeed();
      onToast(bn ? 'স্টোরির প্রাইভেসি আপডেট হয়েছে।' : 'Story audience updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update audience', 'error');
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportReason.trim()) return;
    try {
      await apiRequest(`/stories/${currentStory.id}/report`, {
        method: 'POST',
        body: {
          category: reportCategory,
          reason: reportReason.trim(),
        },
        locale,
      });
      setShowReportModal(false);
      setReportReason('');
      onToast(bn ? 'রিপোর্টটি রিভিউয়ের জন্য জমা দেওয়া হয়েছে।' : 'Report submitted for safety review.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to submit report', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black flex items-center justify-center select-none overflow-hidden h-[100dvh]">
      {/* Desktop Prev Creator Arrow */}
      {groupIdx > 0 && (
        <button
          type="button"
          onClick={goPrevGroup}
          aria-label="Previous creator story"
          className="hidden md:flex items-center justify-center w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white mr-4 transition"
        >
          <ChevronLeft className="w-6 h-6" />
        </button>
      )}

      {/* Main Story Stage (Full-bleed mobile, 9:16 theater on desktop) */}
      <div
        className="relative w-full h-full md:h-[92dvh] md:max-w-[430px] md:rounded-2xl overflow-hidden bg-[#102A43] flex flex-col justify-between"
        style={{ background: currentStory.backgroundStyle }}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
      >
        {/* Story Media Layer */}
        {currentStory.storyType === 'PHOTO' && currentStory.media?.url && (
          <img
            src={currentStory.media.url}
            alt={currentStory.caption || currentStory.authorDisplayName}
            className="absolute inset-0 w-full h-full object-cover pointer-events-none"
          />
        )}

        {currentStory.storyType === 'VIDEO' && currentStory.media?.url && (
          <video
            ref={videoRef}
            key={currentStory.id}
            src={currentStory.media.url}
            playsInline
            autoPlay
            muted={isMuted}
            onLoadedMetadata={(e) => {
              const dur = e.currentTarget.duration;
              if (Number.isFinite(dur) && dur > 0) {
                setVideoDurationSec(dur);
              }
            }}
            onTimeUpdate={(e) => {
              const dur = videoDurationSec || e.currentTarget.duration || currentStory.durationSec || 10;
              if (dur > 0) {
                setProgress(Math.min(1, e.currentTarget.currentTime / dur));
              }
            }}
            onEnded={goNextStory}
            className="absolute inset-0 w-full h-full object-cover pointer-events-none"
          />
        )}

        {/* Top & Bottom Contrast Gradients */}
        <div className="absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/75 via-black/35 to-transparent pointer-events-none z-10" />
        <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/85 via-black/45 to-transparent pointer-events-none z-10" />

        {/* TOP BAR: Segmented Progress + Creator Header + Controls */}
        <div
          data-story-ui="true"
          className="relative z-20 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] space-y-2.5"
        >
          {/* Segmented Progress Bars */}
          <div className="flex items-center gap-1">
            {currentGroup.stories.map((st, idx) => {
              const fillPct =
                idx < storyIdx ? 100 : idx === storyIdx ? Math.round(progress * 100) : 0;
              return (
                <div
                  key={st.id}
                  className="flex-1 h-[3px] rounded-full bg-white/30 overflow-hidden"
                >
                  <div
                    className="h-full bg-white rounded-full transition-[width] duration-75"
                    style={{ width: `${fillPct}%` }}
                  />
                </div>
              );
            })}
          </div>

          {/* Creator Row */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                if (onOpenProfile) {
                  onClose();
                  onOpenProfile('PERSONAL', currentStory.authorProfileId ?? currentStory.authorUserId);
                }
              }}
              className="flex items-center gap-2.5 min-w-0 text-left"
            >
              {currentStory.authorAvatarUrl ? (
                <img
                  src={currentStory.authorAvatarUrl}
                  alt={currentStory.authorDisplayName}
                  className="w-9 h-9 rounded-full object-cover border border-white/80 shrink-0"
                />
              ) : (
                <div className="w-9 h-9 rounded-full bg-[#2563EB] text-white text-sm font-bold flex items-center justify-center shrink-0">
                  {currentStory.authorDisplayName.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-1 text-xs sm:text-sm font-semibold text-white truncate">
                  <span className="truncate">{currentStory.authorDisplayName}</span>
                  {currentStory.authorVerified && <VerifiedBadge size="xs" />}
                </div>
                <div className="flex items-center gap-2 text-[11px] text-white/80 truncate">
                  <span>{formatRelativePostTime(currentStory.createdAt, locale)}</span>
                  {currentStory.audioTrack && (
                    <span className="inline-flex items-center gap-1 truncate">
                      <Music className="w-3 h-3 shrink-0" />
                      <span className="truncate">{currentStory.audioTrack}</span>
                    </span>
                  )}
                </div>
              </div>
            </button>

            <div className="flex items-center gap-1.5 shrink-0" ref={menuContainerRef}>
              {currentStory.storyType === 'VIDEO' && (
                <button
                  type="button"
                  onClick={() => setIsMuted((m) => !m)}
                  aria-label={isMuted ? 'Unmute story' : 'Mute story'}
                  className="w-8 h-8 rounded-full bg-black/40 hover:bg-black/60 text-white flex items-center justify-center"
                >
                  {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              )}

              <button
                type="button"
                onClick={() => setIsManualPaused((p) => !p)}
                aria-label={isManualPaused ? 'Play story' : 'Pause story'}
                className="w-8 h-8 rounded-full bg-black/40 hover:bg-black/60 text-white flex items-center justify-center"
              >
                {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowMoreMenu((v) => !v)}
                  aria-label="Story options"
                  className="w-8 h-8 rounded-full bg-black/40 hover:bg-black/60 text-white flex items-center justify-center"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>

                {showMoreMenu && (
                  <div className="absolute right-0 mt-1.5 w-52 rounded-xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] shadow-2xl py-1.5 z-40 text-xs text-[#102A43] dark:text-slate-100">
                    {currentStory.canShare && (
                      <button
                        type="button"
                        disabled={sharingFeed}
                        onClick={handleShareToFeed}
                        className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-[#0B192C] text-left"
                      >
                        <Share2 className="w-4 h-4 text-[#2563EB]" />
                        <span>{bn ? 'ফিডে শেয়ার করুন' : 'Share Story to Feed'}</span>
                      </button>
                    )}

                    {currentStory.isOwn ? (
                      <>
                        {currentStory.audienceType !== 'CUSTOM' && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowMoreMenu(false);
                              setShowAudienceModal(true);
                            }}
                            className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-[#0B192C] text-left"
                          >
                            <Users className="w-4 h-4 text-[#12B8A6]" />
                            <span>{bn ? 'প্রাইভেসি পরিবর্তন' : 'Edit Story Audience'}</span>
                          </button>
                        )}
                        {onOpenArchive && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowMoreMenu(false);
                              onClose();
                              onOpenArchive();
                            }}
                            className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-[#0B192C] text-left"
                          >
                            <Archive className="w-4 h-4 text-[#2563EB]" />
                            <span>{bn ? 'স্টোরি আর্কাইভ' : 'Open Story Archive'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleDeleteStory}
                          className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-600 text-left"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span>{bn ? 'স্টোরি মুছুন' : 'Delete Story'}</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={handleMuteCreator}
                          className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-[#0B192C] text-left"
                        >
                          <VolumeOff className="w-4 h-4 text-amber-500" />
                          <span>
                            {bn
                              ? `${currentStory.authorDisplayName}-কে মিউট করুন`
                              : `Mute ${currentStory.authorDisplayName}`}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowMoreMenu(false);
                            if (!isSignedIn) return onRequireSignIn();
                            setShowReportModal(true);
                          }}
                          className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-[#0B192C] text-left"
                        >
                          <Flag className="w-4 h-4 text-rose-500" />
                          <span>{bn ? 'রিপোর্ট করুন' : 'Report Story'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleBlockCreator}
                          className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-600 text-left"
                        >
                          <ShieldAlert className="w-4 h-4" />
                          <span>
                            {bn
                              ? `${currentStory.authorDisplayName}-কে ব্লক করুন`
                              : `Block ${currentStory.authorDisplayName}`}
                          </span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close Story Viewer"
                className="w-8 h-8 rounded-full bg-black/40 hover:bg-black/60 text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* CENTER STAGE: Stickers & Text Overlay */}
        <div className="relative flex-1 flex items-center justify-center px-5 pointer-events-none z-10">
          {currentStory.stickers.map((stk) => (
            <span
              key={stk.id}
              className="absolute text-4xl drop-shadow-lg -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${stk.x}%`, top: `${stk.y}%` }}
            >
              {stk.emoji}
            </span>
          ))}

          {currentStory.textOverlay && (
            <div
              className={`text-center font-bold leading-snug drop-shadow-lg break-words max-w-full ${
                currentStory.storyType === 'TEXT'
                  ? 'text-2xl sm:text-3xl px-2'
                  : 'mt-auto mb-4 text-sm sm:text-base bg-black/50 backdrop-blur-xs px-4 py-2 rounded-2xl'
              }`}
              style={{ color: currentStory.textColor }}
            >
              {currentStory.textOverlay}
            </div>
          )}
        </div>

        {/* BOTTOM BAR: Quick Reactions + Messenger Reply OR Creator Viewers Button */}
        <div
          data-story-ui="true"
          className="relative z-20 px-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] space-y-2.5"
        >
          {currentStory.isOwn ? (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleOpenViewers}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-sm text-white text-xs font-semibold"
              >
                <Eye className="w-4 h-4" />
                <span>
                  {bn
                    ? `${currentStory.viewCount} জন দেখেছেন`
                    : `Seen by ${currentStory.viewCount}`}
                </span>
              </button>
              <div className="flex items-center gap-2 text-xs text-white/85">
                <span>❤️ {currentStory.reactionCount}</span>
                <span>💬 {currentStory.replyCount}</span>
              </div>
            </div>
          ) : (
            <>
              {/* Quick Emoji Reactions Strip */}
              <div className="flex items-center justify-between gap-1 px-1">
                {FACEBOOK_REACTIONS.map((rx) => {
                  const active = currentStory.myReaction === rx.type;
                  return (
                    <button
                      key={rx.type}
                      type="button"
                      onClick={() => handleReact(rx.type)}
                      title={bn ? rx.labelBn : rx.labelEn}
                      className={`w-9 h-9 rounded-full flex items-center justify-center text-lg transition ${
                        active
                          ? 'bg-white text-black scale-115 shadow-lg ring-2 ring-[#2563EB]'
                          : 'bg-black/40 hover:bg-black/60 hover:scale-110'
                      }`}
                    >
                      {rx.emoji}
                    </button>
                  );
                })}
              </div>

              {/* Reply via SOMAJ Messenger */}
              <form onSubmit={handleSendReply} className="flex items-center gap-2">
                <input
                  value={replyText}
                  onFocus={() => setIsReplyFocused(true)}
                  onBlur={() => setIsReplyFocused(false)}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={
                    bn
                      ? `${currentStory.authorDisplayName}-কে মেসেঞ্জারে রিপ্লাই দিন...`
                      : `Reply to ${currentStory.authorDisplayName}...`
                  }
                  className="flex-1 px-4 py-2.5 rounded-full bg-black/45 border border-white/30 text-white placeholder:text-white/70 text-xs focus:outline-none focus:border-white"
                />
                {replyText.trim() && (
                  <button
                    type="submit"
                    disabled={sendingReply}
                    aria-label="Send Messenger reply"
                    className="w-10 h-10 rounded-full bg-[#2563EB] hover:bg-blue-700 text-white flex items-center justify-center shrink-0"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                )}
              </form>
            </>
          )}
        </div>

        {/* SUB-DRAWER: Creator Viewers List */}
        {showViewersDrawer && (
          <div
            data-story-ui="true"
            className="absolute inset-x-0 bottom-0 max-h-[65%] bg-white dark:bg-[#102A43] rounded-t-2xl z-30 flex flex-col shadow-2xl border-t border-slate-200 dark:border-[#243B53]"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-[#243B53]">
              <div className="text-sm font-bold text-[#102A43] dark:text-white">
                {bn ? `ভিউয়ার (${viewersList.length})` : `Story Viewers (${viewersList.length})`}
              </div>
              <button
                type="button"
                onClick={() => setShowViewersDrawer(false)}
                className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-[#0B192C]"
              >
                <X className="w-4 h-4 text-[#526077]" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {loadingViewers ? (
                <div className="py-6 text-center text-xs text-[#526077]">
                  {bn ? 'লোড হচ্ছে...' : 'Loading viewers...'}
                </div>
              ) : viewersList.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#526077]">
                  {bn ? 'এখনো কেউ স্টোরি দেখেননি।' : 'No viewers yet.'}
                </div>
              ) : (
                viewersList.map((v) => {
                  const rxEmoji = v.reactionType
                    ? FACEBOOK_REACTIONS.find((r) => r.type === v.reactionType)?.emoji
                    : null;
                  return (
                    <div
                      key={v.viewerUserId}
                      className="flex items-center justify-between gap-2 p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-[#0B192C]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {v.avatarUrl ? (
                          <img
                            src={v.avatarUrl}
                            alt={v.displayName}
                            className="w-9 h-9 rounded-full object-cover"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-[#102A43] text-white text-xs font-bold flex items-center justify-center">
                            {v.displayName.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1 text-xs font-semibold text-[#102A43] dark:text-white truncate">
                            <span className="truncate">{v.displayName}</span>
                            {v.verified && <VerifiedBadge size="xs" />}
                          </div>
                          <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                            {formatRelativePostTime(v.viewedAt, locale)}
                          </div>
                        </div>
                      </div>
                      {rxEmoji && <span className="text-lg">{rxEmoji}</span>}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* SUB-MODAL: Edit Audience */}
        {showAudienceModal && (
          <div
            data-story-ui="true"
            className="absolute inset-0 bg-black/75 z-30 flex items-center justify-center p-4"
          >
            <div className="w-full max-w-xs bg-white dark:bg-[#102A43] rounded-2xl p-4 space-y-3 border border-slate-200 dark:border-[#243B53]">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#102A43] dark:text-white">
                  {bn ? 'স্টোরির প্রাইভেসি' : 'Edit Story Audience'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowAudienceModal(false)}
                  className="p-1 text-[#526077]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-1.5">
                {[
                  { id: 'PUBLIC' as const, icon: Globe, en: 'Public', bn: 'পাবলিক' },
                  { id: 'CONNECTIONS' as const, icon: Users, en: 'Friends / Connections', bn: 'শুধু বন্ধু' },
                  { id: 'ONLY_ME' as const, icon: Lock, en: 'Only Me', bn: 'শুধু আমি' },
                ].map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleUpdateAudience(opt.id)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold border ${
                        currentStory.audienceType === opt.id
                          ? 'border-[#2563EB] bg-blue-50 dark:bg-blue-950/60 text-[#2563EB]'
                          : 'border-slate-200 dark:border-[#243B53] text-[#102A43] dark:text-slate-200'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{bn ? opt.bn : opt.en}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* SUB-MODAL: Report Story */}
        {showReportModal && (
          <div
            data-story-ui="true"
            className="absolute inset-0 bg-black/75 z-30 flex items-center justify-center p-4"
          >
            <form
              onSubmit={handleSubmitReport}
              className="w-full max-w-xs bg-white dark:bg-[#102A43] rounded-2xl p-4 space-y-3 border border-slate-200 dark:border-[#243B53]"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#102A43] dark:text-white">
                  {bn ? 'স্টোরি রিপোর্ট করুন' : 'Report Story'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowReportModal(false)}
                  className="p-1 text-[#526077]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <select
                value={reportCategory}
                onChange={(e) => setReportCategory(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
              >
                <option value="harassment">{bn ? 'হয়রানি বা গালাগালি' : 'Harassment or Bullying'}</option>
                <option value="spam">{bn ? 'স্প্যাম বা প্রতারণা' : 'Spam or Scam'}</option>
                <option value="misinformation">{bn ? 'ভুয়া তথ্য' : 'Misinformation'}</option>
                <option value="other">{bn ? 'অন্যান্য' : 'Other safety concern'}</option>
              </select>
              <textarea
                rows={3}
                required
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder={bn ? 'রিপোর্টের কারণ সংক্ষেপে লিখুন...' : 'Describe why you are reporting this Story...'}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
              />
              <button
                type="submit"
                className="w-full py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
              >
                {bn ? 'রিপোর্ট জমা দিন' : 'Submit Report'}
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Desktop Next Creator Arrow */}
      {groupIdx + 1 < groups.length && (
        <button
          type="button"
          onClick={goNextGroup}
          aria-label="Next creator story"
          className="hidden md:flex items-center justify-center w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white ml-4 transition"
        >
          <ChevronRight className="w-6 h-6" />
        </button>
      )}
    </div>
  );
}
