import React, { useEffect, useState } from 'react';
import {
  Archive,
  BarChart3,
  Clock,
  Eye,
  Globe,
  Heart,
  Lock,
  MessageCircle,
  Sparkles,
  Trash2,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatRelativePostTime } from '../lib/time.ts';
import {
  Locale,
  StoryArchivePayload,
  StoryAudienceType,
  StoryItem,
} from '../types/somaj.ts';

interface StoryArchiveModalProps {
  locale: Locale;
  onClose: () => void;
  onStoriesChanged: () => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

export function StoryArchiveModal({
  locale,
  onClose,
  onStoriesChanged,
  onToast,
}: StoryArchiveModalProps) {
  const bn = locale === 'bn';
  const [tab, setTab] = useState<'active' | 'archive' | 'muted'>('active');
  const [loading, setLoading] = useState(true);
  const [payload, setPayload] = useState<StoryArchivePayload>({
    activeStories: [],
    archivedStories: [],
    mutedCreators: [],
  });
  const [busyId, setBusyId] = useState<number | null>(null);

  const loadArchive = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<StoryArchivePayload>('/stories/archive', { locale });
      setPayload(res);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load story archive', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadArchive();
  }, [locale]);

  const handleDelete = async (storyId: number) => {
    setBusyId(storyId);
    try {
      await apiRequest(`/stories/${storyId}`, { method: 'DELETE', locale });
      setPayload((prev) => ({
        ...prev,
        activeStories: prev.activeStories.filter((s) => s.id !== storyId),
        archivedStories: prev.archivedStories.filter((s) => s.id !== storyId),
      }));
      onStoriesChanged();
      onToast(bn ? 'স্টোরি মুছে ফেলা হয়েছে।' : 'Story deleted.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete story', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleAudienceChange = async (story: StoryItem, nextAudience: StoryAudienceType) => {
    if (nextAudience === 'CUSTOM') return;
    setBusyId(story.id);
    try {
      const updated = await apiRequest<StoryItem>(`/stories/${story.id}/audience`, {
        method: 'PATCH',
        body: {
          audienceType: nextAudience,
          allowedUserIds: story.allowedUserIds ?? [],
          excludedUserIds: story.excludedUserIds ?? [],
        },
        locale,
      });
      setPayload((prev) => ({
        ...prev,
        activeStories: prev.activeStories.map((s) => (s.id === story.id ? updated : s)),
        archivedStories: prev.archivedStories.map((s) => (s.id === story.id ? updated : s)),
      }));
      onStoriesChanged();
      onToast(bn ? 'স্টোরির প্রাইভেসি আপডেট হয়েছে।' : 'Story audience updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update audience', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleUnmute = async (targetUserId: number) => {
    setBusyId(targetUserId);
    try {
      await apiRequest(`/stories/mute/${targetUserId}`, { method: 'POST', locale });
      setPayload((prev) => ({
        ...prev,
        mutedCreators: prev.mutedCreators.filter((m) => m.userId !== targetUserId),
      }));
      onStoriesChanged();
      onToast(bn ? 'ক্রিয়েটরের স্টোরি আনমিউট করা হয়েছে।' : 'Story creator unmuted.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to unmute creator', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const listToRender = tab === 'active' ? payload.activeStories : payload.archivedStories;
  const totalViews = [...payload.activeStories, ...payload.archivedStories].reduce(
    (sum, s) => sum + s.viewCount,
    0,
  );
  const totalReactions = [...payload.activeStories, ...payload.archivedStories].reduce(
    (sum, s) => sum + s.reactionCount,
    0,
  );
  const totalReplies = [...payload.activeStories, ...payload.archivedStories].reduce(
    (sum, s) => sum + s.replyCount,
    0,
  );

  const renderAudienceBadge = (aud: StoryAudienceType) => {
    if (aud === 'ONLY_ME') {
      return (
        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8]">
          <Lock className="w-2.5 h-2.5" />
          {bn ? 'শুধু আমি' : 'Only Me'}
        </span>
      );
    }
    if (aud === 'CONNECTIONS') {
      return (
        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-[#2563EB]">
          <Users className="w-2.5 h-2.5" />
          {bn ? 'বন্ধু' : 'Friends'}
        </span>
      );
    }
    if (aud === 'CUSTOM') {
      return (
        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/50 text-[#12B8A6]">
          <Sparkles className="w-2.5 h-2.5" />
          {bn ? 'কাস্টম' : 'Custom'}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8]">
        <Globe className="w-2.5 h-2.5" />
        {bn ? 'পাবলিক' : 'Public'}
      </span>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-[#243B53]">
          <div className="flex items-center gap-2">
            <Archive className="w-5 h-5 text-[#2563EB]" />
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#102A43] dark:text-white">
                {bn ? 'আমার স্টোরি ও আর্কাইভ' : 'My Stories & Archive'}
              </h2>
              <p className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                {bn ? 'ব্যক্তিগত আর্কাইভ, ইনসাইটস ও মিউটেড তালিকা' : 'Private archive, Story insights & muted creators'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-full bg-slate-100 dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Insights Summary */}
        <div className="grid grid-cols-3 gap-2 p-3 bg-[#F8FAFC] dark:bg-[#0B192C] border-b border-slate-200 dark:border-[#243B53]">
          <div className="bg-white dark:bg-[#102A43] rounded-xl p-2.5 border border-slate-200 dark:border-[#243B53]">
            <div className="flex items-center gap-1 text-[11px] text-[#526077] dark:text-[#9FB3C8]">
              <Eye className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>{bn ? 'মোট ভিউ' : 'Total Views'}</span>
            </div>
            <div className="text-base font-bold text-[#102A43] dark:text-white mt-0.5">
              {totalViews.toLocaleString()}
            </div>
          </div>
          <div className="bg-white dark:bg-[#102A43] rounded-xl p-2.5 border border-slate-200 dark:border-[#243B53]">
            <div className="flex items-center gap-1 text-[11px] text-[#526077] dark:text-[#9FB3C8]">
              <Heart className="w-3.5 h-3.5 text-rose-500" />
              <span>{bn ? 'রিয়েক্ট' : 'Reactions'}</span>
            </div>
            <div className="text-base font-bold text-[#102A43] dark:text-white mt-0.5">
              {totalReactions.toLocaleString()}
            </div>
          </div>
          <div className="bg-white dark:bg-[#102A43] rounded-xl p-2.5 border border-slate-200 dark:border-[#243B53]">
            <div className="flex items-center gap-1 text-[11px] text-[#526077] dark:text-[#9FB3C8]">
              <MessageCircle className="w-3.5 h-3.5 text-[#12B8A6]" />
              <span>{bn ? 'রিপ্লাই' : 'Replies'}</span>
            </div>
            <div className="text-base font-bold text-[#102A43] dark:text-white mt-0.5">
              {totalReplies.toLocaleString()}
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1.5 px-4 pt-3 border-b border-slate-200 dark:border-[#243B53]">
          {[
            {
              id: 'active' as const,
              label: bn
                ? `সক্রিয় (${payload.activeStories.length})`
                : `Active (${payload.activeStories.length})`,
            },
            {
              id: 'archive' as const,
              label: bn
                ? `আর্কাইভ (${payload.archivedStories.length})`
                : `Archive (${payload.archivedStories.length})`,
            },
            {
              id: 'muted' as const,
              label: bn
                ? `মিউটেড (${payload.mutedCreators.length})`
                : `Muted (${payload.mutedCreators.length})`,
            },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-2 text-xs font-semibold border-b-2 transition ${
                tab === t.id
                  ? 'border-[#2563EB] text-[#2563EB] dark:text-blue-300'
                  : 'border-transparent text-[#526077] dark:text-[#9FB3C8] hover:text-[#102A43]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {loading ? (
            <div className="py-12 text-center text-xs text-[#526077] dark:text-[#9FB3C8]">
              {bn ? 'লোড হচ্ছে...' : 'Loading stories...'}
            </div>
          ) : tab === 'muted' ? (
            payload.mutedCreators.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#526077] dark:text-[#9FB3C8]">
                {bn ? 'আপনি কারো স্টোরি মিউট করেননি।' : 'You have not muted any creators.'}
              </div>
            ) : (
              payload.mutedCreators.map((m) => (
                <div
                  key={m.userId}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {m.avatarUrl ? (
                      <img
                        src={m.avatarUrl}
                        alt={m.displayName}
                        className="w-10 h-10 rounded-full object-cover"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[#102A43] text-white flex items-center justify-center font-bold text-sm">
                        {m.displayName.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#102A43] dark:text-white truncate">
                        {m.displayName}
                      </div>
                      <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8] truncate">
                        @{m.handle}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === m.userId}
                    onClick={() => handleUnmute(m.userId)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-60"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>{bn ? 'আনমিউট' : 'Unmute'}</span>
                  </button>
                </div>
              ))
            )
          ) : listToRender.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#526077] dark:text-[#9FB3C8]">
              {tab === 'active'
                ? bn
                  ? 'এই মুহূর্তে আপনার কোনো সক্রিয় স্টোরি নেই।'
                  : 'You have no active stories right now.'
                : bn
                  ? 'আর্কাইভে এখনো কোনো মেয়াদোত্তীর্ণ স্টোরি নেই।'
                  : 'No archived stories yet. Expired stories with archiving enabled appear privately here.'}
            </div>
          ) : (
            listToRender.map((story) => (
              <div
                key={story.id}
                className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
              >
                {/* Thumbnail */}
                <div
                  className="w-16 h-24 rounded-xl overflow-hidden shrink-0 flex items-center justify-center border border-slate-200 dark:border-[#243B53]"
                  style={{ background: story.backgroundStyle }}
                >
                  {story.media?.url && story.storyType === 'PHOTO' ? (
                    <img
                      src={story.media.url}
                      alt={story.caption || 'Story'}
                      className="w-full h-full object-cover"
                    />
                  ) : story.media?.url && story.storyType === 'VIDEO' ? (
                    <video
                      src={story.media.url}
                      muted
                      playsInline
                      preload="metadata"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span
                      className="text-[9px] font-bold px-1 text-center line-clamp-4 leading-tight"
                      style={{ color: story.textColor }}
                    >
                      {story.textOverlay || story.caption}
                    </span>
                  )}
                </div>

                {/* Details + Insights */}
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {renderAudienceBadge(story.audienceType)}
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                        <Clock className="w-3 h-3" />
                        {formatRelativePostTime(story.createdAt, locale)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {story.audienceType !== 'CUSTOM' && (
                        <select
                          value={story.audienceType}
                          disabled={busyId === story.id}
                          onChange={(e) =>
                            handleAudienceChange(story, e.target.value as StoryAudienceType)
                          }
                          className="text-[11px] px-2 py-1 rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-[#102A43] dark:text-slate-200"
                        >
                          <option value="PUBLIC">{bn ? 'পাবলিক' : 'Public'}</option>
                          <option value="CONNECTIONS">{bn ? 'বন্ধু' : 'Friends'}</option>
                          <option value="ONLY_ME">{bn ? 'শুধু আমি' : 'Only Me'}</option>
                        </select>
                      )}
                      <button
                        type="button"
                        disabled={busyId === story.id}
                        onClick={() => handleDelete(story.id)}
                        aria-label="Delete story"
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs font-medium text-[#102A43] dark:text-white line-clamp-2">
                    {story.textOverlay || story.caption || `${story.storyType} Story`}
                  </p>

                  <div className="flex items-center gap-4 text-[11px] text-[#526077] dark:text-[#9FB3C8] pt-0.5">
                    <span className="inline-flex items-center gap-1">
                      <BarChart3 className="w-3.5 h-3.5 text-[#2563EB]" />
                      {story.viewCount} {bn ? 'ভিউ' : 'views'}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Heart className="w-3.5 h-3.5 text-rose-500" />
                      {story.reactionCount}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessageCircle className="w-3.5 h-3.5 text-[#12B8A6]" />
                      {story.replyCount}
                    </span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
