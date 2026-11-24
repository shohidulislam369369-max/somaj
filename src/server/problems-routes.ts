import express, { Router, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  auditLogs,
  posts,
  problemUpdates,
  problemVerifications,
  problemVerificationVotes,
  worldMembers,
} from '../db/schema.ts';
import { ensureSeeded } from '../db/seed.ts';
import {
  canViewerAccessPost,
  filterPostsForDestination,
  sanitizePostForViewer,
  ViewerContext,
} from '../lib/post-filters.ts';
import { isPostHiddenBySafety } from '../lib/profile-privacy.ts';
import {
  normalizeProblemStatus,
  PROBLEM_CATEGORIES,
  ProblemStatus,
} from '../lib/taxonomy.ts';
import { AuthRequest, optionalAuth, requireAuth } from '../middleware/auth.ts';
import {
  enrichPostsWithAuthorMeta,
  getViewerBlockedAndMutedIds,
  getViewerHiddenPostIds,
} from './post-helpers.ts';
import { broadcastEcosystemEvent } from './realtime.ts';

export const problemsRouter = Router();

const PROBLEM_UPLOAD_DIR = path.resolve(process.cwd(), 'uploads', 'problems');
const MAX_PROBLEM_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const PROBLEM_CATEGORY_IDS = new Set(PROBLEM_CATEGORIES.map((c) => c.id));

const ALLOWED_PROBLEM_IMAGE_MIMES = new Map<string, string>([
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

const ALLOWED_PROBLEM_VIDEO_MIMES = new Map<string, string>([
  ['video/mp4', 'mp4'],
  ['video/webm', 'webm'],
  ['video/quicktime', 'mov'],
]);

const ALLOWED_PROBLEM_DOC_MIMES = new Map<string, string>([
  ['application/pdf', 'pdf'],
  ['text/plain', 'txt'],
]);

async function buildProblemViewerContext(req: AuthRequest): Promise<ViewerContext> {
  if (!req.dbUser) {
    return {
      userId: null,
      joinedWorldIds: new Set<number>(),
      isPlatformModerator: false,
      hasActiveSession: false,
    };
  }
  const memberships = await db
    .select({ worldId: worldMembers.worldId })
    .from(worldMembers)
    .where(eq(worldMembers.userId, req.dbUser.id));

  return {
    userId: req.dbUser.id,
    joinedWorldIds: new Set(memberships.map((m) => m.worldId)),
    isPlatformModerator:
      req.dbUser.platformRole === 'MODERATOR' || req.dbUser.platformRole === 'ADMIN',
    hasActiveSession: true,
  };
}

function composeProblemLocation(input: {
  problemLocation?: string;
  problemArea?: string;
  problemDistrict?: string;
  problemDivision?: string;
  problemCountry?: string;
}): string {
  const explicit = (input.problemLocation ?? '').trim();
  if (explicit) return explicit;
  const parts = [
    (input.problemArea ?? '').trim(),
    (input.problemDistrict ?? '').trim(),
    (input.problemDivision ?? '').trim(),
  ].filter(Boolean);
  if (parts.length > 0) return parts.join(', ');
  return (input.problemCountry ?? '').trim();
}

// ---------------------------------------------------------------------------
// 1. FILE UPLOAD (Photos, Videos, Documents)
// ---------------------------------------------------------------------------
problemsRouter.post(
  '/problems/upload',
  express.raw({ type: 'application/octet-stream', limit: '26mb' }),
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const rawBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (rawBuffer.length === 0) {
        return res.status(400).json({ success: false, error: 'Uploaded file cannot be empty.' });
      }
      if (rawBuffer.length > MAX_PROBLEM_ATTACHMENT_BYTES) {
        return res.status(400).json({
          success: false,
          error: 'Attachment exceeds the 25 MB size limit.',
        });
      }

      const mimeType = String(req.headers['x-mime-type'] || '')
        .split(';')[0]
        .trim()
        .toLowerCase();

      const rawHeaderName = String(req.headers['x-file-name'] || 'attachment');
      let originalName = 'attachment';
      try {
        originalName = path.basename(decodeURIComponent(rawHeaderName)).slice(0, 120) || 'attachment';
      } catch {
        originalName = 'attachment';
      }

      let type: 'image' | 'video' | 'document' | null = null;
      let ext = '';
      if (ALLOWED_PROBLEM_IMAGE_MIMES.has(mimeType)) {
        type = 'image';
        ext = ALLOWED_PROBLEM_IMAGE_MIMES.get(mimeType)!;
      } else if (ALLOWED_PROBLEM_VIDEO_MIMES.has(mimeType)) {
        type = 'video';
        ext = ALLOWED_PROBLEM_VIDEO_MIMES.get(mimeType)!;
      } else if (ALLOWED_PROBLEM_DOC_MIMES.has(mimeType)) {
        type = 'document';
        ext = ALLOWED_PROBLEM_DOC_MIMES.get(mimeType)!;
      }

      if (!type || !ext) {
        return res.status(400).json({
          success: false,
          error: 'Unsupported attachment type. Allowed: JPG, PNG, WEBP, MP4, WebM, MOV, PDF, TXT.',
        });
      }

      await fs.mkdir(PROBLEM_UPLOAD_DIR, { recursive: true });
      const storageKey = `${Date.now()}-${crypto.randomUUID()}.${ext}`;
      await fs.writeFile(path.join(PROBLEM_UPLOAD_DIR, storageKey), rawBuffer);

      return res.status(201).json({
        success: true,
        data: {
          url: `/uploads/problems/${storageKey}`,
          type,
          name: originalName,
          mimeType,
          sizeBytes: rawBuffer.length,
        },
      });
    } catch (err) {
      console.error('Problem attachment upload error:', err);
      return res.status(500).json({ success: false, error: 'Failed to upload problem attachment.' });
    }
  },
);

// ---------------------------------------------------------------------------
// 2. LIST PUBLISHED PROBLEMS (Search, Category, Subcategory, Status, Safety)
// ---------------------------------------------------------------------------
problemsRouter.get('/problems', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const viewer = await buildProblemViewerContext(req);
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const subcategory =
      typeof req.query.subcategory === 'string' ? req.query.subcategory.trim() : '';
    const location =
      typeof req.query.location === 'string' ? req.query.location.trim().toLowerCase() : '';
    const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const verificationStatus =
      typeof req.query.verificationStatus === 'string'
        ? req.query.verificationStatus.trim()
        : '';
    const resolutionStatus =
      typeof req.query.resolutionStatus === 'string' ? req.query.resolutionStatus.trim() : '';

    const [rows, blockedOrMutedIds, hiddenPostIds] = await Promise.all([
      db
        .select()
        .from(posts)
        .where(
          and(
            eq(posts.postType, 'problem'),
            eq(posts.moderationStatus, 'PUBLISHED'),
            eq(posts.problemIsDraft, false),
          ),
        )
        .orderBy(desc(posts.createdAt))
        .limit(120),
      getViewerBlockedAndMutedIds(req.dbUser?.id ?? null),
      getViewerHiddenPostIds(req.dbUser?.id ?? null),
    ]);

    const safePool = rows.filter(
      (r) =>
        !hiddenPostIds.has(r.id) &&
        !isPostHiddenBySafety(r.authorUserId, blockedOrMutedIds, new Set()),
    );

    const enrichedPool = await enrichPostsWithAuthorMeta(safePool);
    let filtered = filterPostsForDestination(enrichedPool, 'problems', viewer);

    if (category && category !== 'ALL') {
      filtered = filtered.filter((p) => p.problemCategory === category);
    }
    if (subcategory && subcategory !== 'ALL') {
      filtered = filtered.filter((p) => p.problemSubcategory === subcategory);
    }
    if (location) {
      filtered = filtered.filter((p) => {
        const hay = [
          p.problemLocation,
          p.problemArea,
          p.problemDistrict,
          p.problemDivision,
          p.problemCountry,
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(location);
      });
    }
    if (statusParam && statusParam !== 'ALL') {
      const normalizedTarget =
        statusParam === 'REPORTED'
          ? 'PENDING_REVIEW'
          : statusParam === 'UNDER_REVIEW'
          ? 'UNDER_VERIFICATION'
          : statusParam;
      filtered = filtered.filter(
        (p) =>
          normalizeProblemStatus(p.problemStatus, p.resolutionStatus, p.verificationStatus) ===
          normalizedTarget,
      );
    }
    if (verificationStatus && verificationStatus !== 'ALL') {
      filtered = filtered.filter((p) => p.verificationStatus === verificationStatus);
    }
    if (resolutionStatus && resolutionStatus !== 'ALL') {
      filtered = filtered.filter((p) => p.resolutionStatus === resolutionStatus);
    }
    if (q) {
      filtered = filtered.filter((p) => {
        const hay = [
          p.title,
          p.body,
          p.problemLocation,
          p.problemArea,
          p.problemDistrict,
          p.problemDivision,
          p.problemCategory,
          p.problemSubcategory,
          ...(Array.isArray(p.problemTags) ? p.problemTags : []),
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
    }

    res.json({ success: true, data: filtered });
  } catch (err) {
    console.error('Problems query error:', err);
    res.status(500).json({ success: false, error: 'Failed to load problems.' });
  }
});

// ---------------------------------------------------------------------------
// 3. USER PROBLEM DRAFTS (List, Update/Publish, Delete)
// ---------------------------------------------------------------------------
problemsRouter.get('/problems/drafts', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = req.dbUser!.id;
    const rows = await db
      .select()
      .from(posts)
      .where(
        and(
          eq(posts.postType, 'problem'),
          eq(posts.authorUserId, uid),
          eq(posts.problemIsDraft, true),
        ),
      )
      .orderBy(desc(posts.createdAt))
      .limit(20);

    const viewer = await buildProblemViewerContext(req);
    const enriched = await enrichPostsWithAuthorMeta(rows);
    res.json({
      success: true,
      data: enriched.map((row) => sanitizePostForViewer(row, viewer)),
    });
  } catch (err) {
    console.error('Load problem drafts error:', err);
    res.status(500).json({ success: false, error: 'Failed to load saved problem drafts.' });
  }
});

const draftPatchSchema = z.object({
  title: z.string().max(180).optional(),
  body: z.string().max(5000).optional(),
  problemCategory: z.string().max(80).optional(),
  problemSubcategory: z.string().max(80).optional(),
  problemLocation: z.string().max(160).optional(),
  problemCountry: z.string().max(80).optional(),
  problemDivision: z.string().max(80).optional(),
  problemDistrict: z.string().max(80).optional(),
  problemArea: z.string().max(120).optional(),
  problemPreciseLocation: z.string().max(240).optional(),
  problemSharePreciseLocation: z.boolean().optional(),
  problemUrgency: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
  problemSuggestedSolution: z.string().max(2000).optional(),
  problemTags: z.array(z.string().max(40)).max(8).optional(),
  problemAttachments: z
    .array(
      z.object({
        url: z.string().max(2_500_000),
        type: z.enum(['image', 'video', 'document']),
        name: z.string().max(200).optional().default('attachment'),
        mimeType: z.string().max(120).optional().default('application/octet-stream'),
        sizeBytes: z.number().int().nonnegative().optional().default(0),
      }),
    )
    .max(6)
    .optional(),
  isSensitive: z.boolean().optional(),
  isAnonymous: z.boolean().optional(),
  visibility: z.enum(['PUBLIC', 'CONNECTIONS', 'WORLD_ONLY', 'ONLY_ME']).optional(),
  publish: z.boolean().optional(),
});

problemsRouter.patch('/problems/drafts/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const draftId = Number(req.params.id);
    const [existing] = await db.select().from(posts).where(eq(posts.id, draftId)).limit(1);
    if (!existing || existing.postType !== 'problem' || !existing.problemIsDraft) {
      return res.status(404).json({ success: false, error: 'Problem draft not found.' });
    }
    if (existing.authorUserId !== req.dbUser!.id) {
      return res.status(403).json({ success: false, error: 'You can only edit your own drafts.' });
    }

    const parsed = draftPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }
    const data = parsed.data;

    const nextTitle = (data.title ?? existing.title).trim();
    const nextBody = (data.body ?? existing.body).trim();
    const nextCategory = data.problemCategory ?? existing.problemCategory;
    const nextSubcategory = data.problemSubcategory ?? existing.problemSubcategory;
    const nextCountry = (data.problemCountry ?? existing.problemCountry).trim() || 'Bangladesh';
    const nextDivision = (data.problemDivision ?? existing.problemDivision).trim();
    const nextDistrict = (data.problemDistrict ?? existing.problemDistrict).trim();
    const nextArea = (data.problemArea ?? existing.problemArea).trim();
    const nextLocation = composeProblemLocation({
      problemLocation: data.problemLocation ?? existing.problemLocation,
      problemArea: nextArea,
      problemDistrict: nextDistrict,
      problemDivision: nextDivision,
      problemCountry: nextCountry,
    });
    const nextAttachments = data.problemAttachments ?? existing.problemAttachments ?? [];
    const nextImageUrls = nextAttachments
      .filter((a) => a.type === 'image')
      .map((a) => a.url)
      .slice(0, 4);

    if (data.publish) {
      if (!PROBLEM_CATEGORY_IDS.has(nextCategory)) {
        return res.status(400).json({ success: false, error: 'Select a valid Problem category.' });
      }
      if (!nextTitle || !nextBody || !nextLocation) {
        return res.status(400).json({
          success: false,
          error: 'Title, description, and location are required before publishing.',
        });
      }
    }

    const [updated] = await db
      .update(posts)
      .set({
        title: nextTitle,
        body: nextBody,
        problemCategory: nextCategory,
        problemSubcategory: nextSubcategory,
        problemLocation: nextLocation,
        problemCountry: nextCountry,
        problemDivision: nextDivision,
        problemDistrict: nextDistrict,
        problemArea: nextArea,
        problemPreciseLocation:
          data.problemPreciseLocation !== undefined
            ? data.problemPreciseLocation.trim()
            : existing.problemPreciseLocation,
        problemSharePreciseLocation:
          data.problemSharePreciseLocation ?? existing.problemSharePreciseLocation,
        problemUrgency: data.problemUrgency ?? existing.problemUrgency,
        problemSuggestedSolution:
          data.problemSuggestedSolution !== undefined
            ? data.problemSuggestedSolution.trim()
            : existing.problemSuggestedSolution,
        problemTags: data.problemTags ?? existing.problemTags,
        problemAttachments: nextAttachments,
        mediaUrls: nextImageUrls.length > 0 ? nextImageUrls : existing.mediaUrls,
        isSensitive: data.isSensitive ?? existing.isSensitive,
        isAnonymous: data.isAnonymous ?? existing.isAnonymous,
        visibility: data.visibility ?? existing.visibility,
        problemIsDraft: data.publish ? false : true,
        problemStatus: 'PENDING_REVIEW',
      })
      .where(eq(posts.id, draftId))
      .returning();

    const viewer = await buildProblemViewerContext(req);
    const [enriched] = await enrichPostsWithAuthorMeta([updated]);

    if (data.publish && updated.visibility !== 'ONLY_ME') {
      const publicBroadcast = sanitizePostForViewer(enriched, {
        userId: null,
        joinedWorldIds: new Set(),
        isPlatformModerator: false,
        hasActiveSession: false,
      });
      broadcastEcosystemEvent('post:created', publicBroadcast);
    }

    res.json({ success: true, data: sanitizePostForViewer(enriched, viewer) });
  } catch (err) {
    console.error('Update draft error:', err);
    res.status(500).json({ success: false, error: 'Failed to update problem draft.' });
  }
});

problemsRouter.delete('/problems/drafts/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const draftId = Number(req.params.id);
    const [existing] = await db.select().from(posts).where(eq(posts.id, draftId)).limit(1);
    if (!existing || existing.postType !== 'problem' || !existing.problemIsDraft) {
      return res.status(404).json({ success: false, error: 'Problem draft not found.' });
    }
    if (existing.authorUserId !== req.dbUser!.id) {
      return res.status(403).json({ success: false, error: 'You can only delete your own drafts.' });
    }
    await db.delete(posts).where(eq(posts.id, draftId));
    res.json({ success: true, data: { deletedId: draftId } });
  } catch (err) {
    console.error('Delete draft error:', err);
    res.status(500).json({ success: false, error: 'Failed to delete problem draft.' });
  }
});

// ---------------------------------------------------------------------------
// 4. PROBLEM DETAILS (Separate Reported Info, Verified Info & Resolution Updates)
// ---------------------------------------------------------------------------
problemsRouter.get('/problems/:id', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const postId = Number(req.params.id);
    if (!Number.isFinite(postId) || postId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid problem ID.' });
    }

    const [row] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!row || row.postType !== 'problem') {
      return res.status(404).json({ success: false, error: 'Problem report not found.' });
    }

    const viewer = await buildProblemViewerContext(req);
    const blockedOrMuted = await getViewerBlockedAndMutedIds(req.dbUser?.id ?? null);

    if (
      !canViewerAccessPost(row, viewer) ||
      (row.authorUserId !== viewer.userId &&
        !viewer.isPlatformModerator &&
        blockedOrMuted.has(row.authorUserId))
    ) {
      return res.status(403).json({ success: false, error: 'You do not have access to this report.' });
    }

    const [enriched] = await enrichPostsWithAuthorMeta([row]);
    const sanitizedProblem = sanitizePostForViewer(enriched, viewer);

    const [updatesRows, verificationRows, voteRows] = await Promise.all([
      db
        .select()
        .from(problemUpdates)
        .where(eq(problemUpdates.postId, postId))
        .orderBy(desc(problemUpdates.createdAt)),
      db
        .select()
        .from(problemVerifications)
        .where(eq(problemVerifications.postId, postId))
        .orderBy(desc(problemVerifications.createdAt)),
      db
        .select()
        .from(problemVerificationVotes)
        .where(eq(problemVerificationVotes.postId, postId))
        .orderBy(desc(problemVerificationVotes.updatedAt)),
    ]);

    const safeUpdates = updatesRows.map((u) => {
      const isAuthor = viewer.userId !== null && u.authorUserId === viewer.userId;
      const protect = u.isAnonymous && !isAuthor;
      return {
        ...u,
        authorUserId: protect ? 0 : u.authorUserId,
        actorDisplayName: protect ? 'Protected Reporter' : u.actorDisplayName,
      };
    });

    const myVoteRow =
      viewer.userId !== null ? voteRows.find((v) => v.userId === viewer.userId) ?? null : null;

    const communityVerifications = voteRows.map((v) => ({
      id: v.id,
      postId: v.postId,
      voterDisplayName: v.voterDisplayName,
      verdict: v.verdict,
      note: v.note,
      evidenceUrl: v.evidenceUrl,
      isMine: viewer.userId !== null && v.userId === viewer.userId,
      createdAt: v.createdAt.toISOString(),
      updatedAt: v.updatedAt.toISOString(),
    }));

    const verificationSummary = {
      confirmedCount: voteRows.filter((v) => v.verdict === 'CONFIRMED').length,
      needsInfoCount: voteRows.filter((v) => v.verdict === 'NEEDS_INFO').length,
      disputedCount: voteRows.filter((v) => v.verdict === 'DISPUTED').length,
      stillUnresolvedCount: voteRows.filter((v) => v.verdict === 'STILL_UNRESOLVED').length,
      myVote: myVoteRow
        ? {
            verdict: myVoteRow.verdict,
            note: myVoteRow.note,
            evidenceUrl: myVoteRow.evidenceUrl,
          }
        : null,
    };

    res.json({
      success: true,
      data: {
        problem: sanitizedProblem,
        updates: safeUpdates,
        verifications: verificationRows,
        communityVerifications,
        verificationSummary,
        canModerate: viewer.isPlatformModerator,
      },
    });
  } catch (err) {
    console.error('Get problem details error:', err);
    res.status(500).json({ success: false, error: 'Failed to load problem details.' });
  }
});

// ---------------------------------------------------------------------------
// 4b. COMMUNITY VERIFICATION & POST-RESOLUTION CONTEST / REPORTING
// ---------------------------------------------------------------------------
const verifyProblemVoteSchema = z.object({
  verdict: z.enum(['CONFIRMED', 'NEEDS_INFO', 'DISPUTED', 'STILL_UNRESOLVED']),
  note: z.string().max(1000).optional().default(''),
  evidenceUrl: z.string().max(2_500_000).optional().default(''),
});

problemsRouter.post('/problems/:id/verify', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const postId = Number(req.params.id);
    if (!Number.isFinite(postId) || postId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid problem ID.' });
    }

    const parsed = verifyProblemVoteSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }

    const [existing] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!existing || existing.postType !== 'problem' || existing.problemIsDraft) {
      return res.status(404).json({ success: false, error: 'Problem report not found.' });
    }

    const viewer = await buildProblemViewerContext(req);
    if (!canViewerAccessPost(existing, viewer)) {
      return res.status(403).json({ success: false, error: 'You do not have access to this report.' });
    }

    const uid = req.dbUser!.id;
    const isAuthor = existing.authorUserId === uid;
    const currentStatus = normalizeProblemStatus(
      existing.problemStatus,
      existing.resolutionStatus,
      existing.verificationStatus,
    );

    if (isAuthor && parsed.data.verdict === 'CONFIRMED') {
      return res.status(403).json({
        success: false,
        error: 'You cannot self-verify your own problem report.',
      });
    }

    if (parsed.data.verdict === 'STILL_UNRESOLVED' && currentStatus !== 'RESOLVED') {
      return res.status(400).json({
        success: false,
        error: 'Still-unresolved reports apply to reports marked as Resolved.',
      });
    }

    const cleanNote = parsed.data.note.trim();
    const cleanEvidence = parsed.data.evidenceUrl.trim();
    const voterName = req.actorContext?.displayName || 'SOMAJ Member';

    await db
      .insert(problemVerificationVotes)
      .values({
        postId,
        userId: uid,
        voterDisplayName: voterName,
        verdict: parsed.data.verdict,
        note: cleanNote,
        evidenceUrl: cleanEvidence,
      })
      .onConflictDoUpdate({
        target: [problemVerificationVotes.postId, problemVerificationVotes.userId],
        set: {
          voterDisplayName: voterName,
          verdict: parsed.data.verdict,
          note: cleanNote,
          evidenceUrl: cleanEvidence,
          updatedAt: new Date(),
        },
      });

    const allVotes = await db
      .select()
      .from(problemVerificationVotes)
      .where(eq(problemVerificationVotes.postId, postId));

    const confirmedCount = allVotes.filter((v) => v.verdict === 'CONFIRMED').length;
    const needsInfoCount = allVotes.filter((v) => v.verdict === 'NEEDS_INFO').length;
    const disputedCount = allVotes.filter((v) => v.verdict === 'DISPUTED').length;
    const stillUnresolvedCount = allVotes.filter((v) => v.verdict === 'STILL_UNRESOLVED').length;
    const totalDisputeSignals = disputedCount + stillUnresolvedCount;

    let nextProblemStatus: ProblemStatus = currentStatus;
    let nextVerificationStatus = existing.verificationStatus;
    let nextResolutionStatus = existing.resolutionStatus;

    if (currentStatus !== 'RESOLVED' && currentStatus !== 'REJECTED') {
      if (confirmedCount >= 3 && existing.verificationStatus === 'UNVERIFIED') {
        nextVerificationStatus = 'COMMUNITY_VERIFIED';
        if (currentStatus === 'PENDING_REVIEW') {
          nextProblemStatus = 'UNDER_VERIFICATION';
          nextResolutionStatus = 'UNDER_REVIEW';
        }
        await db.insert(problemVerifications).values({
          postId,
          reviewerUserId: uid,
          reviewerDisplayName: 'SOMAJ Community Verification',
          previousStatus: currentStatus,
          newStatus: nextProblemStatus,
          verificationStatus: 'COMMUNITY_VERIFIED',
          notes: `Community threshold reached (${confirmedCount} confirmations).`,
        });
      }
    } else if (currentStatus === 'RESOLVED' && parsed.data.verdict === 'STILL_UNRESOLVED') {
      const challengeNote = cleanNote
        ? `সমাধান হয়নি বলে রিপোর্ট করা হয়েছে (${voterName}): ${cleanNote}`
        : `${voterName} রিপোর্ট করেছেন যে সমস্যাটি এখনো সমাধান হয়নি।`;

      await db.insert(problemUpdates).values({
        postId,
        authorUserId: uid,
        actorDisplayName: voterName,
        updateKind: 'RESOLUTION_UPDATE',
        body: challengeNote,
        isAnonymous: false,
      });

      if (stillUnresolvedCount >= 2 || isAuthor) {
        nextProblemStatus = 'UNDER_VERIFICATION';
        nextResolutionStatus = 'UNDER_REVIEW';
        await db.insert(problemVerifications).values({
          postId,
          reviewerUserId: uid,
          reviewerDisplayName: voterName,
          previousStatus: 'RESOLVED',
          newStatus: 'UNDER_VERIFICATION',
          verificationStatus: nextVerificationStatus,
          notes:
            cleanNote ||
            `Re-opened for review after ${stillUnresolvedCount} post-resolution report(s).`,
        });
      }
    }

    const [updated] = await db
      .update(posts)
      .set({
        problemConfirmCount: confirmedCount,
        problemDisputeCount: totalDisputeSignals,
        problemStatus: nextProblemStatus,
        verificationStatus: nextVerificationStatus,
        resolutionStatus: nextResolutionStatus,
      })
      .where(eq(posts.id, postId))
      .returning();

    await db.insert(auditLogs).values({
      userId: uid,
      actorType: req.actorContext!.actorType,
      actorId: req.actorContext!.actorId,
      action: 'PROBLEM_VERIFICATION_VOTED',
      resourceType: 'problem_verification_votes',
      resourceId: String(postId),
      details: {
        verdict: parsed.data.verdict,
        confirmedCount,
        totalDisputeSignals,
        nextProblemStatus,
      },
    });

    const [enriched] = await enrichPostsWithAuthorMeta([updated]);
    const sanitizedProblem = sanitizePostForViewer(enriched, viewer);

    if (updated.visibility !== 'ONLY_ME' && !updated.problemIsDraft) {
      const publicBroadcast = sanitizePostForViewer(enriched, {
        userId: null,
        joinedWorldIds: new Set(),
        isPlatformModerator: false,
        hasActiveSession: false,
      });
      broadcastEcosystemEvent('post:updated', publicBroadcast);
    }

    res.json({
      success: true,
      data: {
        problem: sanitizedProblem,
        verificationSummary: {
          confirmedCount,
          needsInfoCount,
          disputedCount,
          stillUnresolvedCount,
          myVote: {
            verdict: parsed.data.verdict,
            note: cleanNote,
            evidenceUrl: cleanEvidence,
          },
        },
      },
    });
  } catch (err) {
    console.error('Submit problem verification error:', err);
    res.status(500).json({ success: false, error: 'Failed to submit verification.' });
  }
});

// ---------------------------------------------------------------------------
// 5. ADD PROBLEM UPDATE (Reported Info / Verified Info [Mods only] / Resolution)
// ---------------------------------------------------------------------------
const addProblemUpdateSchema = z.object({
  updateKind: z.enum(['REPORTED_INFO', 'VERIFIED_INFO', 'RESOLUTION_UPDATE']),
  body: z.string().min(3).max(2000),
  isAnonymous: z.boolean().optional().default(false),
});

problemsRouter.post('/problems/:id/updates', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const postId = Number(req.params.id);
    const [existing] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!existing || existing.postType !== 'problem') {
      return res.status(404).json({ success: false, error: 'Problem report not found.' });
    }

    const parsed = addProblemUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }

    const uid = req.dbUser!.id;
    const isMod =
      req.dbUser!.platformRole === 'MODERATOR' || req.dbUser!.platformRole === 'ADMIN';
    const isOwner = existing.authorUserId === uid;

    if (parsed.data.updateKind === 'VERIFIED_INFO' && !isMod) {
      return res.status(403).json({
        success: false,
        error: 'Only platform moderators can publish verified information.',
      });
    }
    if (!isOwner && !isMod) {
      return res.status(403).json({
        success: false,
        error: 'Only the reporter or an authorized moderator can post official updates.',
      });
    }

    const [created] = await db
      .insert(problemUpdates)
      .values({
        postId,
        authorUserId: uid,
        actorDisplayName: req.actorContext!.displayName,
        updateKind: parsed.data.updateKind,
        body: parsed.data.body.trim(),
        isAnonymous: parsed.data.isAnonymous,
      })
      .returning();

    await db.insert(auditLogs).values({
      userId: uid,
      actorType: req.actorContext!.actorType,
      actorId: req.actorContext!.actorId,
      action: 'PROBLEM_UPDATE_ADDED',
      resourceType: 'problem_updates',
      resourceId: String(created.id),
      details: { postId, updateKind: parsed.data.updateKind },
    });

    res.status(201).json({ success: true, data: created });
  } catch (err) {
    console.error('Add problem update error:', err);
    res.status(500).json({ success: false, error: 'Failed to add problem update.' });
  }
});

// ---------------------------------------------------------------------------
// 6. STATUS & VERIFICATION WORKFLOW (Role-Guarded + Verification Log)
// ---------------------------------------------------------------------------
const updateProblemStatusSchema = z.object({
  problemStatus: z
    .enum([
      'PENDING_REVIEW',
      'UNDER_VERIFICATION',
      'VERIFIED',
      'IN_PROGRESS',
      'RESOLVED',
      'REJECTED',
    ])
    .optional(),
  verificationStatus: z
    .enum(['UNVERIFIED', 'COMMUNITY_VERIFIED', 'OFFICIAL_VERIFIED'])
    .optional(),
  resolutionStatus: z
    .enum(['REPORTED', 'UNDER_REVIEW', 'IN_PROGRESS', 'RESOLVED'])
    .optional(),
  notes: z.string().max(1000).optional().default(''),
});

problemsRouter.patch('/problems/:id/status', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const postId = Number(req.params.id);
    const parsed = updateProblemStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }

    const [existing] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (!existing || existing.postType !== 'problem') {
      return res.status(404).json({ success: false, error: 'Problem report not found.' });
    }

    const uid = req.dbUser!.id;
    const isMod =
      req.dbUser!.platformRole === 'MODERATOR' || req.dbUser!.platformRole === 'ADMIN';
    const isOwner = existing.authorUserId === uid;

    if (!isMod && !isOwner) {
      return res.status(403).json({
        success: false,
        error: 'Only authorized moderators or the original reporter can update this report status.',
      });
    }

    const requestsVerificationChange =
      (parsed.data.verificationStatus &&
        parsed.data.verificationStatus !== existing.verificationStatus) ||
      parsed.data.problemStatus === 'VERIFIED' ||
      parsed.data.problemStatus === 'REJECTED' ||
      parsed.data.problemStatus === 'UNDER_VERIFICATION';

    if (requestsVerificationChange && !isMod) {
      return res.status(403).json({
        success: false,
        error: 'Only authorized moderators can change verification or review status.',
      });
    }

    const previousProblemStatus = normalizeProblemStatus(
      existing.problemStatus,
      existing.resolutionStatus,
      existing.verificationStatus,
    );
    let nextProblemStatus: ProblemStatus = parsed.data.problemStatus ?? previousProblemStatus;
    let nextVerificationStatus =
      parsed.data.verificationStatus ?? existing.verificationStatus;
    let nextResolutionStatus = parsed.data.resolutionStatus ?? existing.resolutionStatus;

    if (parsed.data.problemStatus) {
      if (parsed.data.problemStatus === 'PENDING_REVIEW') {
        nextResolutionStatus = 'REPORTED';
        if (!parsed.data.verificationStatus) nextVerificationStatus = 'UNVERIFIED';
      } else if (parsed.data.problemStatus === 'UNDER_VERIFICATION') {
        nextResolutionStatus = 'UNDER_REVIEW';
      } else if (parsed.data.problemStatus === 'VERIFIED') {
        if (!parsed.data.verificationStatus && nextVerificationStatus === 'UNVERIFIED') {
          nextVerificationStatus = 'OFFICIAL_VERIFIED';
        }
        if (nextResolutionStatus === 'REPORTED') nextResolutionStatus = 'UNDER_REVIEW';
      } else if (parsed.data.problemStatus === 'IN_PROGRESS') {
        nextResolutionStatus = 'IN_PROGRESS';
      } else if (parsed.data.problemStatus === 'RESOLVED') {
        nextResolutionStatus = 'RESOLVED';
      } else if (parsed.data.problemStatus === 'REJECTED') {
        nextVerificationStatus = 'UNVERIFIED';
        nextResolutionStatus = 'UNDER_REVIEW';
      }
    } else if (parsed.data.resolutionStatus) {
      if (parsed.data.resolutionStatus === 'RESOLVED') nextProblemStatus = 'RESOLVED';
      else if (parsed.data.resolutionStatus === 'IN_PROGRESS') nextProblemStatus = 'IN_PROGRESS';
      else if (parsed.data.resolutionStatus === 'UNDER_REVIEW')
        nextProblemStatus = 'UNDER_VERIFICATION';
      else nextProblemStatus = 'PENDING_REVIEW';
    }

    const [updated] = await db
      .update(posts)
      .set({
        problemStatus: nextProblemStatus,
        verificationStatus: nextVerificationStatus,
        resolutionStatus: nextResolutionStatus,
      })
      .where(eq(posts.id, postId))
      .returning();

    await db.insert(problemVerifications).values({
      postId,
      reviewerUserId: uid,
      reviewerDisplayName: isMod ? req.actorContext!.displayName : 'Reporter Self-Update',
      previousStatus: previousProblemStatus,
      newStatus: nextProblemStatus,
      verificationStatus: nextVerificationStatus,
      notes: parsed.data.notes.trim(),
    });

    await db.insert(auditLogs).values({
      userId: uid,
      actorType: req.actorContext!.actorType,
      actorId: req.actorContext!.actorId,
      action: 'PROBLEM_STATUS_UPDATED',
      resourceType: 'posts',
      resourceId: String(postId),
      details: {
        previousProblemStatus,
        nextProblemStatus,
        verificationStatus: nextVerificationStatus,
        resolutionStatus: nextResolutionStatus,
        notes: parsed.data.notes.trim(),
      },
    });

    const viewer = await buildProblemViewerContext(req);
    const [enriched] = await enrichPostsWithAuthorMeta([updated]);
    const sanitized = sanitizePostForViewer(enriched, viewer);

    if (updated.visibility !== 'ONLY_ME' && !updated.problemIsDraft) {
      const publicBroadcast = sanitizePostForViewer(enriched, {
        userId: null,
        joinedWorldIds: new Set(),
        isPlatformModerator: false,
        hasActiveSession: false,
      });
      broadcastEcosystemEvent('post:updated', publicBroadcast);
    }

    res.json({ success: true, data: sanitized });
  } catch (err) {
    console.error('Update problem status error:', err);
    res.status(500).json({ success: false, error: 'Failed to update problem status.' });
  }
});
