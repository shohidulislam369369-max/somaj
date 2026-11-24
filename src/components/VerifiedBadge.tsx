import React from 'react';
import { Locale } from '../types/somaj.ts';

interface VerifiedBadgeProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  locale?: Locale;
  title?: string;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<VerifiedBadgeProps['size']>, string> = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-5 h-5',
  lg: 'w-6 h-6',
};

/**
 * Iconic Green Verified Badge rendered across profiles, feeds, comments,
 * search results, pages, and account cards.
 */
export function VerifiedBadge({
  size = 'sm',
  locale = 'en',
  title,
  className = '',
}: VerifiedBadgeProps) {
  const label =
    title ?? (locale === 'bn' ? 'ভেরিফায়েড অ্যাকাউন্ট (সবুজ ব্যাজ)' : 'Verified Account');

  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`inline-flex items-center justify-center shrink-0 ${SIZE_CLASSES[size]} ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full drop-shadow-[0_1px_1px_rgba(5,150,105,0.25)]"
        aria-hidden="true"
      >
        <path
          d="M12 2L14.47 3.82L17.52 3.55L18.78 6.35L21.45 7.89L20.9 10.91L22.5 13.5L20.47 15.83L20.44 18.9L17.52 19.9L15.72 22.4L12.78 21.55L10 23L7.9 20.72L4.83 20.9L4.23 17.89L1.75 16.07L2.63 13.13L1.5 10.3L3.93 8.43L4.45 5.4L7.48 4.86L9.45 2.5L12 2Z"
          fill="#16A34A"
        />
        <path
          d="M8.75 12.25L10.95 14.45L15.45 9.85"
          stroke="#FFFFFF"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
