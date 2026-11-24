import { Request, Response, NextFunction } from 'express';
import { DecodedIdToken } from 'firebase-admin/auth';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from '../lib/session-auth.ts';
import { db } from '../db/index.ts';
import {
  personalProfiles,
  userSessions,
  users,
} from '../db/schema.ts';
import { ActorType } from '../lib/rbac.ts';

export interface ActiveActorContext {
  actorType: ActorType;
  actorId: number;
  displayName: string;
  handleOrSlug: string;
  isBusinessOwner: boolean;
  businessRoleSlug: string | null;
  businessPermissions: string[];
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  dbUser?: typeof users.$inferSelect;
  actorContext?: ActiveActorContext;
  currentSessionJti?: string;
}

function makeHandle(email: string, name: string, suffix: string): string {
  const base = (name || email.split('@')[0] || 'member')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return `${base || 'member'}-${suffix}`;
}

export async function ensureProfilesForUser(dbUser: typeof users.$inferSelect) {
  const shortSuffix = String(dbUser.id).padStart(3, '0');

  let personal = await db
    .select()
    .from(personalProfiles)
    .where(eq(personalProfiles.userId, dbUser.id))
    .limit(1);

  if (personal.length === 0) {
    personal = await db
      .insert(personalProfiles)
      .values({
        userId: dbUser.id,
        handle: makeHandle(dbUser.email, dbUser.displayName, `p${shortSuffix}`),
        displayName: dbUser.displayName,
        bio: 'Turning community ideas into measurable impact on SOMAJ.',
        location: 'Global · Dhaka / Remote',
        interests: ['Civic Innovation', 'Climate Resilience', 'Open Learning'],
      })
      .onConflictDoNothing()
      .returning();

    if (personal.length === 0) {
      personal = await db
        .select()
        .from(personalProfiles)
        .where(eq(personalProfiles.userId, dbUser.id))
        .limit(1);
    }
  }

  return {
    dbUser,
    personalProfile: personal[0],
  };
}

export async function getOrCreateAccountBundle(decoded: DecodedIdToken) {
  const uid = decoded.uid;
  const email = decoded.email || `${uid}@somaj.local`;
  const displayName = decoded.name || email.split('@')[0] || 'SOMAJ Member';

  const inserted = await db
    .insert(users)
    .values({
      uid,
      email,
      displayName,
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { email },
    })
    .returning();

  return ensureProfilesForUser(inserted[0]);
}

export async function authenticateBearerToken(token: string): Promise<{
  dbUser: typeof users.$inferSelect;
  firebaseUser?: DecodedIdToken;
  sessionJti?: string;
} | null> {
  if (!token) return null;

  if (token.startsWith('somaj.')) {
    const session = verifySessionToken(token);
    if (!session) return null;
    const [dbUser] = await db
      .select()
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);
    if (!dbUser || dbUser.status !== 'ACTIVE') return null;

    if (session.jti) {
      const [sessionRow] = await db
        .select()
        .from(userSessions)
        .where(eq(userSessions.tokenJti, session.jti))
        .limit(1);
      if (sessionRow) {
        if (sessionRow.isRevoked || sessionRow.expiresAt.getTime() < Date.now()) {
          return null;
        }
        if (Date.now() - sessionRow.lastActiveAt.getTime() > 60_000) {
          void db
            .update(userSessions)
            .set({ lastActiveAt: new Date() })
            .where(eq(userSessions.id, sessionRow.id));
        }
      }
    }

    await ensureProfilesForUser(dbUser);
    return { dbUser, sessionJti: session.jti };
  }

  const decoded = await adminAuth.verifyIdToken(token);
  const bundle = await getOrCreateAccountBundle(decoded);
  return { dbUser: bundle.dbUser, firebaseUser: decoded, sessionJti: `firebase:${decoded.uid}` };
}

export async function resolveActorContext(
  userId: number,
  _requestedTypeRaw?: string,
  _requestedIdRaw?: string,
): Promise<ActiveActorContext> {
  const per = await db
    .select()
    .from(personalProfiles)
    .where(eq(personalProfiles.userId, userId))
    .limit(1);

  return {
    actorType: 'PERSONAL',
    actorId: per[0]?.id ?? userId,
    displayName: per[0]?.displayName ?? 'SOMAJ Member',
    handleOrSlug: per[0]?.handle ?? `member-${userId}`,
    isBusinessOwner: false,
    businessRoleSlug: null,
    businessPermissions: [],
  };
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, error: 'Authentication required.' });
  }

  const token = authHeader.split('Bearer ')[1];
  try {
    const authResult = await authenticateBearerToken(token);
    if (!authResult) {
      return res.status(401).json({ success: false, error: 'Invalid or expired authentication token.' });
    }
    req.firebaseUser = authResult.firebaseUser;
    req.dbUser = authResult.dbUser;
    req.currentSessionJti = authResult.sessionJti;

    const actorTypeHeader = req.headers['x-actor-type'] as string | undefined;
    const actorIdHeader = req.headers['x-actor-id'] as string | undefined;

    req.actorContext = await resolveActorContext(
      authResult.dbUser.id,
      actorTypeHeader,
      actorIdHeader,
    );
    return next();
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'FORBIDDEN_ACTOR_CONTEXT') {
      return res.status(403).json({
        success: false,
        error: 'You do not have active access to the requested Business or Profile context.',
      });
    }
    console.error('Auth verification failed:', err);
    return res.status(401).json({ success: false, error: 'Invalid or expired authentication token.' });
  }
};

export const optionalAuth = async (req: AuthRequest, _res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next();
  }

  const token = authHeader.split('Bearer ')[1];
  try {
    const authResult = await authenticateBearerToken(token);
    if (authResult) {
      req.firebaseUser = authResult.firebaseUser;
      req.dbUser = authResult.dbUser;
      req.currentSessionJti = authResult.sessionJti;

      const actorTypeHeader = req.headers['x-actor-type'] as string | undefined;
      const actorIdHeader = req.headers['x-actor-id'] as string | undefined;

      req.actorContext = await resolveActorContext(
        authResult.dbUser.id,
        actorTypeHeader,
        actorIdHeader,
      );
    }
  } catch (err) {
    console.warn('Optional auth token ignored:', err);
  }
  return next();
};
