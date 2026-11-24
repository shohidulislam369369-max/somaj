import React, { useEffect, useState } from 'react';
import { Link2, MessageCircle, Repeat2, Share2, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatRelativePostTime } from '../lib/time.ts';
import { ActorType, Locale } from '../types/somaj.ts';

interface ShareEntry {
  id: number;
  userId: number;
  actorType: ActorType;
  actorId: number;
  actorDisplayName: string;
  shareMode: 'TIMELINE' | 'MESSENGER' | 'COPY_LINK' | string;
  createdAt: string;
}

interface PostSharesModalProps {
  postId: number | null;
  locale: Locale;
  onClose: () => void;
  onOpenProfile?: (actorType: ActorType, actorId: number) => void;
}

export function PostSharesModal({
  postId,
  locale,
  onClose,
  onOpenProfile,
}: PostSharesModalProps) {
  const [items, setItems] = useState<ShareEntry[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!postId) return;
    let active = true;
    setLoading(true);
    void apiRequest<ShareEntry[]>(`/posts/${postId}/shares`, { locale })
      .then((res) => {
        if (active) setItems(res);
      })
      .catch(() => {
        if (active) setItems([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [postId, locale]);

  if (!postId) return null;

  const modeBadge = (mode: string) => {
    if (mode === 'MESSENGER') {
      return {
        icon: MessageCircle,
        label: locale === 'bn' ? 'মেসেঞ্জারে পাঠিয়েছেন' : 'Sent in Messenger',
      };
    }
    if (mode === 'COPY_LINK') {
      return {
        icon: Link2,
        label: locale === 'bn' ? 'লিঙ্ক কপি করেছেন' : 'Copied link',
      };
    }
    return {
      icon: Repeat2,
      label: locale === 'bn' ? 'ফিডে শেয়ার করেছেন' : 'Shared to Feed',
    };
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={locale === 'bn' ? 'যারা শেয়ার করেছেন' : 'People who shared this'}
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[80vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#243B53] flex items-center justify-between">
          <div className="w-8" />
          <h2 className="text-base font-bold text-[#102A43] dark:text-white flex items-center gap-2">
            <Share2 className="w-4 h-4 text-[#2563EB]" />
            <span>
              {locale === 'bn' ? 'যারা এটি শেয়ার করেছেন' : 'People who shared this'}
            </span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shares list"
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8] flex items-center justify-center hover:bg-slate-200 dark:hover:bg-[#163452]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-4 divide-y divide-slate-100 dark:divide-[#243B53]">
          {loading ? (
            <div className="py-6 text-center text-xs text-[#526077] dark:text-[#9FB3C8]">
              {locale === 'bn' ? 'লোড হচ্ছে...' : 'Loading shares...'}
            </div>
          ) : items.length === 0 ? (
            <div className="py-6 text-center text-xs text-[#526077] dark:text-[#9FB3C8]">
              {locale === 'bn'
                ? 'এখনো বিস্তারিত শেয়ার তালিকা পাওয়া যায়নি।'
                : 'No share activity details recorded yet.'}
            </div>
          ) : (
            items.map((item) => {
              const badge = modeBadge(item.shareMode);
              const BadgeIcon = badge.icon;
              return (
                <div key={item.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#102A43] to-[#2563EB] text-white text-xs font-bold flex items-center justify-center shrink-0">
                      {(item.actorDisplayName || 'S').charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenProfile && item.actorId > 0) {
                            onOpenProfile(item.actorType, item.actorId);
                            onClose();
                          }
                        }}
                        className="text-sm font-bold text-[#102A43] dark:text-white hover:underline truncate block text-left"
                      >
                        {item.actorDisplayName}
                      </button>
                      <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8] flex items-center gap-1.5">
                        <BadgeIcon className="w-3 h-3 text-[#2563EB]" />
                        <span>{badge.label}</span>
                        <span>·</span>
                        <span>{formatRelativePostTime(item.createdAt, locale)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
