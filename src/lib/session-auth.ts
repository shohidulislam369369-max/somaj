import crypto from 'node:crypto';

const TOKEN_PREFIX = 'somaj.';
const CHALLENGE_PREFIX = 'somaj2fa.';
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes

const EPHEMERAL_FALLBACK = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  const serverMaterial = [
    process.env.SQL_HOST,
    process.env.SQL_DB_NAME,
    process.env.SQL_PASSWORD,
    process.env.GEMINI_API_KEY,
  ]
    .filter(Boolean)
    .join(':');

  if (serverMaterial) {
    return crypto.createHash('sha256').update(`somaj-session-v2:${serverMaterial}`).digest('hex');
  }
  return EPHEMERAL_FALLBACK;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !password) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const expected = Buffer.from(hexHash, 'hex');
    const actual = crypto.scryptSync(password, salt, 64);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export interface SessionTokenPayload {
  userId: number;
  uid: string;
  email: string;
  displayName: string;
  jti: string;
  iat: number;
  exp: number;
}

export interface TwoFactorChallengePayload {
  userId: number;
  purpose: '2fa_login';
  nonce: string;
  iat: number;
  exp: number;
}

function signEncoded(encodedPayload: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');
}

function verifySignedBody<T>(prefix: string, token: string): T | null {
  if (!token || !token.startsWith(prefix)) return null;
  const body = token.slice(prefix.length);
  const dotIdx = body.indexOf('.');
  if (dotIdx <= 0) return null;

  const encodedPayload = body.slice(0, dotIdx);
  const providedSig = body.slice(dotIdx + 1);
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = signEncoded(encodedPayload);
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    return JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function createSessionToken(
  user: {
    id: number;
    uid: string;
    email: string;
    displayName: string;
  },
  jti = crypto.randomUUID(),
): { token: string; jti: string; expiresAt: Date } {
  const now = Date.now();
  const exp = now + TOKEN_TTL_MS;
  const payload: SessionTokenPayload = {
    userId: user.id,
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    jti,
    iat: now,
    exp,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return {
    token: `${TOKEN_PREFIX}${encodedPayload}.${signEncoded(encodedPayload)}`,
    jti,
    expiresAt: new Date(exp),
  };
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  const parsed = verifySignedBody<SessionTokenPayload>(TOKEN_PREFIX, token);
  if (!parsed || typeof parsed.userId !== 'number' || typeof parsed.exp !== 'number') {
    return null;
  }
  if (Date.now() > parsed.exp) return null;
  return parsed;
}

export function createTwoFactorChallengeToken(userId: number): string {
  const now = Date.now();
  const payload: TwoFactorChallengePayload = {
    userId,
    purpose: '2fa_login',
    nonce: crypto.randomBytes(12).toString('hex'),
    iat: now,
    exp: now + CHALLENGE_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${CHALLENGE_PREFIX}${encodedPayload}.${signEncoded(encodedPayload)}`;
}

export function verifyTwoFactorChallengeToken(token: string): TwoFactorChallengePayload | null {
  const parsed = verifySignedBody<TwoFactorChallengePayload>(CHALLENGE_PREFIX, token);
  if (
    !parsed ||
    parsed.purpose !== '2fa_login' ||
    typeof parsed.userId !== 'number' ||
    typeof parsed.exp !== 'number'
  ) {
    return null;
  }
  if (Date.now() > parsed.exp) return null;
  return parsed;
}
