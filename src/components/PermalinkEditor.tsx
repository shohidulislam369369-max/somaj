import React, { useEffect, useState } from 'react';
import { Check, Clock, Copy, Link2, Lock } from 'lucide-react';
import {
  getPermalinkCooldownStatus,
  normalizePermalinkInput,
  validatePermalink,
} from '../lib/permalink.ts';
import { Locale } from '../types/somaj.ts';

interface PermalinkEditorProps {
  entityLabel: 'Profile' | 'Community' | 'Page';
  prefix: '/u/' | '/community/' | '/page/';
  currentSlug: string;
  permalinkChangedAt?: string | null;
  locale: Locale;
  onSavePermalink: (nextSlug: string) => Promise<void>;
  onCopyLink?: () => void;
}

export function PermalinkEditor({
  entityLabel,
  prefix,
  currentSlug,
  permalinkChangedAt,
  locale,
  onSavePermalink,
  onCopyLink,
}: PermalinkEditorProps) {
  const [draftSlug, setDraftSlug] = useState(currentSlug);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setDraftSlug(currentSlug);
    setLocalError(null);
  }, [currentSlug]);

  const cooldown = getPermalinkCooldownStatus(permalinkChangedAt);
  const normalized = normalizePermalinkInput(draftSlug);
  const fullUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${prefix}${currentSlug}`
      : `${prefix}${currentSlug}`;

  const handleCopy = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(fullUrl);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
    onCopyLink?.();
  };

  const handleApply = async () => {
    setLocalError(null);
    const valid = validatePermalink(draftSlug);
    if (!valid.ok) {
      setLocalError(valid.error);
      return;
    }
    if (valid.slug === currentSlug) {
      return;
    }
    setSaving(true);
    try {
      await onSavePermalink(valid.slug);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to update permalink');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#102A43] dark:text-white">
          <Link2 className="w-4 h-4 text-[#2563EB]" />
          <span>
            {locale === 'bn' ? `${entityLabel} পারমালিঙ্ক` : `${entityLabel} Permalink`}
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] hover:border-[#2563EB] whitespace-nowrap"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-[#12B8A6]" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Copied' : 'Copy Link'}
        </button>
      </div>

      <div className="text-xs text-[#526077] dark:text-[#9FB3C8] font-mono-tabular break-all">
        {fullUrl}
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        <div className="flex-1 flex items-center rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] overflow-hidden">
          <span className="px-3 py-2 text-xs font-mono-tabular text-[#526077] dark:text-[#9FB3C8] bg-slate-50 dark:bg-[#0B192C] border-r border-slate-200 dark:border-[#243B53] shrink-0">
            {prefix}
          </span>
          <input
            type="text"
            value={draftSlug}
            disabled={!cooldown.canEdit || saving}
            onChange={(e) => {
              setDraftSlug(e.target.value);
              setLocalError(null);
            }}
            placeholder="your-custom-permalink"
            className="flex-1 min-w-0 px-3 py-2 text-sm bg-transparent focus:outline-none disabled:opacity-60"
          />
        </div>
        <button
          type="button"
          disabled={!cooldown.canEdit || saving || !normalized || normalized === currentSlug}
          onClick={() => void handleApply()}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {saving
            ? 'Saving...'
            : locale === 'bn'
            ? 'পারমালিঙ্ক সেভ'
            : 'Change Permalink'}
        </button>
      </div>

      {normalized && normalized !== currentSlug && cooldown.canEdit && (
        <div className="text-xs text-[#12B8A6] font-mono-tabular">
          New URL preview: {prefix}
          {normalized}
        </div>
      )}

      {localError && (
        <div className="text-xs font-medium text-red-600 dark:text-red-400">{localError}</div>
      )}

      <div className="flex items-start gap-2 text-xs text-[#526077] dark:text-[#9FB3C8]">
        {cooldown.canEdit ? (
          <>
            <Clock className="w-3.5 h-3.5 text-[#12B8A6] shrink-0 mt-0.5" />
            <span>
              {locale === 'bn'
                ? 'পারমালিঙ্ক পরিবর্তন করলে পরবর্তী ৬০ দিন পর আবার এডিট করা যাবে।'
                : 'You can change this permalink once every 60 days.'}
            </span>
          </>
        ) : (
          <>
            <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
            <span>
              {locale === 'bn'
                ? `৬০ দিনের কুলডাউন চলছে — আরও ${cooldown.daysRemaining} দিন পর (${cooldown.nextEditableAt?.slice(0, 10)}) এডিট করা যাবে।`
                : `Locked for ${cooldown.daysRemaining} more day(s). Next permalink edit available on ${cooldown.nextEditableAt?.slice(0, 10)}.`}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
