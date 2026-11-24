import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  ActorType,
  Locale,
  ReactionType,
  StoriesFeedPayload,
  StoryCreatorGroup,
  StoryItem,
} from '../types/somaj.ts';
import { CreateStoryModal } from './CreateStoryModal.tsx';
import { StoryArchiveModal } from './StoryArchiveModal.tsx';
import { StoryViewerModal } from './StoryViewerModal.tsx';
import { VerifiedBadge } from './VerifiedBadge.tsx';

interface StoriesSectionProps {
  locale: Locale;
  isSignedIn: boolean;
  currentUserId: number | null;
  authorName: string;
  authorAvatarUrl: string;
  onRequireSignIn: () => void;
  onOpenProfile?: (actorType: ActorType, actorId: number) => void;
  onRefreshFeed: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

export function StoriesSection({
  locale,
  isSignedIn,
  currentUserId,
  authorName,
  authorAvatarUrl,
  onRequireSignIn,
  onOpenProfile,
  onRefreshFeed,
  onToast,
}: StoriesSectionProps) {
  const bn = locale === 'bn';
  const trackRef = useRef<HTMLDivElement | null>(null);

  const [groups, setGroups] = useState<StoryCreatorGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [viewerState, setViewerState] = useState<{
    groupIndex: number;
    storyIndex: number;
  } | null>(null);

  const loadStories = useCallback(async () => {
    try {
      const res = await apiRequest<StoriesFeedPayload>('/stories/feed?limit=24', { locale });
      setGroups(res.groups ?? []);
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    void loadStories();
  }, [loadStories, isSignedIn, currentUserId]);

  const scrollCarousel = (dir: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * 240, behavior: 'smooth' });
  };

  const handleOpenCreate = () => {
    if (!isSignedIn) return onRequireSignIn();
    setCreateOpen(true);
  };

  const handleOpenArchive = () => {
    if (!isSignedIn) return onRequireSignIn();
    setArchiveOpen(true);
  };

  const handleOpenGroup = (groupIndex: number) => {
    const grp = groups[groupIndex];
    if (!grp) return;
    const firstUnseenIdx = grp.stories.findIndex((s) => !s.hasViewed);
    setViewerState({
      groupIndex,
      storyIndex: firstUnseenIdx >= 0 ? firstUnseenIdx : 0,
    });
  };

  const handleStoryCreated = (_created: StoryItem) => {
    setCreateOpen(false);
    void loadStories();
  };

  const handleStoryViewed = (storyId: number, viewCount: number) => {
    setGroups((prev) =>
      prev.map((grp) => {
        if (!grp.stories.some((s) => s.id === storyId)) return grp;
        const nextStories = grp.stories.map((s) =>
          s.id === storyId ? { ...s, hasViewed: true, viewCount } : s,
        );
        const unseenCount = nextStories.filter((s) => !s.hasViewed).length;
        return {
          ...grp,
          stories: nextStories,
          unseenCount,
          hasUnseen: unseenCount > 0,
        };
      }),
    );
  };

  const handleStoryReacted = (
    storyId: number,
    myReaction: ReactionType | null,
    reactionCount: number,
  ) => {
    setGroups((prev) =>
      prev.map((grp) => ({
        ...grp,
        stories: grp.stories.map((s) =>
          s.id === storyId ? { ...s, myReaction, reactionCount } : s,
        ),
      })),
    );
  };

  const handleStoryDeleted = (storyId: number) => {
    setGroups((prev) =>
      prev
        .map((grp) => ({
          ...grp,
          stories: grp.stories.filter((s) => s.id !== storyId),
        }))
        .filter((grp) => grp.stories.length > 0),
    );
  };

  const handleCreatorMutedOrBlocked = (targetUserId: number) => {
    setGroups((prev) => prev.filter((grp) => grp.authorUserId !== targetUserId));
  };

  return (
    <section
      aria-label={bn ? 'স্টোরিজ' : 'Stories'}
      className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl p-3 shadow-xs relative"
    >
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2 mb-2.5 px-0.5">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wide text-[#102A43] dark:text-white">
            {bn ? 'স্টোরিজ' : 'Stories'}
          </span>
          {groups.some((g) => g.hasUnseen) && (
            <span className="w-2 h-2 rounded-full bg-[#12B8A6]" aria-hidden="true" />
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {isSignedIn && (
            <button
              type="button"
              onClick={handleOpenArchive}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-100 dark:hover:bg-[#0B192C] transition"
            >
              <Archive className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>{bn ? 'আর্কাইভ' : 'Archive'}</span>
            </button>
          )}
          <div className="hidden sm:flex items-center gap-1">
            <button
              type="button"
              onClick={() => scrollCarousel(-1)}
              aria-label="Scroll stories left"
              className="w-6 h-6 rounded-full bg-slate-100 dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8] hover:text-[#102A43] dark:hover:text-white flex items-center justify-center"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => scrollCarousel(1)}
              aria-label="Scroll stories right"
              className="w-6 h-6 rounded-full bg-slate-100 dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8] hover:text-[#102A43] dark:hover:text-white flex items-center justify-center"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Horizontal Swipeable Stories Cards */}
      <div
        ref={trackRef}
        className="flex items-stretch gap-2.5 overflow-x-auto pb-0.5 snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {/* First Card: Create Story */}
        <button
          type="button"
          onClick={handleOpenCreate}
          className="group relative shrink-0 snap-start w-[104px] sm:w-[114px] h-[170px] sm:h-[186px] rounded-2xl overflow-hidden border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] flex flex-col text-left transition hover:shadow-md"
        >
          <div className="relative h-[68%] w-full overflow-hidden bg-slate-200 dark:bg-[#1E3A5F]">
            {authorAvatarUrl ? (
              <img
                src={authorAvatarUrl}
                alt={authorName}
                className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[#102A43] via-[#2563EB] to-[#12B8A6] flex items-center justify-center text-white text-2xl font-bold">
                {authorName.charAt(0).toUpperCase()}
              </div>
            )}
          </div>
          <div className="relative flex-1 bg-white dark:bg-[#102A43] flex flex-col items-center justify-end pb-2 px-1.5">
            <div className="absolute -top-4 w-8 h-8 rounded-full bg-[#2563EB] text-white border-[3px] border-white dark:border-[#102A43] flex items-center justify-center shadow-sm group-hover:scale-110 transition">
              <Plus className="w-4 h-4 stroke-[2.75]" />
            </div>
            <span className="text-[11px] font-bold text-[#102A43] dark:text-white text-center leading-tight line-clamp-2">
              {bn ? 'স্টোরি তৈরি করুন' : 'Create Story'}
            </span>
          </div>
        </button>

        {/* Loading Skeletons */}
        {loading && groups.length === 0 && (
          <>
            {[1, 2, 3].map((k) => (
              <div
                key={k}
                className="shrink-0 w-[104px] sm:w-[114px] h-[170px] sm:h-[186px] rounded-2xl bg-slate-100 dark:bg-[#0B192C] animate-pulse border border-slate-200 dark:border-[#243B53]"
              />
            ))}
          </>
        )}

        {/* Creator Story Cards */}
        {groups.map((grp, idx) => {
          const ringClass = grp.hasUnseen
            ? 'bg-gradient-to-tr from-[#2563EB] via-[#12B8A6] to-[#38BDF8]'
            : 'bg-slate-400/75 dark:bg-slate-600';

          return (
            <button
              key={grp.authorUserId}
              type="button"
              onClick={() => handleOpenGroup(idx)}
              className="group relative shrink-0 snap-start w-[104px] sm:w-[114px] h-[170px] sm:h-[186px] rounded-2xl overflow-hidden border border-slate-200/80 dark:border-[#243B53] text-left transition hover:shadow-md"
              style={{ background: grp.coverBackgroundStyle }}
            >
              {/* Cover Preview Media or Text */}
              {grp.coverPreviewUrl ? (
                grp.coverStoryType === 'VIDEO' && !grp.coverPreviewUrl.match(/\.(jpg|jpeg|png|webp)$/i) ? (
                  <video
                    src={grp.coverPreviewUrl}
                    muted
                    playsInline
                    preload="metadata"
                    className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition duration-300"
                  />
                ) : (
                  <img
                    src={grp.coverPreviewUrl}
                    alt={grp.authorDisplayName}
                    loading="lazy"
                    className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition duration-300"
                  />
                )
              ) : (
                <div className="absolute inset-0 flex items-center justify-center px-2 text-center">
                  <span className="text-[11px] font-bold text-white line-clamp-4 leading-snug drop-shadow">
                    {grp.coverTextOverlay}
                  </span>
                </div>
              )}

              {/* Contrast Scrim */}
              <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/75 pointer-events-none" />

              {/* Top-left Profile Avatar with Unseen / Viewed Ring */}
              <div className="absolute top-2 left-2 flex items-center gap-1">
                <div className={`p-[2.5px] rounded-full shadow-sm ${ringClass}`}>
                  <div className="rounded-full p-[1.5px] bg-white dark:bg-[#102A43]">
                    {grp.authorAvatarUrl ? (
                      <img
                        src={grp.authorAvatarUrl}
                        alt={grp.authorDisplayName}
                        className="w-8 h-8 rounded-full object-cover"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-[#102A43] text-white text-xs font-bold flex items-center justify-center">
                        {grp.authorDisplayName.charAt(0).toUpperCase()}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Unseen Count Badge if multiple */}
              {grp.unseenCount > 1 && (
                <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded-full bg-[#2563EB] text-white text-[10px] font-bold shadow">
                  {grp.unseenCount}
                </span>
              )}

              {/* Bottom Creator Name */}
              <div className="absolute inset-x-2 bottom-2 flex items-center gap-1">
                <span className="text-[11px] font-semibold text-white leading-tight line-clamp-2 drop-shadow">
                  {grp.isOwn ? (bn ? 'আপনার স্টোরি' : 'Your Story') : grp.authorDisplayName}
                </span>
                {grp.authorVerified && <VerifiedBadge size="xs" />}
              </div>
            </button>
          );
        })}
      </div>

      {/* Create Story Modal */}
      {createOpen && (
        <CreateStoryModal
          locale={locale}
          authorName={authorName}
          authorAvatarUrl={authorAvatarUrl}
          onClose={() => setCreateOpen(false)}
          onCreated={handleStoryCreated}
          onToast={onToast}
        />
      )}

      {/* Full-Screen Story Viewer */}
      {viewerState && groups.length > 0 && (
        <StoryViewerModal
          groups={groups}
          initialGroupIndex={viewerState.groupIndex}
          initialStoryIndex={viewerState.storyIndex}
          locale={locale}
          isSignedIn={isSignedIn}
          onClose={() => setViewerState(null)}
          onRequireSignIn={onRequireSignIn}
          onOpenProfile={onOpenProfile}
          onOpenArchive={() => setArchiveOpen(true)}
          onStoryViewed={handleStoryViewed}
          onStoryReacted={handleStoryReacted}
          onStoryDeleted={handleStoryDeleted}
          onCreatorMutedOrBlocked={handleCreatorMutedOrBlocked}
          onRefreshFeed={async () => {
            await loadStories();
            await onRefreshFeed();
          }}
          onToast={onToast}
        />
      )}

      {/* Story Archive & Insights Modal */}
      {archiveOpen && (
        <StoryArchiveModal
          locale={locale}
          onClose={() => setArchiveOpen(false)}
          onStoriesChanged={() => void loadStories()}
          onToast={onToast}
        />
      )}
    </section>
  );
}
