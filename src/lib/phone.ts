const BENGALI_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function toAsciiDigits(raw: string): string {
  return raw.replace(/[০-৯]/g, (ch) => BENGALI_DIGITS[ch] ?? ch);
}

export function normalizePhoneNumber(raw: string): string {
  const ascii = toAsciiDigits(raw).trim();
  if (!ascii) return '';
  const hasLeadingPlus = ascii.startsWith('+');
  const digits = ascii.replace(/\D/g, '');
  if (!digits) return '';

  // Bangladesh mobile numbers: 01[3-9]XXXXXXXX or 8801[3-9]XXXXXXXX or 88001[3-9]XXXXXXXX
  if (/^01[3-9]\d{8}$/.test(digits)) {
    return `+880${digits.slice(1)}`;
  }
  if (/^8801[3-9]\d{8}$/.test(digits)) {
    return `+${digits}`;
  }
  if (/^88001[3-9]\d{8}$/.test(digits)) {
    return `+880${digits.slice(4)}`;
  }

  return hasLeadingPlus ? `+${digits}` : digits;
}

export function isValidPhoneNumber(raw: string): boolean {
  const normalized = normalizePhoneNumber(raw);
  if (!normalized) return false;
  const digits = normalized.replace(/\D/g, '');
  if (normalized.startsWith('+880')) {
    return /^\+8801[3-9]\d{8}$/.test(normalized);
  }
  return digits.length >= 7 && digits.length <= 15;
}

export function looksLikePhoneInput(raw: string): boolean {
  const trimmed = toAsciiDigits(raw).trim();
  if (!trimmed || trimmed.includes('@')) return false;
  if (/[a-zA-Z\u0980-\u09FF]/.test(trimmed)) return false;
  if (/[^\d+\-().\s]/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}
