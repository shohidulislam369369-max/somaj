import React, { useMemo, useState } from 'react';
import { truncatePostText } from '../lib/text.ts';
import { Locale } from '../types/somaj.ts';

interface ExpandablePostTextProps {
  text: string;
  locale: Locale;
  maxChars?: number;
  maxLines?: number;
  className?: string;
}

export function ExpandablePostText({
  text,
  locale,
  maxChars = 220,
  maxLines = 4,
  className = 'text-[15px] text-[#172B4D] dark:text-slate-100 leading-relaxed whitespace-pre-line',
}: ExpandablePostTextProps) {
  const [expanded, setExpanded] = useState(false);

  const { isTruncated, previewText } = useMemo(
    () => truncatePostText(text, maxChars, maxLines),
    [text, maxChars, maxLines],
  );

  if (!text) return null;

  const handleParagraphClick = () => {
    if (!isTruncated) return;
    const selection = typeof window !== 'undefined' ? window.getSelection()?.toString() : '';
    if (selection && selection.length > 0) return;
    setExpanded((prev) => !prev);
  };

  return (
    <p
      onClick={handleParagraphClick}
      className={`${className} ${isTruncated ? 'cursor-pointer' : ''}`}
    >
      {isTruncated && !expanded ? (
        <>
          {previewText}
          {'... '}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded(true);
            }}
            className="font-semibold text-[#526077] dark:text-[#9FB3C8] hover:text-[#102A43] dark:hover:text-white hover:underline inline"
          >
            {locale === 'bn' ? 'আরও দেখুন' : 'See more'}
          </button>
        </>
      ) : (
        <>
          {text}
          {isTruncated && expanded && (
            <>
              {' '}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded(false);
                }}
                className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8] hover:text-[#102A43] dark:hover:text-white hover:underline inline"
              >
                {locale === 'bn' ? 'সংক্ষিপ্ত করুন' : 'See less'}
              </button>
            </>
          )}
        </>
      )}
    </p>
  );
}
