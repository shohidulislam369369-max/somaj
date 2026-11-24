import React from 'react';
import { ExternalLink, Lock, MapPin, Repeat2, Video } from 'lucide-react';
import { formatRelativePostTime } from '../lib/time.ts';
import { ActorType, Locale, SharedPostSnapshot } from '../types/somaj.ts';
import { ExpandablePostText } from './ExpandablePostText.tsx';

interface SharedPostEmbedProps {
  sharedPost: SharedPostSnapshot;
  locale: Locale;
  onOpenProfile?: (actorType: ActorType, actorId: number) => void;
  onOpenImage?: (url: string) => void;
}

export function SharedPostEmbed({
  sharedPost,
  locale,
  onOpenProfile,
  onOpenImage,
}: SharedPostEmbedProps) {
  if (sharedPost.unavailable) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] p-4 flex items-center gap-3 text-xs text-[#526077] dark:text-[#9FB3C8]">
        <Lock className="w-4 h-4 shrink-0" />
        <div>
          <div className="font-semibold text-[#102A43] dark:text-white">
            {locale === 'bn'
              ? 'এই কনটেন্টটি এখন পাওয়া যাচ্ছে না'
              : "This content isn't available right now"}
          </div>
          <p className="mt-0.5">
            {locale === 'bn'
              ? 'মূল পোস্টটি মুছে ফেলা হয়ে থাকতে পারে অথবা এর প্রাইভেসি সীমিত করা হয়েছে।'
              : 'The original post may have been deleted or its audience privacy changed.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC]/70 dark:bg-[#0B192C]/70 overflow-hidden">
      {/* Original Post Media Preview on top when present */}
      {sharedPost.mediaUrls && sharedPost.mediaUrls.length > 0 && (
        <div
          className={`grid gap-1 bg-slate-100 dark:bg-[#0B192C] ${
            sharedPost.mediaUrls.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
          }`}
        >
          {sharedPost.mediaUrls.slice(0, 4).map((url, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => onOpenImage?.(url)}
              className="block w-full overflow-hidden"
            >
              <img
                src={url}
                alt={`Shared attachment ${idx + 1}`}
                referrerPolicy="no-referrer"
                className={`w-full object-cover ${
                  sharedPost.mediaUrls.length === 1 ? 'max-h-72' : 'h-40'
                }`}
              />
            </button>
          ))}
        </div>
      )}

      <div className="p-3.5 space-y-2">
        {/* Original Author Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#102A43] to-[#2563EB] text-white text-xs font-bold flex items-center justify-center shrink-0">
              {(sharedPost.actorDisplayName || 'S').charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap text-xs">
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenProfile && sharedPost.actorId > 0) {
                      onOpenProfile(sharedPost.actorType, sharedPost.actorId);
                    }
                  }}
                  className="font-bold text-[#102A43] dark:text-white hover:underline truncate"
                >
                  {sharedPost.actorDisplayName}
                </button>
                {sharedPost.feeling && (
                  <span className="text-[#526077] dark:text-[#9FB3C8]">
                    is feeling {sharedPost.feeling}
                  </span>
                )}
                {sharedPost.checkinLocation && (
                  <span className="inline-flex items-center gap-0.5 text-[#526077] dark:text-[#9FB3C8]">
                    <MapPin className="w-3 h-3 text-[#12B8A6]" />
                    {sharedPost.checkinLocation}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8] flex items-center gap-1.5">
                <Repeat2 className="w-3 h-3 text-[#2563EB]" />
                <span>{formatRelativePostTime(sharedPost.createdAt, locale)}</span>
              </div>
            </div>
          </div>
        </div>

        {sharedPost.title && (
          <h4 className="text-sm font-bold text-[#102A43] dark:text-white leading-snug">
            {sharedPost.title}
          </h4>
        )}

        {sharedPost.body && (
          <ExpandablePostText
            text={sharedPost.body}
            locale={locale}
            maxChars={200}
            maxLines={3}
            className="text-xs sm:text-sm text-[#172B4D] dark:text-slate-200 leading-relaxed whitespace-pre-line"
          />
        )}

        {sharedPost.sharedLinkUrl && (
          <a
            href={sharedPost.sharedLinkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-xs hover:border-[#2563EB]"
          >
            <span className="font-medium text-[#102A43] dark:text-white truncate">
              {sharedPost.sharedLinkTitle || sharedPost.sharedLinkUrl}
            </span>
            <ExternalLink className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
          </a>
        )}

        {sharedPost.videoUrl && (
          <a
            href={sharedPost.videoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-xs text-[#2563EB] hover:underline"
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <Video className="w-3.5 h-3.5 shrink-0" />
              {sharedPost.videoUrl}
            </span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          </a>
        )}
      </div>
    </div>
  );
}
