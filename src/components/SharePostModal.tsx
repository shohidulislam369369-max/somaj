import React, { useEffect, useState } from 'react';
import {
  Check,
  Globe,
  Link2,
  Lock,
  MessageCircle,
  Send,
  Share2,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatRelativePostTime } from '../lib/time.ts';
import {
  ActiveActor,
  BootstrapPayload,
  Locale,
  MessengerConversation,
  MessengerInboxPayload,
  PostItem,
} from '../types/somaj.ts';

interface SharePostModalProps {
  post: PostItem | null;
  data?: BootstrapPayload;
  locale: Locale;
  activeActor: ActiveActor | null;
  isSignedIn: boolean;
  onClose: () => void;
  onRequireSignIn: () => void;
  onShared?: (result: {
    postId: number;
    shareCount: number;
    createdPost: PostItem | null;
  }) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

export function SharePostModal({
  post,
  data,
  locale,
  activeActor,
  isSignedIn,
  onClose,
  onRequireSignIn,
  onShared,
  onRefresh,
  onToast,
}: SharePostModalProps) {
  const [caption, setCaption] = useState('');
  const [visibility, setVisibility] = useState<'PUBLIC' | 'CONNECTIONS' | 'WORLD_ONLY'>('PUBLIC');
  const [worldId, setWorldId] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);

  // Send in Messenger sub-panel
  const [messengerOpen, setMessengerOpen] = useState(false);
  const [conversations, setConversations] = useState<MessengerConversation[]>([]);
  const [loadingConvos, setLoadingConvos] = useState(false);
  const [sentConvIds, setSentConvIds] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (!post) return;
    setCaption('');
    setVisibility('PUBLIC');
    setWorldId(0);
    setCopied(false);
    setMessengerOpen(false);
    setSentConvIds(new Set());
  }, [post?.id]);

  if (!post) return null;

  const targetPostId = post.sharedPostId && post.sharedPostId > 0 ? post.sharedPostId : post.id;
  const previewAuthor = post.sharedPost?.unavailable
    ? post.actorDisplayName
    : post.sharedPost?.actorDisplayName || post.actorDisplayName;
  const previewBody = post.sharedPost?.unavailable
    ? post.body
    : post.sharedPost?.body || post.body || post.title;
  const previewThumb =
    (post.sharedPost && !post.sharedPost.unavailable
      ? post.sharedPost.mediaUrls?.[0]
      : post.mediaUrls?.[0]) || '';

  const shareUrl = `${window.location.origin}/?post=${targetPostId}`;

  const handleShareToFeed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        shareCount: number;
        createdPost: PostItem | null;
      }>(`/posts/${post.id}/share`, {
        method: 'POST',
        body: {
          mode: 'TIMELINE',
          caption,
          visibility: worldId > 0 ? 'WORLD_ONLY' : visibility,
          worldId: worldId > 0 ? worldId : null,
          sourceLocale: locale,
        },
        actor: activeActor,
        locale,
      });

      onShared?.({
        postId: post.id,
        shareCount: res.shareCount,
        createdPost: res.createdPost,
      });
      await onRefresh();
      onToast(
        locale === 'bn'
          ? 'পোস্টটি আপনার ফিডে শেয়ার হয়েছে।'
          : 'Shared to your Feed.',
      );
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Share failed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyLink = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      }
      setCopied(true);
      if (isSignedIn) {
        const res = await apiRequest<{ shareCount: number }>(`/posts/${post.id}/share`, {
          method: 'POST',
          body: { mode: 'COPY_LINK' },
          actor: activeActor,
          locale,
        });
        onShared?.({
          postId: post.id,
          shareCount: res.shareCount,
          createdPost: null,
        });
      }
      onToast(locale === 'bn' ? 'পোস্টের লিঙ্ক কপি হয়েছে।' : 'Post link copied to clipboard.');
    } catch {
      onToast(locale === 'bn' ? 'লিঙ্ক কপি করা যায়নি।' : 'Could not copy link.', 'error');
    }
  };

  const handleOpenMessengerShare = async () => {
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    const next = !messengerOpen;
    setMessengerOpen(next);
    if (next && conversations.length === 0) {
      setLoadingConvos(true);
      try {
        const inbox = await apiRequest<MessengerInboxPayload>('/messenger/inbox', {
          actor: activeActor,
          locale,
        });
        setConversations(inbox.conversations.filter((c) => !c.isArchived));
      } catch {
        // ignore
      } finally {
        setLoadingConvos(false);
      }
    }
  };

  const handleSendToConversation = async (convId: number) => {
    if (sentConvIds.has(convId)) return;
    try {
      const snippet = previewBody ? `"${previewBody.slice(0, 120)}"` : '';
      const messageBody = [
        caption.trim(),
        locale === 'bn'
          ? `🔗 ${previewAuthor}-এর একটি পোস্ট শেয়ার করেছেন:`
          : `🔗 Shared a post by ${previewAuthor}:`,
        snippet,
        shareUrl,
      ]
        .filter(Boolean)
        .join('\n');

      await apiRequest(`/messenger/conversations/${convId}/messages`, {
        method: 'POST',
        body: { body: messageBody, messageType: 'TEXT', sourceLocale: locale },
        actor: activeActor,
        locale,
      });

      const res = await apiRequest<{ shareCount: number }>(`/posts/${post.id}/share`, {
        method: 'POST',
        body: { mode: 'MESSENGER' },
        actor: activeActor,
        locale,
      });
      onShared?.({
        postId: post.id,
        shareCount: res.shareCount,
        createdPost: null,
      });

      setSentConvIds((prev) => new Set(prev).add(convId));
      onToast(locale === 'bn' ? 'মেসেঞ্জারে পাঠানো হয়েছে।' : 'Sent in Messenger.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to send', 'error');
    }
  };

  const viewerName =
    data?.account?.personalProfile?.displayName || activeActor?.displayName || 'You';
  const viewerAvatar = data?.account?.personalProfile?.avatarUrl;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={locale === 'bn' ? 'পোস্ট শেয়ার করুন' : 'Share post'}
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#243B53] flex items-center justify-between">
          <div className="w-8" />
          <h2 className="text-base font-bold text-[#102A43] dark:text-white flex items-center gap-2">
            <Share2 className="w-4 h-4 text-[#2563EB]" />
            <span>{locale === 'bn' ? 'পোস্ট শেয়ার করুন' : 'Share'}</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8] flex items-center justify-center hover:bg-slate-200 dark:hover:bg-[#163452]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleShareToFeed} className="overflow-y-auto p-5 space-y-4">
          {/* Sharer Identity & Audience */}
          <div className="flex items-center gap-3">
            {viewerAvatar ? (
              <img
                src={viewerAvatar}
                alt={viewerName}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-[#243B53]"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#102A43] to-[#2563EB] text-white font-bold flex items-center justify-center">
                {viewerName.charAt(0).toUpperCase()}
              </div>
            )}

            <div className="flex-1 min-w-0">
              <div className="text-sm font-bold text-[#102A43] dark:text-white truncate">
                {viewerName}
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F0F2F5] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] text-xs font-medium text-[#172B4D] dark:text-slate-200">
                  {visibility === 'PUBLIC' ? (
                    <Globe className="w-3 h-3 text-[#2563EB]" />
                  ) : visibility === 'CONNECTIONS' ? (
                    <Users className="w-3 h-3 text-[#12B8A6]" />
                  ) : (
                    <Lock className="w-3 h-3" />
                  )}
                  <select
                    aria-label="Share audience"
                    value={visibility}
                    onChange={(e) =>
                      setVisibility(e.target.value as 'PUBLIC' | 'CONNECTIONS' | 'WORLD_ONLY')
                    }
                    className="bg-transparent focus:outline-none text-xs"
                  >
                    <option value="PUBLIC">{locale === 'bn' ? 'সবার জন্য' : 'Public'}</option>
                    <option value="CONNECTIONS">
                      {locale === 'bn' ? 'কানেকশন' : 'Connections'}
                    </option>
                    <option value="WORLD_ONLY">
                      {locale === 'bn' ? 'কমিউনিটি' : 'Community'}
                    </option>
                  </select>
                </div>

                {(data?.worlds ?? []).length > 0 && (
                  <select
                    aria-label="Share to community"
                    value={worldId}
                    onChange={(e) => setWorldId(Number(e.target.value))}
                    className="px-2 py-0.5 rounded-md bg-[#F0F2F5] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] text-xs text-[#172B4D] dark:text-slate-200 max-w-44 truncate"
                  >
                    <option value={0}>
                      {locale === 'bn' ? 'আপনার ফিডে' : 'Your Feed'}
                    </option>
                    {(data?.worlds ?? []).map((w) => (
                      <option key={w.id} value={w.id}>
                        {locale === 'bn' ? w.nameBn || w.name : w.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          </div>

          {/* Optional Thoughts / Caption */}
          <textarea
            rows={3}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder={
              locale === 'bn'
                ? 'এই পোস্ট সম্পর্কে কিছু লিখুন... (ঐচ্ছিক)'
                : 'Say something about this... (optional)'
            }
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#172B4D] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
          />

          {/* Compact Original Post Preview */}
          <div className="rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] p-3 flex items-start gap-3">
            {previewThumb && (
              <img
                src={previewThumb}
                alt="Shared post preview"
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-lg object-cover border border-slate-200 dark:border-[#243B53] shrink-0"
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-[#102A43] dark:text-white truncate">
                {previewAuthor}
              </div>
              <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                {formatRelativePostTime(post.createdAt, locale)}
              </div>
              {previewBody && (
                <p className="mt-1 text-xs text-[#172B4D] dark:text-slate-200 line-clamp-2">
                  {previewBody}
                </p>
              )}
            </div>
          </div>

          {/* Primary Share Now Button */}
          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
          >
            <Share2 className="w-4 h-4" />
            <span>
              {submitting
                ? locale === 'bn'
                  ? 'শেয়ার হচ্ছে...'
                  : 'Sharing...'
                : locale === 'bn'
                ? 'এখনই শেয়ার করুন'
                : 'Share now'}
            </span>
          </button>

          {/* Secondary Facebook Share Targets */}
          <div className="pt-3 border-t border-slate-200 dark:border-[#243B53] space-y-2.5">
            <div className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
              {locale === 'bn' ? 'অন্যান্য মাধ্যমে পাঠান' : 'Send to'}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => void handleOpenMessengerShare()}
                className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] hover:border-[#2563EB] text-xs font-semibold text-[#102A43] dark:text-white"
              >
                <MessageCircle className="w-4 h-4 text-[#2563EB]" />
                <span>{locale === 'bn' ? 'মেসেঞ্জারে পাঠান' : 'Send in Messenger'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] hover:border-[#12B8A6] text-xs font-semibold text-[#102A43] dark:text-white"
              >
                {copied ? (
                  <Check className="w-4 h-4 text-[#12B8A6]" />
                ) : (
                  <Link2 className="w-4 h-4 text-[#12B8A6]" />
                )}
                <span>
                  {copied
                    ? locale === 'bn'
                      ? 'লিঙ্ক কপি হয়েছে'
                      : 'Link copied'
                    : locale === 'bn'
                    ? 'লিঙ্ক কপি করুন'
                    : 'Copy link'}
                </span>
              </button>
            </div>

            {messengerOpen && (
              <div className="rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] p-3 space-y-2 max-h-48 overflow-y-auto">
                {loadingConvos ? (
                  <div className="text-xs text-[#526077] dark:text-[#9FB3C8] py-2 text-center">
                    {locale === 'bn' ? 'চ্যাট লোড হচ্ছে...' : 'Loading chats...'}
                  </div>
                ) : conversations.length === 0 ? (
                  <div className="text-xs text-[#526077] dark:text-[#9FB3C8] py-2 text-center">
                    {locale === 'bn'
                      ? 'কোনো সক্রিয় মেসেঞ্জার কথোপকথন পাওয়া যায়নি।'
                      : 'No active Messenger conversations yet.'}
                  </div>
                ) : (
                  conversations.slice(0, 8).map((conv) => {
                    const isSent = sentConvIds.has(conv.id);
                    return (
                      <div
                        key={conv.id}
                        className="flex items-center justify-between gap-2 py-1"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#102A43] to-[#2563EB] text-white text-xs font-bold flex items-center justify-center shrink-0">
                            {(conv.title || 'C').charAt(0).toUpperCase()}
                          </div>
                          <span className="text-xs font-semibold text-[#102A43] dark:text-white truncate">
                            {conv.title}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={isSent}
                          onClick={() => void handleSendToConversation(conv.id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 ${
                            isSent
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : 'bg-[#2563EB] text-white hover:bg-blue-700'
                          }`}
                        >
                          {isSent ? <Check className="w-3 h-3" /> : <Send className="w-3 h-3" />}
                          <span>
                            {isSent
                              ? locale === 'bn'
                                ? 'পাঠানো হয়েছে'
                                : 'Sent'
                              : locale === 'bn'
                              ? 'পাঠান'
                              : 'Send'}
                          </span>
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
