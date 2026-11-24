const RESERVED_USERNAMES = new Set([
  'admin',
  'api',
  'auth',
  'businesses',
  'communities',
  'community',
  'feed',
  'ideas',
  'impact',
  'ledger',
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
  'reel',
  'reels',
  'register',
  'search',
  'settings',
  'signup',
  'skills',
  'u',
  'uploads',
  'worlds',
  'ws',
]);

export function normalizeUsernameInput(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^[@/]+/, '')
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/\.{2,}/g, '.');
}

export function validateUsername(
  raw: string,
): { ok: true; username: string } | { ok: false; error: string } {
  const username = normalizeUsernameInput(raw).replace(/^[._-]+|[._-]+$/g, '');
  if (username.length < 3) {
    return {
      ok: false,
      error: 'Username must be at least 3 characters (letters, numbers, _, -, or .).',
    };
  }
  if (username.length > 30) {
    return {
      ok: false,
      error: 'Username cannot exceed 30 characters.',
    };
  }
  if (!/^[a-z0-9][a-z0-9._-]*[a-z0-9]$/.test(username)) {
    return {
      ok: false,
      error: 'Username must start and end with a letter or number.',
    };
  }
  if (/\.\./.test(username)) {
    return {
      ok: false,
      error: 'Username cannot contain consecutive dots.',
    };
  }
  if (RESERVED_USERNAMES.has(username)) {
    return {
      ok: false,
      error: `"@${username}" is reserved. Please choose another username.`,
    };
  }
  return { ok: true, username };
}

export function isReservedSystemPath(segment: string): boolean {
  return RESERVED_USERNAMES.has(segment.trim().toLowerCase());
}
