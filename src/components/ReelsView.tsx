import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bookmark,
  Check,
  Clapperboard,
  Copy,
  CornerDownRight,
  Film,
  Flame,
  Globe,
  Hash,
  Link2,
  Loader2,
  Lock,
  MessageCircle,
  MoreHorizontal,
  Music2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Share2,
  SlidersHorizontal,
  SmilePlus,
  Sparkles,
  ThumbsUp,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { apiRequest, uploadReelMedia } from '../lib/api.ts';
import { formatRelativePostTime } from '../lib/time.ts';
import {
  ActiveActor,
  ActorType,
  Locale,
  MessengerConversation,
  MessengerInboxPayload,
  ReactionType,
  ReelCommentItem,
  ReelItem,
  ReelsCursorPayload,
  ReelTab,
  ReelVisibility,
} from '../types/somaj.ts';
import { FACEBOOK_REACTIONS, getReactionMeta } from './PostReactions.tsx';
import { VerifiedBadge } from './VerifiedBadge.tsx';

interface ReelsViewProps {
  locale: Locale;
  activeActor: ActiveActor | null;
  currentUserId: number | null;
  isSignedIn: boolean;
  initialReelId?: number | null;
  openCreateSignal?: number;
  hasOpenOverlayRef?: React.MutableRefObject<boolean>;
  closeOverlaySignal?: number;
  onClearInitialReel?: () => void;
  onExit: () => void;
  onRequireSignIn: () => void;
  onOpenProfile?: (actorType: ActorType, actorId: number) => void;
  onRefreshBootstrap?: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

const REEL_CATEGORIES = [
  { id: 'ALL', en: 'All', bn: 'সব' },
  { id: 'Food', en: 'Food', bn: 'খাবার' },
  { id: 'Travel', en: 'Travel', bn: 'ভ্রমণ' },
  { id: 'Tech', en: 'Tech', bn: 'টেক' },
  { id: 'Craft', en: 'Craft', bn: 'কারুশিল্প' },
  { id: 'Music', en: 'Music', bn: 'সংগীত' },
  { id: 'Comedy', en: 'Comedy', bn: 'কমেডি' },
  { id: 'Education', en: 'Education', bn: 'শিক্ষা' },
  { id: 'Lifestyle', en: 'Lifestyle', bn: 'লাইফস্টাইল' },
];

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.max(0, n));
}

async function captureVideoThumbnailAndDuration(
  file: File,
): Promise<{ thumbnailDataUrl: string; durationSec: number }> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;

    const cleanup = () => URL.revokeObjectURL(objectUrl);

    const captureFrame = () => {
      const durationSec = Math.min(180, Math.max(1, Math.round(video.duration || 15)));
      try {
        const w = Math.min(540, video.videoWidth || 540);
        const h = Math.min(960, video.videoHeight || 960);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
          cleanup();
          resolve({ thumbnailDataUrl: dataUrl, durationSec });
          return;
        }
      } catch {
        // fallback if canvas tainted
      }
      cleanup();
      resolve({ thumbnailDataUrl: '', durationSec });
    };

    video.onloadeddata = () => {
      if (video.duration > 0.3) {
        video.currentTime = Math.min(0.5, video.duration / 3);
      } else {
        captureFrame();
      }
    };
    video.onseeked = captureFrame;
    video.onerror = () => {
      cleanup();
      resolve({ thumbnailDataUrl: '', durationSec: 15 });
    };
    window.setTimeout(() => {
      cleanup();
      resolve({ thumbnailDataUrl: '', durationSec: 15 });
    }, 3500);
  });
}

interface ReelSlideProps {
  reel: ReelItem;
  index: number;
  isActive: boolean;
  shouldMountVideo: boolean;
  preloadMode: 'auto' | 'metadata' | 'none';
  isMuted: boolean;
  autoAdvance: boolean;
  hasNext: boolean;
  locale: Locale;
  isSignedIn: boolean;
  overlayOpen: boolean;
  onToggleMute: () => void;
  onAutoAdvanceNext: () => void;
  onReact: (reelId: number, reactionType: ReactionType) => Promise<void>;
  onOpenComments: (reel: ReelItem) => void;
  onOpenShare: (reel: ReelItem) => void;
  onToggleSave: (reel: ReelItem) => Promise<void>;
  onToggleFollow: (reel: ReelItem) => Promise<void>;
  onOpenMore: (reel: ReelItem) => void;
  onSelectHashtag: (tag: string) => void;
  onOpenProfile?: (actorType: ActorType, actorId: number) => void;
}

function ReelSlide({
  reel,
  index,
  isActive,
  shouldMountVideo,
  preloadMode,
  isMuted,
  autoAdvance,
  hasNext,
  locale,
  overlayOpen,
  onAutoAdvanceNext,
  onReact,
  onOpenComments,
  onOpenShare,
  onToggleSave,
  onToggleFollow,
  onOpenMore,
  onSelectHashtag,
  onOpenProfile,
}: ReelSlideProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  const [videoError, setVideoError] = useState<boolean>(false);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [captionExpanded, setCaptionExpanded] = useState<boolean>(false);
  const [playPulse, setPlayPulse] = useState<'play' | 'pause' | null>(null);
  const [reactTrayOpen, setReactTrayOpen] = useState<boolean>(false);

  const reactWrapRef = useRef<HTMLDivElement | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const heldPauseRef = useRef<boolean>(false);
  const pulseTimerRef = useRef<number | null>(null);
  const reactHoldTimerRef = useRef<number | null>(null);
  const reactHoldTriggeredRef = useRef<boolean>(false);

  const hasVideoSource = Boolean(reel.videoUrl);

  // Sync active/paused video state strictly
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !hasVideoSource) return;
    v.muted = isMuted;

    if (isActive && !overlayOpen) {
      setVideoError(false);
      const playPromise = v.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            setIsPlaying(true);
            setIsBuffering(false);
          })
          .catch(() => {
            // Autoplay fallback: retry muted if browser blocked unmuted autoplay
            if (!v.muted) {
              v.muted = true;
              v.play()
                .then(() => setIsPlaying(true))
                .catch(() => setIsPlaying(false));
            } else {
              setIsPlaying(false);
            }
          });
      }
    } else {
      v.pause();
      if (!isActive) {
        v.currentTime = 0;
        setProgressPct(0);
        setReactTrayOpen(false);
        setCaptionExpanded(false);
      }
      setIsPlaying(false);
    }
  }, [isActive, overlayOpen, hasVideoSource]);

  // Sync mute state immediately when user toggles sound
  useEffect(() => {
    const v = videoRef.current;
    if (v) {
      v.muted = isMuted;
    }
  }, [isMuted]);

  // Cleanup media buffer when unmounted or scrolled far away
  useEffect(() => {
    return () => {
      if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
      if (reactHoldTimerRef.current) window.clearTimeout(reactHoldTimerRef.current);
      const v = videoRef.current;
      if (v) {
        v.pause();
        v.removeAttribute('src');
        v.load();
      }
    };
  }, []);

  // Close reaction tray on outside tap
  useEffect(() => {
    if (!reactTrayOpen) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (reactWrapRef.current && !reactWrapRef.current.contains(e.target as Node)) {
        setReactTrayOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
    };
  }, [reactTrayOpen]);

  const flashPulse = (state: 'play' | 'pause') => {
    setPlayPulse(state);
    if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    pulseTimerRef.current = window.setTimeout(() => setPlayPulse(null), 550);
  };

  const togglePlayPause = () => {
    const v = videoRef.current;
    if (!v || !hasVideoSource) return;
    if (v.paused) {
      v.play()
        .then(() => {
          setIsPlaying(true);
          flashPulse('play');
        })
        .catch(() => {});
    } else {
      v.pause();
      setIsPlaying(false);
      flashPulse('pause');
    }
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Ignore if user pressed an interactive overlay button
    if ((e.target as HTMLElement).closest('button, a, input, textarea, [data-reel-interactive]')) {
      return;
    }
    heldPauseRef.current = false;
    if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
    holdTimerRef.current = window.setTimeout(() => {
      const v = videoRef.current;
      if (v && !v.paused) {
        heldPauseRef.current = true;
        v.pause();
        setIsPlaying(false);
      }
    }, 240);
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (heldPauseRef.current) {
      heldPauseRef.current = false;
      const v = videoRef.current;
      if (v && isActive && !overlayOpen) {
        v.play().then(() => setIsPlaying(true)).catch(() => {});
      }
      return;
    }
    if ((e.target as HTMLElement).closest('button, a, input, textarea, [data-reel-interactive]')) {
      return;
    }
    if (reactTrayOpen) {
      setReactTrayOpen(false);
      return;
    }
    togglePlayPause();
  };

  const handleStagePointerCancel = () => {
    if (holdTimerRef.current) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (heldPauseRef.current) {
      heldPauseRef.current = false;
      const v = videoRef.current;
      if (v && isActive && !overlayOpen) {
        v.play().then(() => setIsPlaying(true)).catch(() => {});
      }
    }
  };

  const handleRetryVideo = () => {
    const v = videoRef.current;
    if (!v) return;
    setVideoError(false);
    setIsBuffering(true);
    v.load();
    v.play()
      .then(() => {
        setIsPlaying(true);
        setIsBuffering(false);
      })
      .catch(() => {
        setIsBuffering(false);
      });
  };

  const myRxMeta = getReactionMeta(reel.myReaction);
  const captionParts = useMemo(() => {
    // Strip trailing hashtag clutter only if displayed as chips or render inline clickable hashtags
    return reel.caption.split(/(#[\p{L}\p{N}_]+)/gu);
  }, [reel.caption]);
  const isLongCaption = reel.caption.length > 88 || reel.caption.includes('\n');

  return (
    <section
      data-reel-index={index}
      aria-label={`Reel by ${reel.actorDisplayName}`}
      onPointerDown={handleStagePointerDown}
      onPointerUp={handleStagePointerUp}
      onPointerCancel={handleStagePointerCancel}
      className="relative h-dvh w-full snap-start snap-always shrink-0 overflow-hidden bg-black flex items-center justify-center"
    >
      {/* Portrait Full-Screen Video Stage (Edge-to-edge on mobile, crisp full-height 9:16 theater on desktop) */}
      <div className="relative h-dvh w-full md:w-[min(100vw,calc(100dvh*9/16))] bg-black overflow-hidden">
        {hasVideoSource && shouldMountVideo ? (
          <video
            ref={videoRef}
            src={reel.videoUrl}
            poster={reel.thumbnailUrl || undefined}
            playsInline
            muted={isMuted}
            loop={!autoAdvance || !hasNext}
            preload={preloadMode}
            onLoadStart={() => isActive && setIsBuffering(true)}
            onWaiting={() => isActive && setIsBuffering(true)}
            onCanPlay={() => setIsBuffering(false)}
            onPlaying={() => {
              setIsBuffering(false);
              setIsPlaying(true);
              setVideoError(false);
            }}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              if (v.duration > 0) {
                setProgressPct(Math.min(100, (v.currentTime / v.duration) * 100));
              }
            }}
            onEnded={() => {
              if (autoAdvance && hasNext && isActive && !overlayOpen) {
                onAutoAdvanceNext();
              }
            }}
            onError={() => {
              setIsBuffering(false);
              setVideoError(true);
            }}
            className="w-full h-full object-cover"
          />
        ) : reel.thumbnailUrl ? (
          <img
            src={reel.thumbnailUrl}
            alt={reel.caption || reel.actorDisplayName}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-slate-950 text-white/60">
            <Film className="w-12 h-12" />
          </div>
        )}

        {/* Top & Bottom Readability Scrims */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/70 via-black/25 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-black/90 via-black/45 to-transparent"
        />

        {/* Buffering Spinner */}
        {isActive && isBuffering && !videoError && (
          <div
            aria-label={locale === 'bn' ? 'লোড হচ্ছে' : 'Buffering'}
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            <span className="w-12 h-12 rounded-full bg-black/55 backdrop-blur-xs flex items-center justify-center text-white">
              <Loader2 className="w-6 h-6 animate-spin" />
            </span>
          </div>
        )}

        {/* Playback Failure Retry Overlay */}
        {videoError && (
          <div className="absolute inset-0 z-20 bg-black/80 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <AlertCircle className="w-10 h-10 text-rose-400" />
            <p className="text-sm font-medium text-white/90">
              {locale === 'bn'
                ? 'ভিডিওটি চালু করা যায়নি।'
                : 'Unable to play this Reel right now.'}
            </p>
            <button
              type="button"
              onClick={handleRetryVideo}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white text-black text-xs font-bold hover:bg-white/90 min-h-[44px]"
            >
              <RefreshCw className="w-4 h-4" />
              {locale === 'bn' ? 'আবার চেষ্টা করুন' : 'Retry'}
            </button>
          </div>
        )}

        {/* Center Play/Pause Visual Feedback */}
        {!isBuffering && !videoError && hasVideoSource && (!isPlaying || playPulse) && isActive && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span
              className={`w-16 h-16 rounded-full bg-black/55 backdrop-blur-xs text-white flex items-center justify-center transition-transform duration-150 ${
                playPulse ? 'scale-110' : 'scale-100'
              }`}
            >
              {playPulse === 'play' ? (
                <Play className="w-7 h-7 fill-white ml-0.5" />
              ) : (
                <Pause className="w-7 h-7 fill-white" />
              )}
            </span>
          </div>
        )}

        {/* Right-Side Vertical Action Bar (Facebook Reels Style) */}
        <div
          data-reel-interactive="true"
          className="absolute right-2.5 sm:right-3 bottom-[max(5.25rem,calc(env(safe-area-inset-bottom)+4.75rem))] z-20 flex flex-col items-center gap-3.5"
        >
          {/* Facebook Emoji Reaction Trigger + Picker */}
          <div ref={reactWrapRef} className="relative flex flex-col items-center">
            {reactTrayOpen && (
              <div
                role="menu"
                aria-label={locale === 'bn' ? 'ইমোজি রিয়্যাক্ট' : 'Choose reaction'}
                className="absolute right-14 top-1/2 -translate-y-1/2 z-30 flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#102A43]/95 backdrop-blur-md border border-white/20 shadow-2xl"
              >
                {FACEBOOK_REACTIONS.map((rx) => {
                  const selected = reel.myReaction === rx.type;
                  return (
                    <button
                      key={rx.type}
                      type="button"
                      role="menuitem"
                      aria-label={locale === 'bn' ? rx.labelBn : rx.labelEn}
                      onClick={() => {
                        setReactTrayOpen(false);
                        void onReact(reel.id, rx.type);
                      }}
                      className={`w-10 h-10 rounded-full flex items-center justify-center text-2xl transition-transform hover:scale-125 ${
                        selected ? 'bg-[#2563EB]/40 ring-2 ring-[#2563EB]' : 'hover:bg-white/15'
                      }`}
                    >
                      <span aria-hidden="true">{rx.emoji}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                if (reactHoldTriggeredRef.current) {
                  reactHoldTriggeredRef.current = false;
                  return;
                }
                if (reel.myReaction) {
                  void onReact(reel.id, reel.myReaction);
                } else {
                  setReactTrayOpen((v) => !v);
                }
              }}
              onPointerDown={() => {
                reactHoldTriggeredRef.current = false;
                if (reactHoldTimerRef.current) window.clearTimeout(reactHoldTimerRef.current);
                reactHoldTimerRef.current = window.setTimeout(() => {
                  reactHoldTriggeredRef.current = true;
                  setReactTrayOpen(true);
                }, 320);
              }}
              onPointerUp={() => {
                if (reactHoldTimerRef.current) {
                  window.clearTimeout(reactHoldTimerRef.current);
                  reactHoldTimerRef.current = null;
                }
              }}
              onPointerCancel={() => {
                if (reactHoldTimerRef.current) {
                  window.clearTimeout(reactHoldTimerRef.current);
                  reactHoldTimerRef.current = null;
                }
              }}
              aria-label={locale === 'bn' ? 'রিয়্যাকশন দিন' : 'React to Reel'}
              className="flex flex-col items-center gap-1 min-w-[44px] min-h-[44px] group focus:outline-none"
            >
              <span
                className={`w-11 h-11 rounded-full backdrop-blur-xs flex items-center justify-center transition-transform group-active:scale-90 ${
                  myRxMeta ? 'bg-white/25 ring-2 ring-white/75' : 'bg-black/45 hover:bg-black/65'
                }`}
              >
                {myRxMeta ? (
                  <span className="text-2xl leading-none" aria-hidden="true">
                    {myRxMeta.emoji}
                  </span>
                ) : (
                  <ThumbsUp className="w-5 h-5 text-white" />
                )}
              </span>
              <span className="text-[11px] font-bold text-white drop-shadow tabular-nums">
                {formatCompactCount(reel.totalReactions)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setReactTrayOpen((v) => !v)}
              aria-label={locale === 'bn' ? 'অন্যান্য ইমোজি দেখুন' : 'Open emoji reactions'}
              className="-mt-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-semibold text-white/80 hover:text-white bg-black/35"
            >
              <SmilePlus className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Comment Button */}
          <button
            type="button"
            onClick={() => onOpenComments(reel)}
            aria-label={locale === 'bn' ? 'মন্তব্য দেখুন' : 'Open comments'}
            className="flex flex-col items-center gap-1 min-w-[44px] min-h-[44px] group"
          >
            <span className="w-11 h-11 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-xs flex items-center justify-center transition-transform group-active:scale-90">
              <MessageCircle className="w-5 h-5 text-white" />
            </span>
            <span className="text-[11px] font-bold text-white drop-shadow tabular-nums">
              {formatCompactCount(reel.commentCount)}
            </span>
          </button>

          {/* Share Button */}
          <button
            type="button"
            onClick={() => onOpenShare(reel)}
            aria-label={locale === 'bn' ? 'শেয়ার করুন' : 'Share Reel'}
            className="flex flex-col items-center gap-1 min-w-[44px] min-h-[44px] group"
          >
            <span className="w-11 h-11 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-xs flex items-center justify-center transition-transform group-active:scale-90">
              <Share2 className="w-5 h-5 text-white" />
            </span>
            <span className="text-[11px] font-bold text-white drop-shadow tabular-nums">
              {formatCompactCount(reel.shareCount)}
            </span>
          </button>

          {/* Save / Bookmark Button */}
          <button
            type="button"
            onClick={() => void onToggleSave(reel)}
            aria-label={
              reel.isSaved
                ? locale === 'bn'
                  ? 'সংরক্ষিত রিল সরান'
                  : 'Remove from saved Reels'
                : locale === 'bn'
                ? 'রিল সংরক্ষণ করুন'
                : 'Save Reel'
            }
            className="flex flex-col items-center gap-1 min-w-[44px] min-h-[44px] group"
          >
            <span
              className={`w-11 h-11 rounded-full backdrop-blur-xs flex items-center justify-center transition-transform group-active:scale-90 ${
                reel.isSaved
                  ? 'bg-amber-500 text-white'
                  : 'bg-black/45 hover:bg-black/65 text-white'
              }`}
            >
              <Bookmark className={`w-5 h-5 ${reel.isSaved ? 'fill-white' : ''}`} />
            </span>
            <span className="text-[10px] font-semibold text-white/95 drop-shadow">
              {reel.isSaved
                ? locale === 'bn'
                  ? 'সেভড'
                  : 'Saved'
                : locale === 'bn'
                ? 'সেভ'
                : 'Save'}
            </span>
          </button>

          {/* More Options Button */}
          <button
            type="button"
            onClick={() => onOpenMore(reel)}
            aria-label={locale === 'bn' ? 'আরও অপশন' : 'More options'}
            className="w-11 h-11 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-xs flex items-center justify-center text-white transition-transform active:scale-90"
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>
        </div>

        {/* Bottom Overlay: Creator Info, Follow, Expandable Caption, Clickable Hashtags, Audio Attribution */}
        <div
          data-reel-interactive="true"
          className="absolute inset-x-0 bottom-0 z-20 px-4 pr-20 pb-[max(1.25rem,calc(env(safe-area-inset-bottom)+1rem))] space-y-2"
        >
          {/* Creator Row */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => onOpenProfile?.(reel.actorType, reel.actorId)}
              className="flex items-center gap-2 text-left group min-h-[40px]"
            >
              <span className="w-10 h-10 rounded-full overflow-hidden ring-2 ring-white/85 bg-[#102A43] text-white font-bold text-sm flex items-center justify-center shrink-0">
                {reel.authorAvatarUrl ? (
                  <img
                    src={reel.authorAvatarUrl}
                    alt={reel.actorDisplayName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  reel.actorDisplayName.charAt(0).toUpperCase()
                )}
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-bold text-white drop-shadow">
                  <span className="truncate max-w-[165px] group-hover:underline">
                    {reel.actorDisplayName}
                  </span>
                  {reel.authorVerified && <VerifiedBadge size="xs" locale={locale} />}
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-white/75 drop-shadow">
                  <span>{formatRelativePostTime(reel.createdAt, locale)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-0.5">
                    {reel.visibility === 'ONLY_ME' ? (
                      <Lock className="w-3 h-3" />
                    ) : reel.visibility === 'CONNECTIONS' ? (
                      <Users className="w-3 h-3" />
                    ) : (
                      <Globe className="w-3 h-3" />
                    )}
                    {reel.category}
                  </span>
                </div>
              </div>
            </button>

            {!reel.isOwn && (
              <button
                type="button"
                onClick={() => void onToggleFollow(reel)}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors min-h-[34px] ${
                  reel.isFollowingAuthor
                    ? 'bg-white/20 text-white border border-white/30'
                    : 'bg-[#2563EB] hover:bg-blue-600 text-white'
                }`}
              >
                {reel.isFollowingAuthor ? (
                  <>
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>{locale === 'bn' ? 'ফলোয়িং' : 'Following'}</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{locale === 'bn' ? 'ফলো' : 'Follow'}</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Caption + Expandable See More + Inline Clickable Hashtags */}
          {reel.caption && (
            <div className="text-[13px] sm:text-sm text-white/95 leading-snug drop-shadow max-w-md">
              <p className={captionExpanded ? 'whitespace-pre-line' : 'line-clamp-2'}>
                {captionParts.map((part, idx) =>
                  part.startsWith('#') && part.length > 1 ? (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => onSelectHashtag(part)}
                      className="font-bold text-blue-300 hover:underline mr-1 inline"
                    >
                      {part}
                    </button>
                  ) : (
                    <React.Fragment key={idx}>{part}</React.Fragment>
                  ),
                )}
              </p>
              {isLongCaption && (
                <button
                  type="button"
                  onClick={() => setCaptionExpanded((v) => !v)}
                  className="mt-0.5 text-xs font-bold text-white/80 hover:text-white"
                >
                  {captionExpanded
                    ? locale === 'bn'
                      ? 'কম দেখুন'
                      : 'See less'
                    : locale === 'bn'
                    ? 'আরও দেখুন...'
                    : 'See more'}
                </button>
              )}
            </div>
          )}

          {/* Extra Hashtags not already inline */}
          {reel.hashtags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {reel.hashtags.slice(0, 4).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onSelectHashtag(tag)}
                  className="text-[11px] font-semibold text-white/90 bg-white/15 hover:bg-white/25 backdrop-blur-xs px-2 py-0.5 rounded-md transition-colors"
                >
                  {tag}
                </button>
              ))}
            </div>
          )}

          {/* Audio Attribution */}
          <div className="flex items-center gap-2 text-xs text-white/90 drop-shadow">
            <span className="w-6 h-6 rounded-full bg-white/15 backdrop-blur-xs flex items-center justify-center shrink-0">
              <Music2 className="w-3.5 h-3.5" />
            </span>
            <span className="truncate font-medium">
              {reel.audioTrack || (locale === 'bn' ? 'অরিজিনাল অডিও' : 'Original Audio')}
            </span>
            {!reel.audioTrack?.toLowerCase().includes('original') && (
              <span className="text-[10px] text-white/70 shrink-0">
                · {locale === 'bn' ? 'অডিও' : 'Audio'}
              </span>
            )}
          </div>
        </div>

        {/* Interactive Thin Progress Bar at Bottom Edge */}
        {hasVideoSource && (
          <div
            data-reel-interactive="true"
            role="slider"
            aria-label={locale === 'bn' ? 'ভিডিও অগ্রগতি' : 'Video progress'}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progressPct)}
            tabIndex={0}
            onClick={(e) => {
              const v = videoRef.current;
              if (!v || !v.duration) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
              v.currentTime = ratio * v.duration;
              setProgressPct(ratio * 100);
            }}
            className="absolute inset-x-0 bottom-[env(safe-area-inset-bottom)] z-30 h-3 flex items-end cursor-pointer group"
          >
            <div className="w-full h-0.5 group-hover:h-1.5 bg-white/25 transition-all">
              <div
                className="h-full bg-white transition-[width] duration-75"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export function ReelsView({
  locale,
  activeActor,
  currentUserId,
  isSignedIn,
  initialReelId,
  openCreateSignal = 0,
  hasOpenOverlayRef,
  closeOverlaySignal = 0,
  onClearInitialReel,
  onExit,
  onRequireSignIn,
  onOpenProfile,
  onRefreshBootstrap,
  onToast,
}: ReelsViewProps) {
  const [activeTab, setActiveTab] = useState<ReelTab>('for_you');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [activeHashtag, setActiveHashtag] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterDrawerOpen, setFilterDrawerOpen] = useState<boolean>(false);

  const [reels, setReels] = useState<ReelItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [activeIndex, setActiveIndex] = useState<number>(0);

  // Global Theater Controls
  const [isMuted, setIsMuted] = useState<boolean>(true);
  const [autoAdvance, setAutoAdvance] = useState<boolean>(true);

  // Comments Bottom Sheet
  const [commentsReel, setCommentsReel] = useState<ReelItem | null>(null);
  const [commentsLoading, setCommentsLoading] = useState<boolean>(false);
  const [comments, setComments] = useState<ReelCommentItem[]>([]);
  const [commentBody, setCommentBody] = useState<string>('');
  const [commentSubmitting, setCommentSubmitting] = useState<boolean>(false);
  const [replyTarget, setReplyTarget] = useState<{
    parentCommentId: number;
    replyToCommentId: number;
    authorName: string;
  } | null>(null);
  const [openCommentReactId, setOpenCommentReactId] = useState<number | null>(null);

  // Share Sheet
  const [shareModalReel, setShareModalReel] = useState<ReelItem | null>(null);
  const [shareNote, setShareNote] = useState<string>('');
  const [shareVisibility, setShareVisibility] = useState<'PUBLIC' | 'CONNECTIONS'>('PUBLIC');
  const [sharingBusy, setSharingBusy] = useState<boolean>(false);
  const [messengerOpen, setMessengerOpen] = useState<boolean>(false);
  const [messengerConvos, setMessengerConvos] = useState<MessengerConversation[]>([]);
  const [loadingConvos, setLoadingConvos] = useState<boolean>(false);
  const [sentConvIds, setSentConvIds] = useState<Set<number>>(new Set());

  // More Options Sheet
  const [moreOptionsReel, setMoreOptionsReel] = useState<ReelItem | null>(null);

  // Create Reel Modal
  const [createOpen, setCreateOpen] = useState<boolean>(false);
  const [uploadingVideo, setUploadingVideo] = useState<boolean>(false);
  const [uploadingThumb, setUploadingThumb] = useState<boolean>(false);
  const [newVideoUrl, setNewVideoUrl] = useState<string>('');
  const [newThumbnailUrl, setNewThumbnailUrl] = useState<string>('');
  const [newCaption, setNewCaption] = useState<string>('');
  const [newCategory, setNewCategory] = useState<string>('Lifestyle');
  const [newAudioTrack, setNewAudioTrack] = useState<string>('Original Audio');
  const [newDurationSec, setNewDurationSec] = useState<number>(15);
  const [newVisibility, setNewVisibility] = useState<ReelVisibility>('PUBLIC');
  const [creatingReel, setCreatingReel] = useState<boolean>(false);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const viewedIdsRef = useRef<Set<number>>(new Set());

  const anyOverlayOpen = Boolean(
    commentsReel || shareModalReel || createOpen || moreOptionsReel || filterDrawerOpen,
  );

  // Inform App.tsx whether an overlay is open for Browser/Android Back handling
  useEffect(() => {
    if (hasOpenOverlayRef) {
      hasOpenOverlayRef.current = anyOverlayOpen;
    }
  }, [anyOverlayOpen, hasOpenOverlayRef]);

  // Close topmost overlay when App.tsx sends a Back signal
  useEffect(() => {
    if (closeOverlaySignal === 0) return;
    if (createOpen) {
      setCreateOpen(false);
    } else if (shareModalReel) {
      setShareModalReel(null);
    } else if (commentsReel) {
      setCommentsReel(null);
      setReplyTarget(null);
    } else if (moreOptionsReel) {
      setMoreOptionsReel(null);
    } else if (filterDrawerOpen) {
      setFilterDrawerOpen(false);
    }
  }, [closeOverlaySignal]);

  const scrollToIndex = useCallback((idx: number, smooth = true) => {
    const container = scrollerRef.current;
    if (!container) return;
    const clamped = Math.max(0, idx);
    const targetEl = container.querySelector<HTMLElement>(`[data-reel-index="${clamped}"]`);
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    } else {
      container.scrollTo({
        top: clamped * container.clientHeight,
        behavior: smooth ? 'smooth' : 'auto',
      });
    }
  }, []);

  const loadInitialReels = useCallback(
    async (focusId?: number | null) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          tab: activeTab,
          category: selectedCategory,
          limit: '6',
        });
        if (searchQuery.trim()) params.set('q', searchQuery.trim());
        if (activeHashtag.trim()) params.set('hashtag', activeHashtag.trim());

        const [feedRes, singleRes] = await Promise.all([
          apiRequest<ReelsCursorPayload>(`/reels?${params.toString()}`, {
            actor: activeActor,
            locale,
          }),
          focusId
            ? apiRequest<{ reel: ReelItem }>(`/reels/${focusId}`, {
                actor: activeActor,
                locale,
              }).catch(() => null)
            : Promise.resolve(null),
        ]);

        let list = feedRes.reels ?? [];
        let targetIdx = 0;

        if (focusId) {
          const existingIdx = list.findIndex((r) => r.id === focusId);
          if (existingIdx >= 0) {
            targetIdx = existingIdx;
          } else if (singleRes?.reel) {
            list = [singleRes.reel, ...list];
            targetIdx = 0;
          } else {
            onToast(
              locale === 'bn'
                ? 'এই রিলটি পাওয়া যায়নি বা প্রাইভেট।'
                : 'This Reel is unavailable or private.',
              'error',
            );
          }
          onClearInitialReel?.();
        }

        setReels(list);
        setNextCursor(feedRes.nextCursor ?? null);
        setHasMore(Boolean(feedRes.hasMore));
        setActiveIndex(targetIdx);

        window.requestAnimationFrame(() => {
          if (targetIdx > 0) {
            scrollToIndex(targetIdx, false);
          } else if (scrollerRef.current) {
            scrollerRef.current.scrollTo({ top: 0, behavior: 'auto' });
          }
        });
      } catch (err) {
        onToast(
          err instanceof Error
            ? err.message
            : locale === 'bn'
            ? 'রিলস লোড করা যায়নি।'
            : 'Failed to load Reels.',
          'error',
        );
      } finally {
        setLoading(false);
      }
    },
    [
      activeActor,
      activeHashtag,
      activeTab,
      locale,
      onClearInitialReel,
      onToast,
      scrollToIndex,
      searchQuery,
      selectedCategory,
    ],
  );

  const loadMoreReels = useCallback(async () => {
    if (!hasMore || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const params = new URLSearchParams({
        tab: activeTab,
        category: selectedCategory,
        limit: '6',
        cursor: nextCursor,
      });
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (activeHashtag.trim()) params.set('hashtag', activeHashtag.trim());

      const res = await apiRequest<ReelsCursorPayload>(`/reels?${params.toString()}`, {
        actor: activeActor,
        locale,
      });
      setReels((prev) => {
        const seen = new Set(prev.map((r) => r.id));
        const fresh = (res.reels ?? []).filter((r) => !seen.has(r.id));
        return [...prev, ...fresh];
      });
      setNextCursor(res.nextCursor ?? null);
      setHasMore(Boolean(res.hasMore));
    } catch {
      // silent pagination retry on next scroll
    } finally {
      setLoadingMore(false);
    }
  }, [activeActor, activeHashtag, activeTab, hasMore, loadingMore, locale, nextCursor, searchQuery, selectedCategory]);

  useEffect(() => {
    void loadInitialReels(initialReelId);
  }, [activeTab, selectedCategory, activeHashtag]);

  useEffect(() => {
    if (openCreateSignal > 0) {
      if (!isSignedIn) {
        onRequireSignIn();
      } else {
        setCreateOpen(true);
      }
    }
  }, [openCreateSignal, isSignedIn, onRequireSignIn]);

  // IntersectionObserver detects active full-screen Reel page accurately
  useEffect(() => {
    const container = scrollerRef.current;
    if (!container || reels.length === 0) return;

    const slides = Array.from(container.querySelectorAll<HTMLElement>('[data-reel-index]'));
    if (slides.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx = -1;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
            const raw = entry.target.getAttribute('data-reel-index');
            const parsed = raw ? Number(raw) : -1;
            if (parsed >= 0) {
              bestIdx = parsed;
              bestRatio = entry.intersectionRatio;
            }
          }
        }
        if (bestIdx >= 0 && bestRatio >= 0.55) {
          setActiveIndex(bestIdx);
        }
      },
      {
        root: container,
        threshold: [0.55, 0.75, 0.9],
      },
    );

    for (const el of slides) {
      observer.observe(el);
    }
    return () => observer.disconnect();
  }, [reels.length]);

  // Trigger cursor pagination as user approaches the end of loaded Reels
  useEffect(() => {
    if (reels.length > 0 && activeIndex >= reels.length - 2 && hasMore && !loadingMore) {
      void loadMoreReels();
    }
  }, [activeIndex, reels.length, hasMore, loadingMore, loadMoreReels]);

  // Record view once after 1.5s of active viewing
  const activeReel = reels[activeIndex] ?? null;
  useEffect(() => {
    if (!activeReel) return;
    const timer = window.setTimeout(() => {
      if (!viewedIdsRef.current.has(activeReel.id)) {
        viewedIdsRef.current.add(activeReel.id);
        void apiRequest<{ id: number; viewCount: number }>(`/reels/${activeReel.id}/view`, {
          method: 'POST',
          actor: activeActor,
          locale,
        })
          .then((res) => {
            setReels((prev) =>
              prev.map((r) => (r.id === res.id ? { ...r, viewCount: res.viewCount } : r)),
            );
          })
          .catch(() => {});
      }
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [activeReel?.id]);

  // Keyboard Navigation (Up/Down, M mute, Escape closes overlays then exits)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (e.key === 'Escape') {
        if (createOpen) setCreateOpen(false);
        else if (shareModalReel) setShareModalReel(null);
        else if (commentsReel) {
          setCommentsReel(null);
          setReplyTarget(null);
        } else if (moreOptionsReel) setMoreOptionsReel(null);
        else if (filterDrawerOpen) setFilterDrawerOpen(false);
        else onExit();
        return;
      }
      if (inInput || anyOverlayOpen) return;

      if (e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        if (activeIndex < reels.length - 1) scrollToIndex(activeIndex + 1);
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        if (activeIndex > 0) scrollToIndex(activeIndex - 1);
      } else if (e.key.toLowerCase() === 'm') {
        setIsMuted((m) => !m);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    activeIndex,
    anyOverlayOpen,
    commentsReel,
    createOpen,
    filterDrawerOpen,
    moreOptionsReel,
    onExit,
    reels.length,
    scrollToIndex,
    shareModalReel,
  ]);

  const handleReact = async (reelId: number, reactionType: ReactionType) => {
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    try {
      const res = await apiRequest<{ reel: ReelItem }>(`/reels/${reelId}/react`, {
        method: 'POST',
        body: { reactionType },
        actor: activeActor,
        locale,
      });
      setReels((prev) => prev.map((r) => (r.id === res.reel.id ? res.reel : r)));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to react.', 'error');
    }
  };

  const handleToggleSave = async (reel: ReelItem) => {
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    try {
      const res = await apiRequest<{ isSaved: boolean }>(`/reels/${reel.id}/save`, {
        method: 'POST',
        actor: activeActor,
        locale,
      });
      setReels((prev) =>
        prev.map((r) => (r.id === reel.id ? { ...r, isSaved: res.isSaved } : r)),
      );
      onToast(
        res.isSaved
          ? locale === 'bn'
            ? 'রিলটি সেভ করা হয়েছে।'
            : 'Saved to your Reels.'
          : locale === 'bn'
          ? 'সেভ তালিকা থেকে সরানো হয়েছে।'
          : 'Removed from saved Reels.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update save.', 'error');
    }
  };

  const handleToggleFollow = async (reel: ReelItem) => {
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    try {
      const res = await apiRequest<{ following: boolean }>(
        `/profiles/${reel.actorType}/${reel.actorId}/follow`,
        {
          method: 'POST',
          actor: activeActor,
          locale,
        },
      );
      setReels((prev) =>
        prev.map((r) =>
          r.authorUserId === reel.authorUserId ? { ...r, isFollowingAuthor: res.following } : r,
        ),
      );
      onToast(
        res.following
          ? locale === 'bn'
            ? `${reel.actorDisplayName}-কে ফলো করা হয়েছে।`
            : `Following ${reel.actorDisplayName}`
          : locale === 'bn'
          ? `${reel.actorDisplayName}-কে আনফলো করা হয়েছে।`
          : `Unfollowed ${reel.actorDisplayName}`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to toggle follow.', 'error');
    }
  };

  const openCommentsForReel = async (reel: ReelItem) => {
    setCommentsReel(reel);
    setReplyTarget(null);
    setCommentsLoading(true);
    setComments([]);
    try {
      const res = await apiRequest<{ comments: ReelCommentItem[] }>(`/reels/${reel.id}/comments`, {
        actor: activeActor,
        locale,
      });
      setComments(res.comments ?? []);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load comments.', 'error');
    } finally {
      setCommentsLoading(false);
    }
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentsReel) return;
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    const clean = commentBody.trim();
    if (!clean) return;
    setCommentSubmitting(true);
    try {
      const res = await apiRequest<{ comment: ReelCommentItem; commentCount: number }>(
        `/reels/${commentsReel.id}/comments`,
        {
          method: 'POST',
          body: {
            body: clean,
            parentCommentId: replyTarget?.parentCommentId ?? null,
            replyToCommentId: replyTarget?.replyToCommentId ?? null,
            replyToAuthorName: replyTarget?.authorName ?? '',
            actorType: activeActor?.actorType,
            actorId: activeActor?.actorId,
          },
          actor: activeActor,
          locale,
        },
      );

      if (replyTarget) {
        setComments((prev) =>
          prev.map((c) =>
            c.id === replyTarget.parentCommentId
              ? { ...c, replies: [...(c.replies ?? []), res.comment] }
              : c,
          ),
        );
      } else {
        setComments((prev) => [res.comment, ...prev]);
      }

      setReels((prev) =>
        prev.map((r) => (r.id === commentsReel.id ? { ...r, commentCount: res.commentCount } : r)),
      );
      setCommentsReel((prev) => (prev ? { ...prev, commentCount: res.commentCount } : prev));
      setCommentBody('');
      setReplyTarget(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to post comment.', 'error');
    } finally {
      setCommentSubmitting(false);
    }
  };

  const handleReactComment = async (commentId: number, reactionType: ReactionType) => {
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    setOpenCommentReactId(null);
    try {
      const res = await apiRequest<{
        commentId: number;
        reactionCounts: ReelCommentItem['reactionCounts'];
        totalReactions: number;
        myReaction: ReactionType | null;
      }>(`/reels/comments/${commentId}/react`, {
        method: 'POST',
        body: { reactionType },
        actor: activeActor,
        locale,
      });

      const patchComment = (c: ReelCommentItem): ReelCommentItem => ({
        ...(c.id === res.commentId
          ? {
              ...c,
              reactionCounts: res.reactionCounts,
              totalReactions: res.totalReactions,
              myReaction: res.myReaction,
            }
          : c),
        replies: (c.replies ?? []).map(patchComment),
      });

      setComments((prev) => prev.map(patchComment));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to react to comment.', 'error');
    }
  };

  const openShareSheet = (reel: ReelItem) => {
    setShareModalReel(reel);
    setShareNote('');
    setShareVisibility('PUBLIC');
    setMessengerOpen(false);
    setSentConvIds(new Set());
  };

  const handleCopyReelLink = async (reel: ReelItem) => {
    const shareUrl = `${window.location.origin}/?reel=${reel.id}`;
    try {
      await navigator.clipboard?.writeText(shareUrl);
      if (isSignedIn) {
        const res = await apiRequest<{ reel: ReelItem }>(`/reels/${reel.id}/share`, {
          method: 'POST',
          body: { mode: 'COPY_LINK' },
          actor: activeActor,
          locale,
        });
        setReels((prev) => prev.map((r) => (r.id === res.reel.id ? res.reel : r)));
      }
      onToast(locale === 'bn' ? 'রিলের লিংক কপি হয়েছে!' : 'Reel link copied!');
    } catch {
      onToast(locale === 'bn' ? 'লিংক কপি করা যায়নি।' : 'Could not copy link.', 'error');
    }
  };

  const handleShareToFeed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shareModalReel) return;
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    setSharingBusy(true);
    try {
      const res = await apiRequest<{ reel: ReelItem }>(`/reels/${shareModalReel.id}/share`, {
        method: 'POST',
        body: { mode: 'TIMELINE', note: shareNote, visibility: shareVisibility },
        actor: activeActor,
        locale,
      });
      setReels((prev) => prev.map((r) => (r.id === res.reel.id ? res.reel : r)));
      setShareModalReel(null);
      setShareNote('');
      await onRefreshBootstrap?.();
      onToast(locale === 'bn' ? 'রিলটি আপনার ফিডে শেয়ার হয়েছে!' : 'Shared Reel to your Feed!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to share reel.', 'error');
    } finally {
      setSharingBusy(false);
    }
  };

  const handleOpenMessengerShare = async () => {
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    setMessengerOpen((v) => !v);
    if (messengerConvos.length === 0) {
      setLoadingConvos(true);
      try {
        const inbox = await apiRequest<MessengerInboxPayload>('/messenger/inbox?tab=all', {
          actor: activeActor,
          locale,
        });
        setMessengerConvos(inbox.conversations ?? []);
      } catch {
        onToast(locale === 'bn' ? 'চ্যাট তালিকা পাওয়া যায়নি।' : 'Could not load conversations.', 'error');
      } finally {
        setLoadingConvos(false);
      }
    }
  };

  const handleSendReelToConversation = async (convId: number) => {
    if (!shareModalReel || !isSignedIn) return;
    const shareUrl = `${window.location.origin}/?reel=${shareModalReel.id}`;
    try {
      await apiRequest(`/messenger/conversations/${convId}/messages`, {
        method: 'POST',
        body: {
          messageType: 'TEXT',
          body: `🎬 ${shareModalReel.actorDisplayName}: ${shareModalReel.caption || 'SOMAJ Reel'}\n${shareUrl}`,
          sourceLocale: locale,
        },
        actor: activeActor,
        locale,
      });
      const res = await apiRequest<{ reel: ReelItem }>(`/reels/${shareModalReel.id}/share`, {
        method: 'POST',
        body: { mode: 'MESSENGER' },
        actor: activeActor,
        locale,
      });
      setReels((prev) => prev.map((r) => (r.id === res.reel.id ? res.reel : r)));
      setSentConvIds((prev) => new Set(prev).add(convId));
      onToast(locale === 'bn' ? 'মেসেঞ্জারে পাঠানো হয়েছে।' : 'Sent in Messenger.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to send in Messenger.', 'error');
    }
  };

  const handleDeleteReel = async (reel: ReelItem) => {
    try {
      await apiRequest(`/reels/${reel.id}`, {
        method: 'DELETE',
        actor: activeActor,
        locale,
      });
      setMoreOptionsReel(null);
      setReels((prev) => prev.filter((r) => r.id !== reel.id));
      onToast(locale === 'bn' ? 'রিলটি মুছে ফেলা হয়েছে।' : 'Reel deleted.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete reel.', 'error');
    }
  };

  const handleVideoUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    if (file.size > 32 * 1024 * 1024) {
      onToast(locale === 'bn' ? 'সর্বোচ্চ ৩২MB ভিডিও আপলোড করা যাবে।' : 'Video must be under 32MB.', 'error');
      return;
    }
    setUploadingVideo(true);
    try {
      const [uploaded, meta] = await Promise.all([
        uploadReelMedia(file),
        captureVideoThumbnailAndDuration(file),
      ]);
      setNewVideoUrl(uploaded.url);
      setNewDurationSec(meta.durationSec);
      if (meta.thumbnailDataUrl && !newThumbnailUrl) {
        setNewThumbnailUrl(meta.thumbnailDataUrl);
      }
      onToast(locale === 'bn' ? 'ভিডিও আপলোড সম্পন্ন হয়েছে!' : 'Video uploaded!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setUploadingVideo(false);
    }
  };

  const handleThumbUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    setUploadingThumb(true);
    try {
      const uploaded = await uploadReelMedia(file);
      setNewThumbnailUrl(uploaded.url);
      onToast(locale === 'bn' ? 'থাম্বনেইল আপলোড হয়েছে।' : 'Thumbnail uploaded.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Thumbnail upload failed.', 'error');
    } finally {
      setUploadingThumb(false);
    }
  };

  const handleCreateReel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    if (!newVideoUrl && !newThumbnailUrl) {
      onToast(
        locale === 'bn'
          ? 'প্রথমে একটি ভার্টিক্যাল ভিডিও আপলোড করুন।'
          : 'Upload a vertical video first.',
        'error',
      );
      return;
    }
    setCreatingReel(true);
    try {
      const res = await apiRequest<{ reel: ReelItem }>('/reels', {
        method: 'POST',
        body: {
          caption: newCaption.trim(),
          category: newCategory,
          audioTrack: newAudioTrack.trim() || 'Original Audio',
          mediaType: newVideoUrl ? 'VIDEO' : 'PHOTO_REEL',
          videoUrl: newVideoUrl,
          thumbnailUrl: newThumbnailUrl,
          durationSec: Math.min(180, Math.max(1, newDurationSec)),
          visibility: newVisibility,
          actorType: activeActor?.actorType,
          actorId: activeActor?.actorId,
        },
        actor: activeActor,
        locale,
      });

      setCreateOpen(false);
      setNewVideoUrl('');
      setNewThumbnailUrl('');
      setNewCaption('');
      setNewAudioTrack('Original Audio');
      setNewDurationSec(15);
      setNewVisibility('PUBLIC');

      setReels((prev) => [res.reel, ...prev.filter((r) => r.id !== res.reel.id)]);
      setActiveIndex(0);
      window.requestAnimationFrame(() => scrollToIndex(0, false));
      onToast(locale === 'bn' ? 'আপনার নতুন রিল প্রকাশিত হয়েছে!' : 'Your Reel is live!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to publish reel.', 'error');
    } finally {
      setCreatingReel(false);
    }
  };

  const tabItems: Array<{ id: ReelTab; en: string; bn: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'for_you', en: 'For You', bn: 'আপনার জন্য', icon: Sparkles },
    { id: 'trending', en: 'Trending', bn: 'ট্রেন্ডিং', icon: Flame },
    { id: 'following', en: 'Following', bn: 'ফলোয়িং', icon: Users },
    { id: 'saved', en: 'Saved', bn: 'সংরক্ষিত', icon: Bookmark },
    { id: 'my_reels', en: 'Mine', bn: 'আমার রিল', icon: Film },
  ];

  const extractedPreviewTags = useMemo(() => {
    const matches = newCaption.match(/#[\p{L}\p{N}_]{1,40}/gu) ?? [];
    return Array.from(new Set(matches));
  }, [newCaption]);

  return (
    <div
      role="region"
      aria-label={locale === 'bn' ? 'রিলস ফুল-স্ক্রিন ভিউয়ার' : 'Reels full-screen viewer'}
      className="fixed inset-0 z-40 bg-black text-white overflow-hidden select-none"
    >
      {/* Top Translucent Reels Overlay */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-30 pt-[max(0.75rem,env(safe-area-inset-top))] px-3 sm:px-5 pb-3 flex items-center justify-between gap-2">
        {/* Left: Back + Title */}
        <div className="pointer-events-auto flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onExit}
            aria-label={locale === 'bn' ? 'ফিডে ফিরে যান' : 'Exit Reels'}
            className="w-11 h-11 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-xs flex items-center justify-center text-white transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <span className="font-display text-base sm:text-lg font-extrabold tracking-tight text-white drop-shadow">
            {locale === 'bn' ? 'রিলস' : 'Reels'}
          </span>
        </div>

        {/* Center: Compact Feed Mode Switcher */}
        <nav
          aria-label="Reels feed tabs"
          className="pointer-events-auto flex items-center gap-1 overflow-x-auto max-w-[54vw] sm:max-w-none bg-black/45 backdrop-blur-md border border-white/15 rounded-full p-1 no-scrollbar"
        >
          {tabItems.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-white text-black shadow-xs'
                    : 'text-white/80 hover:text-white hover:bg-white/10'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{locale === 'bn' ? tab.bn : tab.en}</span>
              </button>
            );
          })}
        </nav>

        {/* Right: Mute, Filter, Create Reel */}
        <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsMuted((m) => !m)}
            aria-label={isMuted ? 'Unmute video' : 'Mute video'}
            title={isMuted ? 'Unmute (M)' : 'Mute (M)'}
            className="w-11 h-11 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-xs flex items-center justify-center text-white"
          >
            {isMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={() => setFilterDrawerOpen(true)}
            aria-label={locale === 'bn' ? 'ক্যাটাগরি ও সার্চ' : 'Filter & search Reels'}
            className={`w-11 h-11 rounded-full backdrop-blur-xs flex items-center justify-center text-white ${
              selectedCategory !== 'ALL' || searchQuery || activeHashtag
                ? 'bg-[#2563EB]'
                : 'bg-black/45 hover:bg-black/65'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (!isSignedIn) onRequireSignIn();
              else setCreateOpen(true);
            }}
            aria-label={locale === 'bn' ? 'নতুন রিল তৈরি করুন' : 'Create Reel'}
            className="inline-flex items-center gap-1.5 h-11 px-3 sm:px-4 rounded-full bg-[#2563EB] hover:bg-blue-600 text-white text-xs font-bold shadow-lg"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">{locale === 'bn' ? 'তৈরি' : 'Create'}</span>
          </button>
        </div>
      </header>

      {/* Active Hashtag / Category Clear Banner */}
      {(activeHashtag || selectedCategory !== 'ALL' || searchQuery) && (
        <div className="fixed top-[max(4.25rem,calc(env(safe-area-inset-top)+3.5rem))] left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/75 backdrop-blur-md border border-white/20 text-xs">
          <Hash className="w-3.5 h-3.5 text-blue-400" />
          <span className="font-semibold">
            {[activeHashtag, selectedCategory !== 'ALL' ? selectedCategory : '', searchQuery]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <button
            type="button"
            onClick={() => {
              setActiveHashtag('');
              setSelectedCategory('ALL');
              setSearchQuery('');
              void loadInitialReels();
            }}
            aria-label="Clear active filter"
            className="p-0.5 rounded-full hover:bg-white/20"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Vertical Scroll-Snap Reels Pager */}
      <div
        ref={scrollerRef}
        className={`h-dvh w-full snap-y snap-mandatory overscroll-y-contain touch-pan-y no-scrollbar ${
          anyOverlayOpen ? 'overflow-y-hidden' : 'overflow-y-scroll'
        }`}
      >
        {loading ? (
          <div className="h-dvh w-full flex flex-col items-center justify-center gap-3 bg-black">
            <Loader2 className="w-9 h-9 animate-spin text-[#2563EB]" />
            <p className="text-xs font-medium text-white/75">
              {locale === 'bn' ? 'রিলস লোড হচ্ছে...' : 'Loading Reels...'}
            </p>
          </div>
        ) : reels.length === 0 ? (
          <div className="h-dvh w-full flex flex-col items-center justify-center gap-4 p-8 text-center bg-black">
            <Clapperboard className="w-12 h-12 text-white/50" />
            <div className="space-y-1 max-w-xs">
              <p className="text-base font-bold text-white">
                {locale === 'bn' ? 'এই বিভাগে কোনো রিল পাওয়া যায়নি' : 'No Reels found here yet'}
              </p>
              <p className="text-xs text-white/65">
                {locale === 'bn'
                  ? 'নতুন রিল তৈরি করুন অথবা অন্য ট্যাব দেখুন।'
                  : 'Switch tabs or publish a vertical video Reel.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {activeTab !== 'for_you' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('for_you')}
                  className="px-4 py-2.5 rounded-full bg-white/15 hover:bg-white/25 text-xs font-bold min-h-[44px]"
                >
                  {locale === 'bn' ? 'For You দেখুন' : 'Back to For You'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!isSignedIn) onRequireSignIn();
                  else setCreateOpen(true);
                }}
                className="px-4 py-2.5 rounded-full bg-[#2563EB] text-white text-xs font-bold min-h-[44px]"
              >
                {locale === 'bn' ? '+ রিল আপলোড করুন' : '+ Create Reel'}
              </button>
            </div>
          </div>
        ) : (
          reels.map((reel, idx) => {
            const dist = idx - activeIndex;
            const shouldMountVideo = dist >= -1 && dist <= 2;
            const preloadMode: 'auto' | 'metadata' | 'none' =
              dist === 0 ? 'auto' : dist === 1 ? 'metadata' : 'none';

            return (
              <ReelSlide
                key={reel.id}
                reel={reel}
                index={idx}
                isActive={idx === activeIndex}
                shouldMountVideo={shouldMountVideo}
                preloadMode={preloadMode}
                isMuted={isMuted}
                autoAdvance={autoAdvance}
                hasNext={idx < reels.length - 1}
                locale={locale}
                isSignedIn={isSignedIn}
                overlayOpen={anyOverlayOpen}
                onToggleMute={() => setIsMuted((m) => !m)}
                onAutoAdvanceNext={() => scrollToIndex(idx + 1)}
                onReact={handleReact}
                onOpenComments={(r) => void openCommentsForReel(r)}
                onOpenShare={openShareSheet}
                onToggleSave={handleToggleSave}
                onToggleFollow={handleToggleFollow}
                onOpenMore={(r) => setMoreOptionsReel(r)}
                onSelectHashtag={(tag) => setActiveHashtag(tag)}
                onOpenProfile={(actorType, actorId) => {
                  onExit();
                  onOpenProfile?.(actorType, actorId);
                }}
              />
            );
          })
        )}
      </div>

      {/* Category & Search Filter Sheet */}
      {filterDrawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={locale === 'bn' ? 'রিলস ফিল্টার' : 'Filter Reels'}
          className="fixed inset-0 z-40 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setFilterDrawerOpen(false)}
        >
          <div
            className="w-full sm:max-w-md bg-[#102A43] border border-white/15 rounded-t-3xl sm:rounded-2xl p-5 space-y-4 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">
                {locale === 'bn' ? 'রিলস খুঁজুন ও ফিল্টার করুন' : 'Search & Filter Reels'}
              </h2>
              <button
                type="button"
                onClick={() => setFilterDrawerOpen(false)}
                aria-label="Close filter sheet"
                className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setFilterDrawerOpen(false);
                void loadInitialReels();
              }}
              className="relative flex gap-2"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-white/60 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={locale === 'bn' ? 'ক্যাপশন, হ্যাশট্যাগ বা ক্রিয়েটর...' : 'Caption, #hashtag, or creator...'}
                  className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl bg-black/40 border border-white/15 text-white placeholder:text-white/50 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-[#2563EB] text-xs font-bold"
              >
                {locale === 'bn' ? 'খুঁজুন' : 'Apply'}
              </button>
            </form>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-white/70">
                {locale === 'bn' ? 'ক্যাটাগরি' : 'Categories'}
              </div>
              <div className="flex flex-wrap gap-2">
                {REEL_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(cat.id);
                      setFilterDrawerOpen(false);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      selectedCategory === cat.id
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-white/10 text-white/85 hover:bg-white/20'
                    }`}
                  >
                    {locale === 'bn' ? cat.bn : cat.en}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Comments Bottom Sheet (Video stays visible dimmed behind; replies + reactions supported) */}
      {commentsReel && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={locale === 'bn' ? 'রিল মন্তব্য' : 'Reel comments'}
          className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            setCommentsReel(null);
            setReplyTarget(null);
          }}
        >
          <div
            onWheel={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg bg-white dark:bg-[#102A43] text-[#172B4D] dark:text-white rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-[#243B53] shadow-2xl flex flex-col max-h-[75dvh]"
          >
            {/* Sheet Header */}
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#243B53] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-[#2563EB]" />
                <h2 className="text-sm font-bold">
                  {commentsReel.commentCount} {locale === 'bn' ? 'মন্তব্য' : 'Comments'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCommentsReel(null);
                  setReplyTarget(null);
                }}
                aria-label="Close comments"
                className="w-9 h-9 rounded-full bg-slate-100 dark:bg-[#0B192C] flex items-center justify-center text-[#526077] dark:text-[#9FB3C8]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Comments & Replies */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-4">
              {commentsLoading ? (
                <div className="py-10 flex justify-center">
                  <Loader2 className="w-6 h-6 animate-spin text-[#2563EB]" />
                </div>
              ) : comments.length === 0 ? (
                <p className="py-10 text-center text-xs text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn'
                    ? 'এখনো কোনো মন্তব্য নেই। প্রথম মন্তব্য করুন!'
                    : 'No comments yet. Be the first to comment!'}
                </p>
              ) : (
                comments.map((c) => {
                  const renderCommentRow = (item: ReelCommentItem, isReply = false) => {
                    const cMeta = getReactionMeta(item.myReaction);
                    return (
                      <div key={item.id} className={`flex items-start gap-2.5 ${isReply ? 'ml-9 mt-2.5' : ''}`}>
                        <button
                          type="button"
                          onClick={() => {
                            setCommentsReel(null);
                            onExit();
                            onOpenProfile?.(item.actorType, item.actorId);
                          }}
                          className={`${
                            isReply ? 'w-7 h-7 text-[11px]' : 'w-8 h-8 text-xs'
                          } rounded-full overflow-hidden bg-[#102A43] text-white font-bold flex items-center justify-center shrink-0`}
                        >
                          {item.authorAvatarUrl ? (
                            <img
                              src={item.authorAvatarUrl}
                              alt={item.authorDisplayName}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            item.authorDisplayName.charAt(0).toUpperCase()
                          )}
                        </button>

                        <div className="flex-1 min-w-0">
                          <div className="inline-block max-w-full rounded-2xl bg-[#F0F2F5] dark:bg-[#0B192C] px-3.5 py-2">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold text-[#102A43] dark:text-white">
                                {item.authorDisplayName}
                              </span>
                              {item.authorVerified && <VerifiedBadge size="xs" locale={locale} />}
                              {item.isReelAuthor && (
                                <span className="text-[10px] font-bold text-[#2563EB] dark:text-blue-400">
                                  · {locale === 'bn' ? 'ক্রিয়েটর' : 'Creator'}
                                </span>
                              )}
                            </div>
                            <p className="text-xs sm:text-[13px] text-[#172B4D] dark:text-slate-200 mt-0.5 whitespace-pre-line break-words">
                              {item.replyToAuthorName && (
                                <span className="font-semibold text-[#2563EB] dark:text-blue-400 mr-1">
                                  @{item.replyToAuthorName}
                                </span>
                              )}
                              {item.body}
                            </p>
                          </div>

                          {/* Comment Action Row: Time, React, Reply, Total Reactions */}
                          <div className="relative flex items-center gap-3 px-2 mt-1 text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                            <span>{formatRelativePostTime(item.createdAt, locale)}</span>

                            <button
                              type="button"
                              onClick={() =>
                                setOpenCommentReactId((cur) => (cur === item.id ? null : item.id))
                              }
                              className={`font-semibold hover:underline ${
                                cMeta ? cMeta.activeClass : ''
                              }`}
                            >
                              {cMeta
                                ? `${cMeta.emoji} ${locale === 'bn' ? cMeta.labelBn : cMeta.labelEn}`
                                : locale === 'bn'
                                ? 'রিয়্যাক্ট'
                                : 'React'}
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                setReplyTarget({
                                  parentCommentId: c.id,
                                  replyToCommentId: item.id,
                                  authorName: item.authorDisplayName,
                                })
                              }
                              className="font-semibold hover:underline inline-flex items-center gap-0.5"
                            >
                              <CornerDownRight className="w-3 h-3" />
                              {locale === 'bn' ? 'উত্তর' : 'Reply'}
                            </button>

                            {item.totalReactions > 0 && (
                              <span className="ml-auto font-semibold tabular-nums">
                                👍 {item.totalReactions}
                              </span>
                            )}

                            {openCommentReactId === item.id && (
                              <div className="absolute left-0 bottom-6 z-30 flex items-center gap-1 px-2 py-1 rounded-full bg-white dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] shadow-xl">
                                {FACEBOOK_REACTIONS.map((rx) => (
                                  <button
                                    key={rx.type}
                                    type="button"
                                    onClick={() => void handleReactComment(item.id, rx.type)}
                                    className="w-7 h-7 rounded-full flex items-center justify-center text-lg hover:scale-125 transition-transform"
                                  >
                                    {rx.emoji}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  };

                  return (
                    <div key={c.id}>
                      {renderCommentRow(c, false)}
                      {(c.replies ?? []).map((reply) => renderCommentRow(reply, true))}
                    </div>
                  );
                })
              )}
            </div>

            {/* Sticky Comment / Reply Composer */}
            <form
              onSubmit={(e) => void handleSubmitComment(e)}
              className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-[#243B53] space-y-2 shrink-0"
            >
              {replyTarget && (
                <div className="flex items-center justify-between px-3 py-1 rounded-lg bg-[#2563EB]/10 text-xs text-[#2563EB] dark:text-blue-300">
                  <span>
                    {locale === 'bn'
                      ? `${replyTarget.authorName}-কে উত্তর দিচ্ছেন`
                      : `Replying to ${replyTarget.authorName}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    aria-label="Cancel reply"
                    className="p-0.5 hover:bg-black/10 rounded"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  placeholder={
                    replyTarget
                      ? locale === 'bn'
                        ? 'উত্তর লিখুন...'
                        : 'Write a reply...'
                      : locale === 'bn'
                      ? 'মন্তব্য লিখুন...'
                      : 'Add a comment...'
                  }
                  className="flex-1 px-3.5 py-2.5 text-sm rounded-full border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                />
                <button
                  type="submit"
                  disabled={commentSubmitting || !commentBody.trim()}
                  aria-label="Send comment"
                  className="w-10 h-10 rounded-full bg-[#2563EB] text-white flex items-center justify-center disabled:opacity-45 shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Share Reel Bottom Sheet (Feed + Messenger + Copy Link) */}
      {shareModalReel && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={locale === 'bn' ? 'রিল শেয়ার করুন' : 'Share Reel'}
          className="fixed inset-0 z-40 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShareModalReel(null)}
        >
          <div
            onWheel={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white dark:bg-[#102A43] text-[#172B4D] dark:text-white border border-slate-200 dark:border-[#243B53] rounded-t-3xl sm:rounded-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 shadow-2xl max-h-[85dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">
                {locale === 'bn' ? 'রিল শেয়ার করুন' : 'Share Reel'}
              </h2>
              <button
                type="button"
                onClick={() => setShareModalReel(null)}
                aria-label="Close share sheet"
                className="w-9 h-9 rounded-full bg-slate-100 dark:bg-[#0B192C] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleCopyReelLink(shareModalReel)}
                className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-slate-200 dark:border-[#243B53] hover:bg-slate-50 dark:hover:bg-[#163452] text-xs font-semibold min-h-[44px]"
              >
                <Link2 className="w-4 h-4 text-[#2563EB]" />
                <span>{locale === 'bn' ? 'লিংক কপি' : 'Copy Link'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleOpenMessengerShare()}
                className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-slate-200 dark:border-[#243B53] hover:bg-slate-50 dark:hover:bg-[#163452] text-xs font-semibold min-h-[44px]"
              >
                <Send className="w-4 h-4 text-[#12B8A6]" />
                <span>{locale === 'bn' ? 'মেসেঞ্জার' : 'Messenger'}</span>
              </button>
            </div>

            {messengerOpen && (
              <div className="rounded-xl border border-slate-200 dark:border-[#243B53] p-3 space-y-2 max-h-48 overflow-y-auto">
                <div className="text-xs font-bold text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? 'চ্যাটে পাঠান' : 'Send to conversation'}
                </div>
                {loadingConvos ? (
                  <div className="py-4 flex justify-center">
                    <Loader2 className="w-4 h-4 animate-spin text-[#2563EB]" />
                  </div>
                ) : messengerConvos.length === 0 ? (
                  <p className="text-xs text-[#526077]">
                    {locale === 'bn' ? 'কোনো চ্যাট পাওয়া যায়নি।' : 'No recent conversations.'}
                  </p>
                ) : (
                  messengerConvos.slice(0, 6).map((conv) => {
                    const sent = sentConvIds.has(conv.id);
                    return (
                      <div key={conv.id} className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold truncate">{conv.title}</span>
                        <button
                          type="button"
                          disabled={sent}
                          onClick={() => void handleSendReelToConversation(conv.id)}
                          className={`px-3 py-1 rounded-lg text-xs font-bold shrink-0 ${
                            sent
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-[#2563EB] text-white'
                          }`}
                        >
                          {sent
                            ? locale === 'bn'
                              ? 'পাঠানো হয়েছে'
                              : 'Sent'
                            : locale === 'bn'
                            ? 'পাঠান'
                            : 'Send'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            <form onSubmit={(e) => void handleShareToFeed(e)} className="space-y-3 pt-1 border-t border-slate-100 dark:border-[#243B53]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold">
                  {locale === 'bn' ? 'ফিডে শেয়ার করুন' : 'Share to Feed'}
                </span>
                <select
                  value={shareVisibility}
                  onChange={(e) => setShareVisibility(e.target.value as 'PUBLIC' | 'CONNECTIONS')}
                  className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                >
                  <option value="PUBLIC">{locale === 'bn' ? 'পাবলিক' : 'Public'}</option>
                  <option value="CONNECTIONS">{locale === 'bn' ? 'বন্ধুরা' : 'Connections'}</option>
                </select>
              </div>
              <textarea
                rows={2}
                value={shareNote}
                onChange={(e) => setShareNote(e.target.value)}
                placeholder={locale === 'bn' ? 'কিছু লিখে শেয়ার করুন (ঐচ্ছিক)...' : 'Say something about this Reel...'}
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
              />
              <button
                type="submit"
                disabled={sharingBusy}
                className="w-full py-2.5 rounded-xl bg-[#2563EB] text-white text-sm font-bold disabled:opacity-50 min-h-[44px]"
              >
                {sharingBusy
                  ? locale === 'bn'
                    ? 'শেয়ার হচ্ছে...'
                    : 'Sharing...'
                  : locale === 'bn'
                  ? 'ফিডে শেয়ার করুন'
                  : 'Share to Feed'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* More Options Bottom Sheet */}
      {moreOptionsReel && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={locale === 'bn' ? 'রিল অপশন' : 'Reel options'}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setMoreOptionsReel(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm bg-white dark:bg-[#102A43] text-[#172B4D] dark:text-white rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-[#243B53] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-1.5"
          >
            <button
              type="button"
              onClick={() => {
                setAutoAdvance((v) => !v);
                setMoreOptionsReel(null);
              }}
              className="w-full flex items-center justify-between px-3.5 py-3 rounded-xl hover:bg-slate-100 dark:hover:bg-[#163452] text-sm font-medium min-h-[44px]"
            >
              <span>{locale === 'bn' ? 'অটো-নেক্সট প্লেব্যাক' : 'Auto-advance next Reel'}</span>
              <span className="text-xs font-bold text-[#2563EB]">
                {autoAdvance ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                const target = moreOptionsReel;
                setMoreOptionsReel(null);
                onExit();
                onOpenProfile?.(target.actorType, target.actorId);
              }}
              className="w-full flex items-center gap-2.5 px-3.5 py-3 rounded-xl hover:bg-slate-100 dark:hover:bg-[#163452] text-sm font-medium min-h-[44px]"
            >
              <Users className="w-4 h-4" />
              <span>
                {locale === 'bn' ? 'ক্রিয়েটরের প্রোফাইল দেখুন' : 'View Creator Profile'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                const target = moreOptionsReel;
                setMoreOptionsReel(null);
                void handleCopyReelLink(target);
              }}
              className="w-full flex items-center gap-2.5 px-3.5 py-3 rounded-xl hover:bg-slate-100 dark:hover:bg-[#163452] text-sm font-medium min-h-[44px]"
            >
              <Copy className="w-4 h-4" />
              <span>{locale === 'bn' ? 'রিল লিংক কপি করুন' : 'Copy Reel Link'}</span>
            </button>

            {(moreOptionsReel.isOwn ||
              (currentUserId !== null && moreOptionsReel.authorUserId === currentUserId)) && (
              <button
                type="button"
                onClick={() => void handleDeleteReel(moreOptionsReel)}
                className="w-full flex items-center gap-2.5 px-3.5 py-3 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/40 text-sm font-semibold text-red-600 dark:text-red-400 min-h-[44px]"
              >
                <Trash2 className="w-4 h-4" />
                <span>{locale === 'bn' ? 'রিল মুছুন' : 'Delete Reel'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Create Reel Modal */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={locale === 'bn' ? 'নতুন রিল তৈরি' : 'Create Reel'}
          className="fixed inset-0 z-40 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setCreateOpen(false)}
        >
          <div
            onWheel={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg bg-white dark:bg-[#102A43] text-[#172B4D] dark:text-white border border-slate-200 dark:border-[#243B53] rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[90dvh] overflow-y-auto p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clapperboard className="w-5 h-5 text-[#2563EB]" />
                <h2 className="text-base font-bold">
                  {locale === 'bn' ? 'নতুন রিল প্রকাশ করুন' : 'Create Reel'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close Create Reel"
                className="w-9 h-9 rounded-full bg-slate-100 dark:bg-[#0B192C] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateReel(e)} className="space-y-3.5">
              {/* Vertical Video Upload */}
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] p-4 space-y-3 text-center">
                {newVideoUrl ? (
                  <div className="space-y-2">
                    <div className="mx-auto w-32 aspect-[9/16] rounded-xl overflow-hidden bg-black">
                      <video
                        src={newVideoUrl}
                        poster={newThumbnailUrl || undefined}
                        controls
                        muted
                        playsInline
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <Check className="w-4 h-4" />
                      <span>
                        {locale === 'bn'
                          ? `ভিডিও প্রস্তুত (${newDurationSec} সেকেন্ড)`
                          : `Video ready (${newDurationSec}s)`}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Video className="w-8 h-8 mx-auto text-[#2563EB]" />
                    <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                      {locale === 'bn'
                        ? 'ভার্টিক্যাল ভিডিও আপলোড করুন (MP4 / WebM / MOV, সর্বোচ্চ ৩২MB)'
                        : 'Upload a vertical video (MP4 / WebM / MOV, up to 32MB)'}
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2563EB] text-white text-xs font-semibold cursor-pointer min-h-[40px]">
                    <Upload className="w-3.5 h-3.5" />
                    <span>
                      {uploadingVideo
                        ? locale === 'bn'
                          ? 'আপলোড হচ্ছে...'
                          : 'Uploading...'
                        : locale === 'bn'
                        ? 'ভিডিও নির্বাচন করুন'
                        : 'Select Video'}
                    </span>
                    <input
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime"
                      className="sr-only"
                      disabled={uploadingVideo}
                      onChange={(e) => void handleVideoUploadFile(e)}
                    />
                  </label>

                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-[#243B53] text-xs font-semibold cursor-pointer min-h-[40px]">
                    <span>
                      {uploadingThumb
                        ? locale === 'bn'
                          ? 'কভার আপলোড হচ্ছে...'
                          : 'Uploading cover...'
                        : locale === 'bn'
                        ? 'থাম্বনেইল (ঐচ্ছিক)'
                        : 'Custom Thumbnail'}
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      disabled={uploadingThumb}
                      onChange={(e) => void handleThumbUploadFile(e)}
                    />
                  </label>
                </div>
              </div>

              {/* Caption + Hashtag Preview */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? 'ক্যাপশন ও #হ্যাশট্যাগ' : 'Caption & #Hashtags'}
                </label>
                <textarea
                  rows={3}
                  value={newCaption}
                  onChange={(e) => setNewCaption(e.target.value)}
                  placeholder={
                    locale === 'bn'
                      ? 'আপনার রিল সম্পর্কে লিখুন এবং #হ্যাশট্যাগ যোগ করুন...'
                      : 'Describe your Reel and add #hashtags...'
                  }
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
                {extractedPreviewTags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {extractedPreviewTags.map((tag) => (
                      <span
                        key={tag}
                        className="text-[11px] font-semibold text-[#2563EB] dark:text-blue-400"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Category, Audience, Audio */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                    {locale === 'bn' ? 'ক্যাটাগরি' : 'Category'}
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  >
                    {REEL_CATEGORIES.filter((c) => c.id !== 'ALL').map((c) => (
                      <option key={c.id} value={c.id}>
                        {locale === 'bn' ? c.bn : c.en}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                    {locale === 'bn' ? 'কে দেখতে পারবে (অডিয়েন্স)' : 'Audience'}
                  </label>
                  <select
                    value={newVisibility}
                    onChange={(e) => setNewVisibility(e.target.value as ReelVisibility)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  >
                    <option value="PUBLIC">{locale === 'bn' ? 'পাবলিক (সবাই)' : 'Public'}</option>
                    <option value="CONNECTIONS">{locale === 'bn' ? 'বন্ধুরা' : 'Connections'}</option>
                    <option value="ONLY_ME">{locale === 'bn' ? 'শুধু আমি' : 'Only Me'}</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? 'অডিও / সাউন্ডের নাম' : 'Audio / Sound Attribution'}
                </label>
                <input
                  type="text"
                  value={newAudioTrack}
                  onChange={(e) => setNewAudioTrack(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
              </div>

              <button
                type="submit"
                disabled={creatingReel || uploadingVideo || uploadingThumb}
                className="w-full py-3 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-50 min-h-[44px]"
              >
                {creatingReel
                  ? locale === 'bn'
                    ? 'প্রকাশ হচ্ছে...'
                    : 'Publishing...'
                  : locale === 'bn'
                  ? 'রিল প্রকাশ করুন'
                  : 'Publish Reel'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
