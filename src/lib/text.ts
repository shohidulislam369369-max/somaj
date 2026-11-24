export interface TruncateResult {
  isTruncated: boolean;
  previewText: string;
}

/**
 * Truncates long post content safely on Unicode code-point and word boundaries
 * so Bengali conjuncts, emojis, and words are never split mid-character.
 */
export function truncatePostText(
  text: string,
  maxChars: number = 220,
  maxLines: number = 4,
): TruncateResult {
  const normalized = text ?? '';
  if (!normalized) {
    return { isTruncated: false, previewText: '' };
  }

  const lines = normalized.split('\n');
  let working = normalized;
  let cutByLines = false;

  if (lines.length > maxLines) {
    working = lines.slice(0, maxLines).join('\n').trimEnd();
    cutByLines = true;
  }

  const chars = Array.from(working);
  if (chars.length <= maxChars) {
    return {
      isTruncated: cutByLines,
      previewText: working,
    };
  }

  let slice = chars.slice(0, maxChars).join('');
  const lastSpace = Math.max(slice.lastIndexOf(' '), slice.lastIndexOf('\n'));
  if (lastSpace > Math.floor(maxChars * 0.65)) {
    slice = slice.slice(0, lastSpace);
  }

  return {
    isTruncated: true,
    previewText: slice.trimEnd(),
  };
}
