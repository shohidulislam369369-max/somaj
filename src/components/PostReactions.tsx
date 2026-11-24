import React, { useEffect, useRef, useState } from 'react';
import { Gift, MessageSquare, Share2, ThumbsUp } from 'lucide-react';
import { Locale, ReactionCounts, ReactionType } from '../types/somaj.ts';

export interface ReactionMeta {
  type: ReactionType;
  emoji: string;
  labelEn: string;
  labelBn: string;
  activeClass: string;
  badgeBgClass: string;
}

export const FACEBOOK_REACTIONS: ReactionMeta[] = [
  {
    type: 'like',
    emoji: '👍',
    labelEn: 'Like',
    labelBn: 'লাইক',
    activeClass: 'text-[#2563EB] dark:text-blue-400 font-semibold',
    badgeBgClass: 'bg-[#2563EB]',
  },
  {
    type: 'love',
    emoji: '❤️',
    labelEn: 'Love',
    labelBn: 'ভালোবাসা',
    activeClass: 'text-rose-600 dark:text-rose-400 font-semibold',
    badgeBgClass: 'bg-rose-500',
  },
  {
    type: 'care',
    emoji: '🥰',
    labelEn: 'Care',
    labelBn: 'কেয়ার',
    activeClass: 'text-amber-600 dark:text-amber-400 font-semibold',
    badgeBgClass: 'bg-amber-400',
  },
  {
    type: 'haha',
    emoji: '😂',
    labelEn: 'Haha',
    labelBn: 'হাহা',
    activeClass: 'text-amber-600 dark:text-amber-400 font-semibold',
    badgeBgClass: 'bg-amber-400',
  },
  {
    type: 'wow',
    emoji: '😮',
    labelEn: 'Wow',
    labelBn: 'ওয়াও',
    activeClass: 'text-amber-600 dark:text-amber-400 font-semibold',
    badgeBgClass: 'bg-amber-400',
  },
  {
    type: 'sad',
    emoji: '😢',
    labelEn: 'Sad',
    labelBn: 'দুঃখ',
    activeClass: 'text-amber-600 dark:text-amber-400 font-semibold',
    badgeBgClass: 'bg-amber-400',
  },
  {
    type: 'angry',
    emoji: '😡',
    labelEn: 'Angry',
    labelBn: 'রাগ',
    activeClass: 'text-orange-600 dark:text-orange-400 font-semibold',
    badgeBgClass: 'bg-orange-500',
  },
];

const LEGACY_REACTIONS: ReactionMeta[] = [
  {
    type: 'insightful',
    emoji: '💡',
    labelEn: 'Insightful',
    labelBn: 'চিন্তাশীল',
    activeClass: 'text-amber-600 dark:text-amber-400 font-semibold',
    badgeBgClass: 'bg-amber-500',
  },
  {
    type: 'celebrate',
    emoji: '🎉',
    labelEn: 'Celebrate',
    labelBn: 'অভিনন্দন',
    activeClass: 'text-[#12B8A6] dark:text-teal-400 font-semibold',
    badgeBgClass: 'bg-[#12B8A6]',
  },
];

const ALL_REACTIONS_BY_TYPE: Record<ReactionType, ReactionMeta> = [...FACEBOOK_REACTIONS, ...LEGACY_REACTIONS].reduce(
  (acc, item) => {
    acc[item.type] = item;
    return acc;
  },
  {} as Record<ReactionType, ReactionMeta>,
);

export function getReactionMeta(type: ReactionType | undefined | null): ReactionMeta | null {
  if (!type) return null;
  return ALL_REACTIONS_BY_TYPE[type] ?? null;
}

interface PostReactionSummaryProps {
  counts?: ReactionCounts;
  totalFallback?: number;
  myReaction?: ReactionType;
  commentCount: number;
  shareCount?: number;
  giftCount?: number;
  giftTotalBdt?: number;
  locale: Locale;
  onToggleComments?: () => void;
  onViewShares?: () => void;
  onViewGifts?: () => void;
}

export function PostReactionSummary({
  counts,
  totalFallback = 0,
  myReaction,
  commentCount,
  shareCount = 0,
  giftCount = 0,
  giftTotalBdt = 0,
  locale,
  onToggleComments,
  onViewShares,
  onViewGifts,
}: PostReactionSummaryProps) {
  const [showBreakdown, setShowBreakdown] = useState(false);

  const normalizedCounts: Partial<Record<ReactionType, number>> = {
    like: counts?.like ?? 0,
    love: counts?.love ?? 0,
    care: counts?.care ?? 0,
    haha: counts?.haha ?? 0,
    wow: counts?.wow ?? 0,
    sad: counts?.sad ?? 0,
    angry: counts?.angry ?? 0,
    insightful: counts?.insightful ?? 0,
    celebrate: counts?.celebrate ?? 0,
  };

  const activeEntries = (Object.entries(normalizedCounts) as Array<[ReactionType, number]>)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);

  const computedTotal = activeEntries.reduce((sum, [, c]) => sum + c, 0);
  const totalReactions = computedTotal > 0 ? computedTotal : totalFallback;
  const topThree = activeEntries.slice(0, 3);

  const countText = (() => {
    if (totalReactions <= 0) {
      return locale === 'bn' ? 'প্রথম রিয়্যাক্ট দিন' : 'Be the first to react';
    }
    if (myReaction) {
      if (totalReactions === 1) {
        return locale === 'bn' ? 'আপনি' : 'You';
      }
      return locale === 'bn'
        ? `আপনি এবং আরও ${totalReactions - 1} জন`
        : `You and ${totalReactions - 1} others`;
    }
    return `${totalReactions}`;
  })();

  return (
    <div className="flex items-center justify-between gap-3 text-xs text-[#526077] dark:text-[#9FB3C8] tabular-nums pt-1">
      <div
        className="relative"
        onMouseEnter={() => activeEntries.length > 0 && setShowBreakdown(true)}
        onMouseLeave={() => setShowBreakdown(false)}
      >
        <button
          type="button"
          onClick={() => activeEntries.length > 0 && setShowBreakdown((v) => !v)}
          className="inline-flex items-center gap-2 hover:underline text-left"
        >
          {topThree.length > 0 && (
            <span className="inline-flex items-center -space-x-1">
              {topThree.map(([type], idx) => {
                const meta = getReactionMeta(type);
                if (!meta) return null;
                return (
                  <span
                    key={type}
                    style={{ zIndex: 10 - idx }}
                    title={locale === 'bn' ? meta.labelBn : meta.labelEn}
                    className={`w-5 h-5 rounded-full ${meta.badgeBgClass} ring-2 ring-white dark:ring-[#102A43] flex items-center justify-center text-[11px] leading-none shadow-2xs`}
                  >
                    {meta.emoji}
                  </span>
                );
              })}
            </span>
          )}
          <span>{countText}</span>
        </button>

        {showBreakdown && activeEntries.length > 0 && (
          <div className="absolute left-0 bottom-7 z-30 min-w-44 bg-[#102A43] dark:bg-[#0B192C] text-white border border-slate-700 rounded-xl shadow-xl p-2.5 space-y-1 text-xs">
            {activeEntries.map(([type, count]) => {
              const meta = getReactionMeta(type);
              if (!meta) return null;
              return (
                <div key={type} className="flex items-center justify-between gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span>{meta.emoji}</span>
                    <span>{locale === 'bn' ? meta.labelBn : meta.labelEn}</span>
                  </span>
                  <span className="font-semibold tabular-nums">{count}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex items-center gap-3">
        {onToggleComments ? (
          <button type="button" onClick={onToggleComments} className="hover:underline">
            {commentCount} {locale === 'bn' ? 'মন্তব্য' : 'comments'}
          </button>
        ) : (
          <span>
            {commentCount} {locale === 'bn' ? 'মন্তব্য' : 'comments'}
          </span>
        )}
        {onViewShares && shareCount > 0 ? (
          <button type="button" onClick={onViewShares} className="hover:underline">
            {shareCount} {locale === 'bn' ? 'শেয়ার' : 'shares'}
          </button>
        ) : (
          <span>
            {shareCount} {locale === 'bn' ? 'শেয়ার' : 'shares'}
          </span>
        )}
        {giftCount > 0 &&
          (onViewGifts ? (
            <button
              type="button"
              onClick={onViewGifts}
              className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap"
            >
              <span aria-hidden="true">🎁</span>
              <span>
                {locale === 'bn'
                  ? `৳${giftTotalBdt.toLocaleString()} (${giftCount})`
                  : `৳${giftTotalBdt.toLocaleString()} (${giftCount})`}
              </span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap">
              <span aria-hidden="true">🎁</span>
              <span>৳{giftTotalBdt.toLocaleString()}</span>
            </span>
          ))}
      </div>
    </div>
  );
}

interface PostLikeReactionButtonProps {
  myReaction?: ReactionType;
  locale: Locale;
  iconOnly?: boolean;
  onReact: (reactionType: ReactionType) => Promise<void> | void;
  onOpenGift?: () => void;
}

export function PostLikeReactionButton({
  myReaction,
  locale,
  iconOnly = true,
  onReact,
  onOpenGift,
}: PostLikeReactionButtonProps) {
  const [trayOpen, setTrayOpen] = useState(false);
  const [hoveredEmoji, setHoveredEmoji] = useState<ReactionType | 'gift' | null>(null);
  const [optimisticReaction, setOptimisticReaction] = useState<ReactionType | null | undefined>(
    undefined,
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);

  const displayedReaction = optimisticReaction !== undefined ? optimisticReaction : myReaction;
  const activeMeta = getReactionMeta(displayedReaction);

  useEffect(() => {
    setOptimisticReaction(undefined);
  }, [myReaction]);

  useEffect(() => {
    if (!trayOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setTrayOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTrayOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [trayOpen]);

  useEffect(() => {
    return () => {
      if (openTimerRef.current) window.clearTimeout(openTimerRef.current);
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    };
  }, []);

  const clearHoverTimers = () => {
    if (openTimerRef.current) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const handleMouseEnter = () => {
    clearHoverTimers();
    openTimerRef.current = window.setTimeout(() => {
      setTrayOpen(true);
    }, 180);
  };

  const handleMouseLeave = () => {
    clearHoverTimers();
    closeTimerRef.current = window.setTimeout(() => {
      setTrayOpen(false);
      setHoveredEmoji(null);
    }, 260);
  };

  const handleTouchStart = () => {
    longPressTriggeredRef.current = false;
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setTrayOpen(true);
    }, 350);
  };

  const handleTouchEndOrMove = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const triggerReaction = async (reactionType: ReactionType) => {
    setTrayOpen(false);
    setHoveredEmoji(null);
    const nextOptimistic = displayedReaction === reactionType ? null : reactionType;
    setOptimisticReaction(nextOptimistic);
    try {
      await onReact(reactionType);
    } finally {
      setOptimisticReaction(undefined);
    }
  };

  const handlePrimaryClick = () => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    const targetType: ReactionType = displayedReaction ?? 'like';
    void triggerReaction(targetType);
  };

  return (
    <div
      ref={containerRef}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className="relative inline-flex items-center"
    >
      {/* Floating Facebook-Style Emoji Reaction Dock */}
      {trayOpen && (
        <div
          role="menu"
          aria-label={locale === 'bn' ? 'ইমোজি অনুভূতি বাছাই করুন' : 'Choose a reaction'}
          className="absolute left-0 bottom-full pb-2 z-30"
        >
          <div className="flex items-center gap-1 sm:gap-1.5 px-2.5 py-1.5 rounded-full bg-white dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] shadow-xl">
            {FACEBOOK_REACTIONS.map((rx) => {
              const isSelected = displayedReaction === rx.type;
              const isHovered = hoveredEmoji === rx.type;
              const label = locale === 'bn' ? rx.labelBn : rx.labelEn;
              return (
                <button
                  key={rx.type}
                  type="button"
                  role="menuitem"
                  aria-label={label}
                  onMouseEnter={() => setHoveredEmoji(rx.type)}
                  onMouseLeave={() => setHoveredEmoji(null)}
                  onFocus={() => setHoveredEmoji(rx.type)}
                  onBlur={() => setHoveredEmoji(null)}
                  onClick={() => void triggerReaction(rx.type)}
                  className={`relative w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center text-xl sm:text-2xl leading-none transition-transform duration-150 ease-out hover:scale-125 hover:-translate-y-1.5 focus:outline-none ${
                    isSelected
                      ? 'bg-[#2563EB]/10 ring-2 ring-[#2563EB]'
                      : 'hover:bg-slate-100 dark:hover:bg-[#163452]'
                  }`}
                >
                  {isHovered && (
                    <span className="absolute -top-8 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-[#102A43] text-white text-[11px] font-semibold whitespace-nowrap shadow-md pointer-events-none">
                      {label}
                    </span>
                  )}
                  <span aria-hidden="true">{rx.emoji}</span>
                </button>
              );
            })}
            {onOpenGift && (
              <>
                <span
                  aria-hidden="true"
                  className="w-px h-6 bg-slate-200 dark:bg-[#243B53] mx-0.5 shrink-0"
                />
                <button
                  type="button"
                  role="menuitem"
                  aria-label={locale === 'bn' ? 'গিফট পাঠান' : 'Send Gift'}
                  onMouseEnter={() => setHoveredEmoji('gift')}
                  onMouseLeave={() => setHoveredEmoji(null)}
                  onFocus={() => setHoveredEmoji('gift')}
                  onBlur={() => setHoveredEmoji(null)}
                  onClick={() => {
                    setTrayOpen(false);
                    setHoveredEmoji(null);
                    onOpenGift();
                  }}
                  className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center text-xl sm:text-2xl leading-none bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-transform duration-150 ease-out hover:scale-125 hover:-translate-y-1.5 focus:outline-none"
                >
                  {hoveredEmoji === 'gift' && (
                    <span className="absolute -top-8 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-[#102A43] text-white text-[11px] font-semibold whitespace-nowrap shadow-md pointer-events-none">
                      {locale === 'bn' ? 'গিফট দিন' : 'Send Gift'}
                    </span>
                  )}
                  <span aria-hidden="true">🎁</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Single React Button (hover or hold to pick emoji, click to quick-like/toggle) */}
      <button
        type="button"
        onClick={handlePrimaryClick}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEndOrMove}
        onTouchMove={handleTouchEndOrMove}
        aria-expanded={trayOpen}
        aria-label={
          activeMeta
            ? locale === 'bn'
              ? activeMeta.labelBn
              : activeMeta.labelEn
            : locale === 'bn'
            ? 'রিয়্যাক্ট / লাইক'
            : 'React / Like'
        }
        title={
          activeMeta
            ? locale === 'bn'
              ? activeMeta.labelBn
              : activeMeta.labelEn
            : locale === 'bn'
            ? 'লাইক বা ধরে রেখে ইমোজি দিন'
            : 'Click to Like or hover/hold for reactions'
        }
        className={`inline-flex items-center gap-1.5 ${
          iconOnly ? 'px-2 py-1.5' : 'px-2.5 py-1.5'
        } rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452] transition-colors ${
          activeMeta
            ? activeMeta.activeClass
            : 'text-[#526077] dark:text-[#9FB3C8] font-medium'
        }`}
      >
        {activeMeta ? (
          <span className="text-base leading-none" aria-hidden="true">
            {activeMeta.emoji}
          </span>
        ) : (
          <ThumbsUp className="w-4 h-4" />
        )}
        {!iconOnly && (
          <span>
            {activeMeta
              ? locale === 'bn'
                ? activeMeta.labelBn
                : activeMeta.labelEn
              : locale === 'bn'
              ? 'লাইক'
              : 'Like'}
          </span>
        )}
      </button>
    </div>
  );
}

interface PostActionBarProps {
  counts?: ReactionCounts;
  totalFallback?: number;
  myReaction?: ReactionType;
  commentCount: number;
  shareCount?: number;
  giftCount?: number;
  giftTotalBdt?: number;
  locale: Locale;
  canGift?: boolean;
  onReact: (reactionType: ReactionType) => Promise<void> | void;
  onToggleComments?: () => void;
  onShare: () => void;
  onOpenGift?: () => void;
  onViewShares?: () => void;
  onViewGifts?: () => void;
  extraActions?: React.ReactNode;
}

export function PostActionBar({
  counts,
  totalFallback = 0,
  myReaction,
  commentCount,
  shareCount = 0,
  giftCount = 0,
  giftTotalBdt = 0,
  locale,
  canGift = true,
  onReact,
  onToggleComments,
  onShare,
  onOpenGift,
  onViewShares,
  onViewGifts,
  extraActions,
}: PostActionBarProps) {
  const [showBreakdown, setShowBreakdown] = useState(false);

  const normalizedCounts: Partial<Record<ReactionType, number>> = {
    like: counts?.like ?? 0,
    love: counts?.love ?? 0,
    care: counts?.care ?? 0,
    haha: counts?.haha ?? 0,
    wow: counts?.wow ?? 0,
    sad: counts?.sad ?? 0,
    angry: counts?.angry ?? 0,
    insightful: counts?.insightful ?? 0,
    celebrate: counts?.celebrate ?? 0,
  };

  const activeEntries = (Object.entries(normalizedCounts) as Array<[ReactionType, number]>)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);

  const computedTotal = activeEntries.reduce((sum, [, c]) => sum + c, 0);
  const totalReactions = computedTotal > 0 ? computedTotal : totalFallback;
  const topThree = activeEntries.slice(0, 3);

  const handleGiftClick = () => {
    if (canGift && onOpenGift) {
      onOpenGift();
    } else if (onViewGifts) {
      onViewGifts();
    }
  };

  return (
    <div className="pt-2.5 border-t border-slate-100 dark:border-[#243B53] flex items-center justify-between gap-2 text-xs">
      {/* Left: Like -> Comment -> Share -> Gift (icons only, no text labels) */}
      <div className="flex items-center gap-0.5 sm:gap-1 min-w-0">
        <PostLikeReactionButton
          iconOnly
          myReaction={myReaction}
          locale={locale}
          onReact={onReact}
          onOpenGift={canGift ? onOpenGift : undefined}
        />

        {onToggleComments && (
          <button
            type="button"
            onClick={onToggleComments}
            aria-label={`${locale === 'bn' ? 'মন্তব্য' : 'Comments'} (${commentCount})`}
            title={`${locale === 'bn' ? 'মন্তব্য' : 'Comments'} (${commentCount})`}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-100 dark:hover:bg-[#163452] hover:text-[#2563EB] transition-colors tabular-nums"
          >
            <MessageSquare className="w-4 h-4" />
            {commentCount > 0 && (
              <span className="text-[11px] font-semibold">{commentCount}</span>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onShare}
          aria-label={`${locale === 'bn' ? 'শেয়ার' : 'Share'} (${shareCount})`}
          title={`${locale === 'bn' ? 'শেয়ার' : 'Share'} (${shareCount})`}
          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-100 dark:hover:bg-[#163452] hover:text-[#2563EB] transition-colors tabular-nums"
        >
          <Share2 className="w-4 h-4" />
          {shareCount > 0 && (
            <span
              onClick={
                onViewShares
                  ? (e) => {
                      e.stopPropagation();
                      onViewShares();
                    }
                  : undefined
              }
              className={`text-[11px] font-semibold ${onViewShares ? 'hover:underline' : ''}`}
            >
              {shareCount}
            </span>
          )}
        </button>

        {(canGift || onViewGifts) && (
          <button
            type="button"
            onClick={handleGiftClick}
            aria-label={
              canGift
                ? locale === 'bn'
                  ? 'গিফট পাঠান'
                  : 'Send Gift'
                : locale === 'bn'
                ? 'প্রাপ্ত গিফট দেখুন'
                : 'View Gifts'
            }
            title={
              canGift
                ? locale === 'bn'
                  ? 'গিফট পাঠান'
                  : 'Send Gift'
                : locale === 'bn'
                ? 'প্রাপ্ত গিফট দেখুন'
                : 'View Gifts'
            }
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors tabular-nums"
          >
            <Gift className="w-4 h-4" />
            {giftCount > 0 && (
              <span
                onClick={
                  onViewGifts
                    ? (e) => {
                        e.stopPropagation();
                        onViewGifts();
                      }
                    : undefined
                }
                className={`text-[11px] font-semibold ${onViewGifts ? 'hover:underline' : ''}`}
              >
                ৳{giftTotalBdt.toLocaleString()}
              </span>
            )}
          </button>
        )}

        {extraActions}
      </div>

      {/* Right: Total Reactions Count + Emoji Breakdown */}
      <div
        className="relative shrink-0"
        onMouseEnter={() => activeEntries.length > 0 && setShowBreakdown(true)}
        onMouseLeave={() => setShowBreakdown(false)}
      >
        <button
          type="button"
          onClick={() => activeEntries.length > 0 && setShowBreakdown((v) => !v)}
          aria-label={
            locale === 'bn'
              ? `মোট ${totalReactions}টি রিয়েকশন`
              : `${totalReactions} total reactions`
          }
          title={
            locale === 'bn'
              ? `মোট ${totalReactions}টি রিয়েকশন`
              : `${totalReactions} total reactions`
          }
          className="inline-flex items-center gap-1.5 px-1.5 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452] text-xs text-[#526077] dark:text-[#9FB3C8] tabular-nums transition-colors"
        >
          {topThree.length > 0 && (
            <span className="inline-flex items-center -space-x-1">
              {topThree.map(([type], idx) => {
                const meta = getReactionMeta(type);
                if (!meta) return null;
                return (
                  <span
                    key={type}
                    style={{ zIndex: 10 - idx }}
                    className={`w-4.5 h-4.5 rounded-full ${meta.badgeBgClass} ring-2 ring-white dark:ring-[#102A43] flex items-center justify-center text-[10px] leading-none shadow-2xs`}
                  >
                    {meta.emoji}
                  </span>
                );
              })}
            </span>
          )}
          <span className="font-semibold text-[#102A43] dark:text-white">{totalReactions}</span>
          <span>
            {locale === 'bn'
              ? 'রিয়েকশন'
              : totalReactions === 1
              ? 'reaction'
              : 'reactions'}
          </span>
        </button>

        {showBreakdown && activeEntries.length > 0 && (
          <div className="absolute right-0 bottom-8 z-30 min-w-44 bg-[#102A43] dark:bg-[#0B192C] text-white border border-slate-700 rounded-xl shadow-xl p-2.5 space-y-1 text-xs">
            {activeEntries.map(([type, count]) => {
              const meta = getReactionMeta(type);
              if (!meta) return null;
              return (
                <div key={type} className="flex items-center justify-between gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span>{meta.emoji}</span>
                    <span>{locale === 'bn' ? meta.labelBn : meta.labelEn}</span>
                  </span>
                  <span className="font-semibold tabular-nums">{count}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
