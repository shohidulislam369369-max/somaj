export const PERMALINK_COOLDOWN_DAYS = 60;
export const PERMALINK_COOLDOWN_MS = PERMALINK_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;

const RESERVED_PERMALINKS = new Set([
  'admin',
  'api',
  'auth',
  'communities',
  'community',
  'feed',
  'ideas',
  'login',
  'marketplace',
  'messenger',
  'notifications',
  'page',
  'pages',
  'problems',
  'profile',
  'profiles',
  'projects',
  'settings',
  'u',
  'uploads',
  'worlds',
  'ws',
]);

export interface PermalinkCooldownStatus {
  canEdit: boolean;
  daysRemaining: number;
  lastChangedAt: string | null;
  nextEditableAt: string | null;
}

export function normalizePermalinkInput(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^[@/]+/, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function validatePermalink(
  raw: string,
): { ok: true; slug: string } | { ok: false; error: string } {
  const slug = normalizePermalinkInput(raw);
  if (slug.length < 3) {
    return {
      ok: false,
      error: 'Permalink must be at least 3 characters (letters, numbers, and hyphens only).',
    };
  }
  if (slug.length > 45) {
    return { ok: false, error: 'Permalink cannot exceed 45 characters.' };
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return {
      ok: false,
      error: 'Permalink can only contain lowercase letters, numbers, and single hyphens.',
    };
  }
  if (RESERVED_PERMALINKS.has(slug)) {
    return { ok: false, error: `"${slug}" is a reserved system path. Choose another permalink.` };
  }
  return { ok: true, slug };
}

export function getPermalinkCooldownStatus(
  permalinkChangedAt: Date | string | null | undefined,
  now: Date = new Date(),
): PermalinkCooldownStatus {
  if (!permalinkChangedAt) {
    return {
      canEdit: true,
      daysRemaining: 0,
      lastChangedAt: null,
      nextEditableAt: null,
    };
  }
  const changedDate =
    permalinkChangedAt instanceof Date ? permalinkChangedAt : new Date(permalinkChangedAt);
  if (Number.isNaN(changedDate.getTime())) {
    return {
      canEdit: true,
      daysRemaining: 0,
      lastChangedAt: null,
      nextEditableAt: null,
    };
  }

  const unlockTime = changedDate.getTime() + PERMALINK_COOLDOWN_MS;
  const remainingMs = unlockTime - now.getTime();
  if (remainingMs <= 0) {
    return {
      canEdit: true,
      daysRemaining: 0,
      lastChangedAt: changedDate.toISOString(),
      nextEditableAt: null,
    };
  }

  const daysRemaining = Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
  return {
    canEdit: false,
    daysRemaining,
    lastChangedAt: changedDate.toISOString(),
    nextEditableAt: new Date(unlockTime).toISOString(),
  };
}
