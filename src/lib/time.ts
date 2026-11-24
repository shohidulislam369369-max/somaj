import { Locale } from '../types/somaj.ts';

/**
 * Format post timestamps as human-readable relative time:
 * - Under 1 minute: "Just now" / "এইমাত্র"
 * - Under 1 hour: minutes ago
 * - Under 24 hours: hours ago (1–23)
 * - 1–29 days: days ago
 * - 30–364 days: months ago
 * - 365+ days: years ago
 */
export function formatRelativePostTime(
  createdAt: string | Date,
  locale: Locale,
  nowMs: number = Date.now(),
): string {
  const createdMs = createdAt instanceof Date ? createdAt.getTime() : Date.parse(createdAt);
  if (!Number.isFinite(createdMs)) return '';

  const diffMs = Math.max(0, nowMs - createdMs);
  const minutes = Math.floor(diffMs / 60_000);
  const hours = Math.floor(diffMs / 3_600_000);
  const days = Math.floor(diffMs / 86_400_000);

  if (minutes < 1) {
    return locale === 'bn' ? 'এইমাত্র' : 'Just now';
  }
  if (hours < 1) {
    return locale === 'bn'
      ? `${minutes} মিনিট আগে`
      : `${minutes} ${minutes === 1 ? 'min' : 'mins'} ago`;
  }
  if (hours < 24) {
    return locale === 'bn'
      ? `${hours} ঘণ্টা আগে`
      : `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  }
  if (days < 30) {
    return locale === 'bn'
      ? `${days} দিন আগে`
      : `${days} ${days === 1 ? 'day' : 'days'} ago`;
  }
  if (days < 365) {
    const months = Math.max(1, Math.floor(days / 30));
    return locale === 'bn'
      ? `${months} মাস আগে`
      : `${months} ${months === 1 ? 'month' : 'months'} ago`;
  }

  const years = Math.max(1, Math.floor(days / 365));
  return locale === 'bn'
    ? `${years} বছর আগে`
    : `${years} ${years === 1 ? 'year' : 'years'} ago`;
}
