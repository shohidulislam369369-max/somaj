import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  CornerDownRight,
  Edit3,
  MoreHorizontal,
  PenLine,
  Send,
  Smile,
  SmilePlus,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { VerifiedBadge } from './VerifiedBadge.tsx';
import { formatRelativePostTime } from '../lib/time.ts';
import {
  ActiveActor,
  ActorType,
  CommentSortMode,
  Locale,
  PostCommentItem,
  ReactionType,
} from '../types/somaj.ts';
import { ExpandablePostText } from './ExpandablePostText.tsx';
import { FACEBOOK_REACTIONS, getReactionMeta } from './PostReactions.tsx';

interface PostCommentsSectionProps {
  postId: number;
  locale: Locale;
  activeActor: ActiveActor | null;
  viewerAvatarUrl?: string;
  isSignedIn: boolean;
  onRequireSignIn: () => void;
  onOpenProfile?: (actorType: ActorType, actorId: number) => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
  onCommentCountDelta?: (postId: number, delta: number) => void;
  onRefresh?: () => Promise<void>;
}

const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🎉', '🔥', '😍', '👏', '🤝', '💡'];

async function compressCommentImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 960;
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

function AvatarCircle({
  name,
  avatarUrl,
  sizeClass = 'w-8 h-8 text-xs',
  onClick,
}: {
  name: string;
  avatarUrl?: string;
  sizeClass?: string;
  onClick?: () => void;
}) {
  const [imgError, setImgError] = useState(false);
  const initials = (name || 'S').trim().charAt(0).toUpperCase();

  const content =
    avatarUrl && !imgError ? (
      <img
        src={avatarUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`${sizeClass} rounded-full object-cover border border-slate-200 dark:border-[#243B53] shrink-0`}
      />
    ) : (
      <div
        className={`${sizeClass} rounded-full bg-gradient-to-br from-[#102A43] to-[#2563EB] text-white font-bold flex items-center justify-center shrink-0`}
      >
        {initials}
      </div>
    );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
        aria-label={name}
      >
        {content}
      </button>
    );
  }
  return content;
}

function CommentLikeControl({
  myReaction,
  locale,
  onReact,
}: {
  myReaction: ReactionType | null;
  locale: Locale;
  onReact: (reactionType: ReactionType) => Promise<void>;
}) {
  const [trayOpen, setTrayOpen] = useState(false);
  const [hovered, setHovered] = useState<ReactionType | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const longPressRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);

  const activeMeta = getReactionMeta(myReaction);

  useEffect(() => {
    if (!trayOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setTrayOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTrayOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [trayOpen]);

  useEffect(() => {
    return () => {
      if (openTimerRef.current) window.clearTimeout(openTimerRef.current);
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
      if (longPressRef.current) window.clearTimeout(longPressRef.current);
    };
  }, []);

  const clearTimers = () => {
    if (openTimerRef.current) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  return (
    <div
      ref={wrapRef}
      onMouseEnter={() => {
        clearTimers();
        openTimerRef.current = window.setTimeout(() => setTrayOpen(true), 220);
      }}
      onMouseLeave={() => {
        clearTimers();
        closeTimerRef.current = window.setTimeout(() => {
          setTrayOpen(false);
          setHovered(null);
        }, 250);
      }}
      className="relative inline-flex items-center gap-0.5"
    >
      {trayOpen && (
        <div
          role="menu"
          aria-label={locale === 'bn' ? 'মন্তব্যে অনুভূতি দিন' : 'React to comment'}
          className="absolute left-0 bottom-full pb-1.5 z-30"
        >
          <div className="flex items-center gap-1 px-2 py-1 rounded-full bg-white dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] shadow-xl">
            {FACEBOOK_REACTIONS.map((rx) => {
              const label = locale === 'bn' ? rx.labelBn : rx.labelEn;
              const isSelected = myReaction === rx.type;
              return (
                <button
                  key={rx.type}
                  type="button"
                  role="menuitem"
                  aria-label={label}
                  onMouseEnter={() => setHovered(rx.type)}
                  onMouseLeave={() => setHovered(null)}
                  onClick={() => {
                    setTrayOpen(false);
                    setHovered(null);
                    void onReact(rx.type);
                  }}
                  className={`relative w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-lg sm:text-xl leading-none transition-transform duration-150 hover:scale-125 hover:-translate-y-1 ${
                    isSelected
                      ? 'bg-[#2563EB]/10 ring-2 ring-[#2563EB]'
                      : 'hover:bg-slate-100 dark:hover:bg-[#163452]'
                  }`}
                >
                  {hovered === rx.type && (
                    <span className="absolute -top-7 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full bg-[#102A43] text-white text-[10px] font-semibold whitespace-nowrap shadow pointer-events-none">
                      {label}
                    </span>
                  )}
                  <span aria-hidden="true">{rx.emoji}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <button
        type="button"
        onTouchStart={() => {
          longPressedRef.current = false;
          if (longPressRef.current) window.clearTimeout(longPressRef.current);
          longPressRef.current = window.setTimeout(() => {
            longPressedRef.current = true;
            setTrayOpen(true);
          }, 340);
        }}
        onTouchEnd={() => {
          if (longPressRef.current) {
            window.clearTimeout(longPressRef.current);
            longPressRef.current = null;
          }
        }}
        onClick={() => {
          if (longPressedRef.current) {
            longPressedRef.current = false;
            return;
          }
          void onReact(myReaction ?? 'like');
        }}
        className={`font-semibold hover:underline inline-flex items-center gap-1 py-0.5 ${
          activeMeta ? activeMeta.activeClass : 'text-[#526077] dark:text-[#9FB3C8]'
        }`}
      >
        {activeMeta ? (
          <>
            <span aria-hidden="true">{activeMeta.emoji}</span>
            <span>{locale === 'bn' ? activeMeta.labelBn : activeMeta.labelEn}</span>
          </>
        ) : (
          <span>{locale === 'bn' ? 'লাইক' : 'Like'}</span>
        )}
      </button>

      <button
        type="button"
        onClick={() => setTrayOpen((v) => !v)}
        aria-label={locale === 'bn' ? 'ইমোজি বাছাই' : 'Choose reaction'}
        className="p-0.5 rounded text-[#526077] dark:text-[#9FB3C8] hover:text-[#2563EB] inline-flex items-center"
      >
        <SmilePlus className="w-3 h-3" />
      </button>
    </div>
  );
}

function CommentBubbleReactions({
  comment,
  locale,
}: {
  comment: PostCommentItem;
  locale: Locale;
}) {
  const [open, setOpen] = useState(false);

  const active = useMemo(() => {
    return (Object.entries(comment.reactionCounts ?? {}) as Array<[ReactionType, number]>)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1]);
  }, [comment.reactionCounts]);

  if (comment.totalReactions <= 0 || active.length === 0) return null;
  const topThree = active.slice(0, 3);

  return (
    <div
      className="relative inline-flex"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-white dark:bg-[#163452] border border-slate-200 dark:border-[#243B53] shadow-xs text-[11px] font-semibold text-[#526077] dark:text-slate-200 tabular-nums"
      >
        <span className="inline-flex items-center -space-x-1">
          {topThree.map(([type], idx) => {
            const meta = getReactionMeta(type);
            if (!meta) return null;
            return (
              <span
                key={type}
                style={{ zIndex: 5 - idx }}
                className="text-[11px] leading-none"
              >
                {meta.emoji}
              </span>
            );
          })}
        </span>
        <span>{comment.totalReactions}</span>
      </button>

      {open && (
        <div className="absolute right-0 bottom-full mb-1 z-30 min-w-36 rounded-xl bg-[#102A43] dark:bg-[#0B192C] text-white border border-slate-700 shadow-xl p-2 space-y-1 text-[11px]">
          {active.map(([type, count]) => {
            const meta = getReactionMeta(type);
            if (!meta) return null;
            return (
              <div key={type} className="flex items-center justify-between gap-3">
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
  );
}

function CommentComposerBox({
  locale,
  avatarName,
  avatarUrl,
  placeholder,
  replyTargetName,
  onClearReplyTarget,
  autoFocus,
  submitting,
  onSubmit,
  compact = false,
}: {
  locale: Locale;
  avatarName: string;
  avatarUrl?: string;
  placeholder: string;
  replyTargetName?: string;
  onClearReplyTarget?: () => void;
  autoFocus?: boolean;
  submitting: boolean;
  onSubmit: (payload: { body: string; mediaUrl: string }) => Promise<boolean>;
  compact?: boolean;
}) {
  const [draft, setDraft] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (autoFocus) {
      setTimeout(() => textareaRef.current?.focus(), 20);
    }
  }, [autoFocus, replyTargetName]);

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressCommentImage(file);
      setMediaUrl(compressed);
    } catch {
      // ignore invalid file
    }
    e.target.value = '';
  };

  const submitForm = async () => {
    if (submitting) return;
    if (!draft.trim() && !mediaUrl) return;
    const ok = await onSubmit({ body: draft.trim(), mediaUrl });
    if (ok) {
      setDraft('');
      setMediaUrl('');
      setShowEmojiPicker(false);
    }
  };

  return (
    <div className="flex items-start gap-2">
      <AvatarCircle
        name={avatarName}
        avatarUrl={avatarUrl}
        sizeClass={compact ? 'w-6 h-6 text-[10px]' : 'w-8 h-8 text-xs'}
      />

      <div className="flex-1 min-w-0">
        {replyTargetName && (
          <div className="flex items-center justify-between gap-2 px-2 pb-1 text-[11px] text-[#526077] dark:text-[#9FB3C8]">
            <span>
              {locale === 'bn' ? 'উত্তর দিচ্ছেন:' : 'Replying to'}{' '}
              <strong className="text-[#2563EB] dark:text-blue-400">@{replyTargetName}</strong>
            </span>
            {onClearReplyTarget && (
              <button
                type="button"
                onClick={onClearReplyTarget}
                className="text-[#526077] hover:text-rose-500 font-medium"
              >
                {locale === 'bn' ? 'বাতিল' : 'Cancel'}
              </button>
            )}
          </div>
        )}

        <div className="rounded-2xl bg-[#F0F2F5] dark:bg-[#0B192C] border border-slate-200/80 dark:border-[#243B53] px-3 py-2 focus-within:ring-2 focus-within:ring-[#2563EB]/30">
          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void submitForm();
              }
            }}
            placeholder={placeholder}
            className="w-full bg-transparent text-[13px] sm:text-sm text-[#172B4D] dark:text-slate-100 placeholder:text-[#64748B] resize-none focus:outline-none leading-snug max-h-28"
          />

          {mediaUrl && (
            <div className="relative inline-block mt-2">
              <img
                src={mediaUrl}
                alt="Comment attachment preview"
                referrerPolicy="no-referrer"
                className="max-h-28 rounded-xl border border-slate-200 dark:border-[#243B53] object-cover"
              />
              <button
                type="button"
                onClick={() => setMediaUrl('')}
                aria-label="Remove attachment"
                className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-slate-900/80 text-white flex items-center justify-center hover:bg-rose-600"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1.5 mt-1 border-t border-slate-200/60 dark:border-[#243B53]/70">
            <div className="relative flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowEmojiPicker((v) => !v)}
                aria-label={locale === 'bn' ? 'ইমোজি যোগ করুন' : 'Insert emoji'}
                className="p-1.5 rounded-full text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-200/70 dark:hover:bg-[#163452] hover:text-[#2563EB]"
              >
                <Smile className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label={locale === 'bn' ? 'ছবি যোগ করুন' : 'Attach a photo'}
                className="p-1.5 rounded-full text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-200/70 dark:hover:bg-[#163452] hover:text-[#12B8A6]"
              >
                <Camera className="w-4 h-4" />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoSelect}
                className="hidden"
              />

              {showEmojiPicker && (
                <div className="absolute left-0 bottom-full mb-2 z-30 bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl shadow-xl p-2 grid grid-cols-6 gap-1 w-52">
                  {QUICK_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => {
                        setDraft((prev) => `${prev}${em}`);
                        setShowEmojiPicker(false);
                        textareaRef.current?.focus();
                      }}
                      className="w-7 h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452] text-base flex items-center justify-center"
                    >
                      {em}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={submitting || (!draft.trim() && !mediaUrl)}
              onClick={() => void submitForm()}
              aria-label={locale === 'bn' ? 'মন্তব্য পাঠান' : 'Send comment'}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#2563EB] text-white disabled:opacity-40 hover:bg-blue-700 transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{locale === 'bn' ? 'পাঠান' : 'Send'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function PostCommentsSection({
  postId,
  locale,
  activeActor,
  viewerAvatarUrl,
  isSignedIn,
  onRequireSignIn,
  onOpenProfile,
  onToast,
  onCommentCountDelta,
  onRefresh,
}: PostCommentsSectionProps) {
  const [comments, setComments] = useState<PostCommentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [sortMode, setSortMode] = useState<CommentSortMode>('relevant');
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [submittingMain, setSubmittingMain] = useState(false);
  const [submittingReply, setSubmittingReply] = useState(false);
  const [visibleTopCount, setVisibleTopCount] = useState(5);

  // Reply composer state keyed by root comment ID
  const [replyState, setReplyState] = useState<{
    rootCommentId: number;
    targetCommentId: number;
    targetAuthorName: string;
  } | null>(null);

  // Thread expansion state (show all replies when > 2)
  const [expandedThreads, setExpandedThreads] = useState<Record<number, boolean>>({});

  // Edit / Menu / Lightbox states
  const [menuCommentId, setMenuCommentId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  useEffect(() => {
    if (menuCommentId === null && !sortMenuOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (menuCommentId !== null && !el?.closest('[data-dropdown-menu="comment-actions"]')) {
        setMenuCommentId(null);
        setConfirmDeleteId(null);
      }
      if (sortMenuOpen && !el?.closest('[data-dropdown-menu="comment-sort"]')) {
        setSortMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuCommentId(null);
        setConfirmDeleteId(null);
        setSortMenuOpen(false);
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
  }, [menuCommentId, sortMenuOpen]);

  const loadComments = useCallback(
    async (mode: CommentSortMode) => {
      setLoading(true);
      try {
        const rows = await apiRequest<PostCommentItem[]>(
          `/posts/${postId}/comments?sort=${mode}`,
          { actor: activeActor, locale },
        );
        setComments(rows);
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Failed to load comments', 'error');
      } finally {
        setLoading(false);
      }
    },
    [postId, activeActor, locale, onToast],
  );

  useEffect(() => {
    void loadComments(sortMode);
  }, [loadComments, sortMode]);

  const handleSubmitMainComment = async ({ body, mediaUrl }: { body: string; mediaUrl: string }) => {
    if (!isSignedIn) {
      onRequireSignIn();
      return false;
    }
    setSubmittingMain(true);
    try {
      const created = await apiRequest<PostCommentItem>(`/posts/${postId}/comments`, {
        method: 'POST',
        body: { body, mediaUrl, sourceLocale: locale },
        actor: activeActor,
        locale,
      });
      setComments((prev) => [created, ...prev]);
      onCommentCountDelta?.(postId, 1);
      if (onRefresh) await onRefresh();
      return true;
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Comment failed', 'error');
      return false;
    } finally {
      setSubmittingMain(false);
    }
  };

  const handleSubmitReply = async ({ body, mediaUrl }: { body: string; mediaUrl: string }) => {
    if (!isSignedIn) {
      onRequireSignIn();
      return false;
    }
    if (!replyState) return false;
    setSubmittingReply(true);
    try {
      const created = await apiRequest<PostCommentItem>(`/posts/${postId}/comments`, {
        method: 'POST',
        body: {
          body,
          mediaUrl,
          sourceLocale: locale,
          parentCommentId: replyState.rootCommentId,
          replyToCommentId: replyState.targetCommentId,
        },
        actor: activeActor,
        locale,
      });
      setComments((prev) =>
        prev.map((item) =>
          item.id === replyState.rootCommentId
            ? { ...item, replies: [...(item.replies ?? []), created] }
            : item,
        ),
      );
      setExpandedThreads((prev) => ({ ...prev, [replyState.rootCommentId]: true }));
      setReplyState(null);
      onCommentCountDelta?.(postId, 1);
      if (onRefresh) await onRefresh();
      return true;
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Reply failed', 'error');
      return false;
    } finally {
      setSubmittingReply(false);
    }
  };

  const handleReactComment = async (commentId: number, reactionType: ReactionType) => {
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    try {
      const res = await apiRequest<{
        commentId: number;
        reactionCounts: PostCommentItem['reactionCounts'];
        totalReactions: number;
        activeReaction: ReactionType | null;
      }>(`/comments/${commentId}/react`, {
        method: 'POST',
        body: { reactionType },
        actor: activeActor,
        locale,
      });

      const applyPatch = (c: PostCommentItem): PostCommentItem => {
        if (c.id === commentId) {
          return {
            ...c,
            reactionCounts: res.reactionCounts,
            totalReactions: res.totalReactions,
            myReaction: res.activeReaction,
          };
        }
        return {
          ...c,
          replies: (c.replies ?? []).map(applyPatch),
        };
      };

      setComments((prev) => prev.map(applyPatch));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Reaction failed', 'error');
    }
  };

  const handleSaveEdit = async (commentId: number) => {
    if (!editDraft.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      const updated = await apiRequest<PostCommentItem>(`/comments/${commentId}`, {
        method: 'PATCH',
        body: { body: editDraft.trim() },
        actor: activeActor,
        locale,
      });

      const applyEdit = (c: PostCommentItem): PostCommentItem => {
        if (c.id === commentId) {
          return { ...updated, replies: c.replies ?? [] };
        }
        return {
          ...c,
          replies: (c.replies ?? []).map(applyEdit),
        };
      };

      setComments((prev) => prev.map(applyEdit));
      setEditingCommentId(null);
      setEditDraft('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteComment = async (commentId: number) => {
    try {
      const res = await apiRequest<{
        deletedId: number;
        parentCommentId: number | null;
        deletedCount: number;
      }>(`/comments/${commentId}`, {
        method: 'DELETE',
        actor: activeActor,
        locale,
      });

      setMenuCommentId(null);
      setConfirmDeleteId(null);
      setComments((prev) =>
        prev
          .filter((c) => c.id !== commentId)
          .map((c) => ({
            ...c,
            replies: (c.replies ?? []).filter((r) => r.id !== commentId),
          })),
      );
      onCommentCountDelta?.(postId, -(res.deletedCount || 1));
      if (onRefresh) await onRefresh();
      onToast(locale === 'bn' ? 'মন্তব্য মুছে ফেলা হয়েছে।' : 'Comment deleted.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  const openProfileForComment = (c: PostCommentItem) => {
    if (!onOpenProfile || !c.actorId) return;
    onOpenProfile(c.actorType, c.actorId);
  };

  const renderCommentNode = (comment: PostCommentItem, rootId: number, isReply: boolean) => {
    const isEditing = editingCommentId === comment.id;
    const isMenuOpen = menuCommentId === comment.id;

    return (
      <div key={comment.id} className="flex items-start gap-2 group">
        <AvatarCircle
          name={comment.actorDisplayName}
          avatarUrl={comment.authorAvatarUrl}
          sizeClass={isReply ? 'w-6 h-6 text-[10px] mt-0.5' : 'w-8 h-8 text-xs mt-0.5'}
          onClick={comment.actorId && onOpenProfile ? () => openProfileForComment(comment) : undefined}
        />

        <div className="flex-1 min-w-0">
          {isEditing ? (
            <div className="rounded-2xl bg-[#F0F2F5] dark:bg-[#0B192C] border border-[#2563EB]/40 p-2.5 space-y-2">
              <textarea
                rows={2}
                value={editDraft}
                onChange={(e) => setEditDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setEditingCommentId(null);
                    setEditDraft('');
                  } else if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSaveEdit(comment.id);
                  }
                }}
                autoFocus
                className="w-full bg-transparent text-[13px] text-[#172B4D] dark:text-slate-100 focus:outline-none resize-none"
              />
              <div className="flex items-center justify-end gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setEditingCommentId(null);
                    setEditDraft('');
                  }}
                  className="px-2.5 py-1 rounded-md text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-200 dark:hover:bg-[#163452]"
                >
                  {locale === 'bn' ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={savingEdit || !editDraft.trim()}
                  onClick={() => void handleSaveEdit(comment.id)}
                  className="px-3 py-1 rounded-md font-semibold bg-[#2563EB] text-white disabled:opacity-50"
                >
                  {locale === 'bn' ? 'সংরক্ষণ' : 'Save'}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-1.5 max-w-full">
              <div
                className={`relative rounded-2xl bg-[#F0F2F5] dark:bg-[#0B192C] px-3.5 py-2 inline-block max-w-[calc(100%-28px)] ${
                  comment.totalReactions > 0 ? 'mb-1.5' : ''
                }`}
              >
                {comment.isPostAuthor && (
                  <div className="flex items-center gap-1 text-[10px] font-semibold text-[#2563EB] dark:text-blue-400 mb-0.5">
                    <PenLine className="w-2.5 h-2.5" />
                    <span>{locale === 'bn' ? 'লেখক' : 'Author'}</span>
                  </div>
                )}

                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => openProfileForComment(comment)}
                    className={`text-[13px] font-bold text-[#102A43] dark:text-white leading-snug text-left ${
                      comment.actorId && onOpenProfile ? 'hover:underline' : 'cursor-default'
                    }`}
                  >
                    {comment.actorDisplayName}
                  </button>
                  {comment.authorVerified && (
                    <VerifiedBadge size="xs" locale={locale} />
                  )}
                </div>

                {comment.body && (
                  <div className="mt-0.5 text-[13px] sm:text-sm text-[#172B4D] dark:text-slate-100 leading-snug break-words">
                    {isReply && comment.replyToAuthorName ? (
                      <span>
                        <span className="font-semibold text-[#2563EB] dark:text-blue-400 mr-1.5">
                          @{comment.replyToAuthorName}
                        </span>
                        <ExpandablePostText
                          text={comment.body}
                          locale={locale}
                          maxChars={220}
                          maxLines={4}
                          className="inline text-[13px] sm:text-sm text-[#172B4D] dark:text-slate-100 leading-snug whitespace-pre-line"
                        />
                      </span>
                    ) : (
                      <ExpandablePostText
                        text={comment.body}
                        locale={locale}
                        maxChars={220}
                        maxLines={4}
                        className="text-[13px] sm:text-sm text-[#172B4D] dark:text-slate-100 leading-snug whitespace-pre-line"
                      />
                    )}
                  </div>
                )}

                {comment.mediaUrl && (
                  <button
                    type="button"
                    onClick={() => setLightboxImage(comment.mediaUrl)}
                    className="block mt-2 rounded-xl overflow-hidden border border-slate-200 dark:border-[#243B53]"
                  >
                    <img
                      src={comment.mediaUrl}
                      alt="Comment attachment"
                      referrerPolicy="no-referrer"
                      className="max-h-52 w-auto object-cover"
                    />
                  </button>
                )}

                {comment.totalReactions > 0 && (
                  <div className="absolute -bottom-2.5 right-2">
                    <CommentBubbleReactions comment={comment} locale={locale} />
                  </div>
                )}
              </div>

              {/* Three-dot Edit/Delete Action Menu */}
              {(comment.isAuthorViewer || comment.canDelete) && (
                <div data-dropdown-menu="comment-actions" className="relative self-center">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteId(null);
                      setMenuCommentId((prev) => (prev === comment.id ? null : comment.id));
                    }}
                    aria-label={locale === 'bn' ? 'মন্তব্যের অপশন' : 'Comment options'}
                    className="p-1.5 rounded-full text-[#64748B] hover:bg-slate-200/70 dark:hover:bg-[#163452] opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>

                  {isMenuOpen && (
                    <div className="absolute right-0 top-8 z-30 w-44 rounded-xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] shadow-xl py-1 text-xs">
                      {comment.isAuthorViewer && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuCommentId(null);
                            setEditingCommentId(comment.id);
                            setEditDraft(comment.body);
                          }}
                          className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-[#163452] text-[#172B4D] dark:text-slate-100"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>{locale === 'bn' ? 'সম্পাদনা করুন' : 'Edit'}</span>
                        </button>
                      )}
                      {comment.canDelete &&
                        (confirmDeleteId === comment.id ? (
                          <div className="px-3 py-2 space-y-1.5 bg-rose-50 dark:bg-rose-950/30">
                            <p className="text-[11px] font-medium text-rose-700 dark:text-rose-300">
                              {locale === 'bn' ? 'নিশ্চিত মুছবেন?' : 'Delete this comment?'}
                            </p>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleDeleteComment(comment.id)}
                                className="px-2 py-1 rounded bg-rose-600 text-white font-semibold text-[11px]"
                              >
                                {locale === 'bn' ? 'মুছুন' : 'Delete'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 rounded text-[#526077] dark:text-[#9FB3C8] text-[11px]"
                              >
                                {locale === 'bn' ? 'না' : 'Cancel'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(comment.id)}
                            className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-rose-600 dark:text-rose-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{locale === 'bn' ? 'মুছে ফেলুন' : 'Delete'}</span>
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Action Row below bubble: Time, Like+Emoji Dock, Reply, Edited */}
          {!isEditing && (
            <div className="flex flex-wrap items-center gap-3 px-2.5 mt-1 text-[11.5px] text-[#526077] dark:text-[#9FB3C8]">
              <span title={new Date(comment.createdAt).toLocaleString()}>
                {formatRelativePostTime(comment.createdAt, locale)}
              </span>

              <CommentLikeControl
                myReaction={comment.myReaction}
                locale={locale}
                onReact={(rx) => handleReactComment(comment.id, rx)}
              />

              <button
                type="button"
                onClick={() => {
                  if (!isSignedIn) {
                    onRequireSignIn();
                    return;
                  }
                  setReplyState({
                    rootCommentId: rootId,
                    targetCommentId: comment.id,
                    targetAuthorName: comment.actorDisplayName,
                  });
                }}
                className="font-semibold hover:underline text-[#526077] dark:text-[#9FB3C8] hover:text-[#102A43] dark:hover:text-white"
              >
                {locale === 'bn' ? 'উত্তর দিন' : 'Reply'}
              </button>

              {comment.editedAt && (
                <span className="text-[11px] opacity-75">
                  · {locale === 'bn' ? 'সম্পাদিত' : 'Edited'}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const sortLabels: Record<CommentSortMode, { en: string; bn: string; descEn: string; descBn: string }> = {
    relevant: {
      en: 'Most relevant',
      bn: 'সবচেয়ে প্রাসঙ্গিক',
      descEn: 'Show most engaging comments first',
      descBn: 'সর্বাধিক সাড়া পাওয়া মন্তব্যগুলো আগে দেখাবে',
    },
    newest: {
      en: 'Newest',
      bn: 'সর্বশেষ',
      descEn: 'Show all comments, newest first',
      descBn: 'সব মন্তব্য, নতুনগুলো সবার আগে দেখাবে',
    },
    all: {
      en: 'All comments',
      bn: 'সব মন্তব্য',
      descEn: 'Show all comments chronologically',
      descBn: 'সময়ানুক্রমিকভাবে সব মন্তব্য দেখাবে',
    },
  };

  const visibleComments = comments.slice(0, visibleTopCount);
  const hiddenCount = Math.max(0, comments.length - visibleComments.length);

  return (
    <div className="pt-3 border-t border-slate-100 dark:border-[#243B53] space-y-3">
      {/* Facebook-style Comment Sort Filter */}
      <div className="flex items-center justify-between gap-2">
        <div data-dropdown-menu="comment-sort" className="relative">
          <button
            type="button"
            onClick={() => setSortMenuOpen((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#526077] dark:text-[#9FB3C8] hover:text-[#102A43] dark:hover:text-white"
          >
            <span>{locale === 'bn' ? sortLabels[sortMode].bn : sortLabels[sortMode].en}</span>
            <ChevronDown className="w-3.5 h-3.5" />
          </button>

          {sortMenuOpen && (
            <div className="absolute left-0 top-6 z-30 w-64 rounded-xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] shadow-xl py-1.5">
              {(['relevant', 'newest', 'all'] as CommentSortMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setSortMode(mode);
                    setSortMenuOpen(false);
                  }}
                  className={`w-full px-3.5 py-2 text-left hover:bg-slate-100 dark:hover:bg-[#163452] ${
                    sortMode === mode ? 'bg-blue-50/70 dark:bg-[#163452]' : ''
                  }`}
                >
                  <div className="text-xs font-semibold text-[#102A43] dark:text-white">
                    {locale === 'bn' ? sortLabels[mode].bn : sortLabels[mode].en}
                  </div>
                  <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                    {locale === 'bn' ? sortLabels[mode].descBn : sortLabels[mode].descEn}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Main Comment Composer */}
      <CommentComposerBox
        locale={locale}
        avatarName={activeActor?.displayName || (locale === 'bn' ? 'আপনি' : 'You')}
        avatarUrl={viewerAvatarUrl}
        placeholder={locale === 'bn' ? 'একটি মন্তব্য লিখুন...' : 'Write a comment...'}
        autoFocus={true}
        submitting={submittingMain}
        onSubmit={handleSubmitMainComment}
      />

      {/* Comments & Nested Replies List */}
      {loading ? (
        <div className="space-y-2.5 py-2 animate-pulse">
          <div className="flex items-start gap-2">
            <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-[#243B53]" />
            <div className="h-12 w-56 rounded-2xl bg-slate-100 dark:bg-[#0B192C]" />
          </div>
          <div className="flex items-start gap-2">
            <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-[#243B53]" />
            <div className="h-10 w-44 rounded-2xl bg-slate-100 dark:bg-[#0B192C]" />
          </div>
        </div>
      ) : comments.length === 0 ? (
        <p className="text-xs text-center text-[#526077] dark:text-[#9FB3C8] py-2">
          {locale === 'bn'
            ? 'এখনো কোনো মন্তব্য নেই। প্রথম মন্তব্যটি আপনি লিখুন!'
            : 'No comments yet. Be the first to comment!'}
        </p>
      ) : (
        <div className="space-y-3">
          {visibleComments.map((comment) => {
            const replies = comment.replies ?? [];
            const isThreadExpanded = Boolean(expandedThreads[comment.id]);
            const shouldCollapseReplies = replies.length > 2 && !isThreadExpanded;
            const visibleReplies = shouldCollapseReplies ? replies.slice(-1) : replies;
            const collapsedRepliesCount = replies.length - visibleReplies.length;
            const isReplyingHere = replyState?.rootCommentId === comment.id;

            return (
              <div key={comment.id} className="space-y-2">
                {renderCommentNode(comment, comment.id, false)}

                {/* Replies Thread + Inline Reply Box */}
                {(replies.length > 0 || isReplyingHere) && (
                  <div className="ml-4 pl-3.5 sm:pl-4 border-l-2 border-slate-200 dark:border-[#243B53] space-y-2.5">
                    {shouldCollapseReplies && collapsedRepliesCount > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedThreads((prev) => ({ ...prev, [comment.id]: true }))
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#526077] dark:text-[#9FB3C8] hover:text-[#2563EB] hover:underline"
                      >
                        <CornerDownRight className="w-3.5 h-3.5" />
                        <span>
                          {locale === 'bn'
                            ? `সবগুলো ${replies.length}টি উত্তর দেখুন`
                            : `View all ${replies.length} replies`}
                        </span>
                      </button>
                    )}

                    {visibleReplies.map((reply) => renderCommentNode(reply, comment.id, true))}

                    {isThreadExpanded && replies.length > 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedThreads((prev) => ({ ...prev, [comment.id]: false }))
                        }
                        className="text-[11px] font-semibold text-[#526077] dark:text-[#9FB3C8] hover:underline"
                      >
                        {locale === 'bn' ? 'উত্তরগুলো সংক্ষিপ্ত করুন' : 'Hide replies'}
                      </button>
                    )}

                    {isReplyingHere && replyState && (
                      <CommentComposerBox
                        locale={locale}
                        avatarName={activeActor?.displayName || (locale === 'bn' ? 'আপনি' : 'You')}
                        avatarUrl={viewerAvatarUrl}
                        placeholder={
                          locale === 'bn'
                            ? `${replyState.targetAuthorName}-কে উত্তর লিখুন...`
                            : `Reply to ${replyState.targetAuthorName}...`
                        }
                        replyTargetName={replyState.targetAuthorName}
                        onClearReplyTarget={() => setReplyState(null)}
                        autoFocus={true}
                        submitting={submittingReply}
                        onSubmit={handleSubmitReply}
                        compact={true}
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => setVisibleTopCount((prev) => prev + 6)}
              className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8] hover:text-[#2563EB] hover:underline"
            >
              {locale === 'bn'
                ? `আরও মন্তব্য দেখুন (আরও ${hiddenCount}টি)`
                : `View more comments (${hiddenCount} more)`}
            </button>
          )}
        </div>
      )}

      {/* Comment Photo Lightbox */}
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
            alt="Comment attachment full preview"
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[90vh] rounded-lg object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
