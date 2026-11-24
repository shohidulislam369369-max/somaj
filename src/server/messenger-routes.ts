import express, { Router, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  and,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNull,
  lt,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  conversationMembers,
  conversations,
  messageAttachments,
  messageReactions,
  messageReceipts,
  messageRequests,
  messages,
  moderationReports,
  notifications,
  personalProfiles,
  userConnections,
  userPresence,
  userSafetyControls,
  users,
} from '../db/schema.ts';
import { AuthRequest, requireAuth } from '../middleware/auth.ts';
import {
  buildLastMessagePreview,
  canDeleteForEveryone,
  canEditMessage,
  canManageGroupMember,
  determineDirectChatRouting,
  MessagingPrivacy,
  SlidingWindowRateLimiter,
  validateUploadMetadata,
} from '../lib/messenger-rules.ts';
import {
  broadcastConversationMessage,
  broadcastNotification,
  broadcastToUsers,
  isUserConnectedOnline,
} from './realtime.ts';

export const messengerRouter = Router();

const sendLimiter = new SlidingWindowRateLimiter(35, 60_000);
const uploadLimiter = new SlidingWindowRateLimiter(15, 60_000);
const requestLimiter = new SlidingWindowRateLimiter(12, 60_000);

const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads', 'messenger');

async function ensureUploadDir() {
  await fs.mkdir(UPLOAD_DIR, { recursive: true });
}

async function isBlockedBetween(userA: number, userB: number): Promise<boolean> {
  if (userA === userB) return false;
  const rows = await db
    .select({ id: userSafetyControls.id })
    .from(userSafetyControls)
    .where(
      and(
        eq(userSafetyControls.relationType, 'BLOCKED'),
        or(
          and(
            eq(userSafetyControls.ownerUserId, userA),
            eq(userSafetyControls.targetUserId, userB),
          ),
          and(
            eq(userSafetyControls.ownerUserId, userB),
            eq(userSafetyControls.targetUserId, userA),
          ),
        ),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

async function areUsersConnected(userA: number, userB: number): Promise<boolean> {
  const rows = await db
    .select({ id: userConnections.id })
    .from(userConnections)
    .where(
      and(
        eq(userConnections.status, 'ACCEPTED'),
        or(
          and(
            eq(userConnections.requesterUserId, userA),
            eq(userConnections.addresseeUserId, userB),
          ),
          and(
            eq(userConnections.requesterUserId, userB),
            eq(userConnections.addresseeUserId, userA),
          ),
        ),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

async function getOrCreatePresence(userId: number) {
  const existing = await db
    .select()
    .from(userPresence)
    .where(eq(userPresence.userId, userId))
    .limit(1);
  if (existing.length > 0) return existing[0];
  const [created] = await db
    .insert(userPresence)
    .values({
      userId,
      isOnline: isUserConnectedOnline(userId),
      lastActiveAt: new Date(),
      messagingPrivacy: 'EVERYONE',
      muteAllPush: false,
      showReadReceipts: true,
    })
    .onConflictDoNothing()
    .returning();
  if (created) return created;
  const [fallback] = await db
    .select()
    .from(userPresence)
    .where(eq(userPresence.userId, userId))
    .limit(1);
  return fallback;
}

async function ensureStarterCommunityChannel(userId: number) {
  const myMemberships = await db
    .select({ id: conversationMembers.id })
    .from(conversationMembers)
    .where(eq(conversationMembers.userId, userId))
    .limit(1);
  if (myMemberships.length > 0) return;

  // Enroll brand-new user in the public ecosystem project channel if one exists
  const [starterChannel] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.kind, 'PROJECT'))
    .limit(1);
  if (starterChannel) {
    await db
      .insert(conversationMembers)
      .values({
        conversationId: starterChannel.id,
        userId,
        role: 'MEMBER',
      })
      .onConflictDoNothing();
  }
}

async function getActiveMember(conversationId: number, userId: number) {
  const rows = await db
    .select()
    .from(conversationMembers)
    .where(
      and(
        eq(conversationMembers.conversationId, conversationId),
        eq(conversationMembers.userId, userId),
        isNull(conversationMembers.leftAt),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

async function getActiveConversationUserIds(conversationId: number): Promise<number[]> {
  const rows = await db
    .select({ userId: conversationMembers.userId })
    .from(conversationMembers)
    .where(
      and(
        eq(conversationMembers.conversationId, conversationId),
        isNull(conversationMembers.leftAt),
      ),
    );
  return rows.map((r) => r.userId);
}

async function hydrateMessagesList(params: {
  conversationId: number;
  viewerUserId: number;
  clearedBeforeMessageId?: number | null;
  beforeId?: number;
  limit?: number;
  searchQuery?: string;
}) {
  const limit = Math.min(Math.max(params.limit ?? 35, 1), 60);
  const conditions = [eq(messages.conversationId, params.conversationId)];
  if (params.clearedBeforeMessageId && params.clearedBeforeMessageId > 0) {
    conditions.push(gt(messages.id, params.clearedBeforeMessageId));
  }
  if (params.beforeId && params.beforeId > 0) {
    conditions.push(lt(messages.id, params.beforeId));
  }
  if (params.searchQuery && params.searchQuery.trim()) {
    conditions.push(ilike(messages.body, `%${params.searchQuery.trim()}%`));
  }

  const rawRows = await db
    .select()
    .from(messages)
    .where(and(...conditions))
    .orderBy(desc(messages.id))
    .limit(limit + 1);

  const visibleRows = rawRows.filter(
    (m) => !(m.deletedForUserIds ?? []).includes(params.viewerUserId),
  );
  const hasMore = rawRows.length > limit;
  const pageRows = visibleRows.slice(0, limit).reverse();

  if (pageRows.length === 0) {
    return { messages: [], hasMore: false };
  }

  const msgIds = pageRows.map((m) => m.id);
  const replyIds = Array.from(
    new Set(pageRows.map((m) => m.replyToMessageId).filter((id): id is number => Boolean(id))),
  );
  const senderIds = Array.from(
    new Set(pageRows.map((m) => m.senderUserId).filter((id): id is number => Boolean(id))),
  );

  const [attachmentRows, reactionRows, receiptRows, replyRows, profileRows] = await Promise.all([
    db.select().from(messageAttachments).where(inArray(messageAttachments.messageId, msgIds)),
    db.select().from(messageReactions).where(inArray(messageReactions.messageId, msgIds)),
    db.select().from(messageReceipts).where(inArray(messageReceipts.messageId, msgIds)),
    replyIds.length > 0
      ? db.select().from(messages).where(inArray(messages.id, replyIds))
      : Promise.resolve([]),
    senderIds.length > 0
      ? db.select().from(personalProfiles).where(inArray(personalProfiles.userId, senderIds))
      : Promise.resolve([]),
  ]);

  const attachmentsByMsg = new Map<number, typeof attachmentRows>();
  for (const att of attachmentRows) {
    const arr = attachmentsByMsg.get(att.messageId) ?? [];
    arr.push(att);
    attachmentsByMsg.set(att.messageId, arr);
  }

  const reactionsByMsg = new Map<
    number,
    Array<{ emoji: string; count: number; userIds: number[]; reactedByMe: boolean }>
  >();
  const reactionTmp = new Map<number, Map<string, number[]>>();
  for (const r of reactionRows) {
    let emojiMap = reactionTmp.get(r.messageId);
    if (!emojiMap) {
      emojiMap = new Map();
      reactionTmp.set(r.messageId, emojiMap);
    }
    const list = emojiMap.get(r.emoji) ?? [];
    list.push(r.userId);
    emojiMap.set(r.emoji, list);
  }
  for (const [mId, emojiMap] of reactionTmp.entries()) {
    const grouped: Array<{ emoji: string; count: number; userIds: number[]; reactedByMe: boolean }> =
      [];
    for (const [emoji, userIds] of emojiMap.entries()) {
      grouped.push({
        emoji,
        count: userIds.length,
        userIds,
        reactedByMe: userIds.includes(params.viewerUserId),
      });
    }
    reactionsByMsg.set(mId, grouped);
  }

  const receiptsByMsg = new Map<number, { deliveredCount: number; seenByUserIds: number[] }>();
  for (const rec of receiptRows) {
    const cur = receiptsByMsg.get(rec.messageId) ?? { deliveredCount: 0, seenByUserIds: [] };
    cur.deliveredCount += 1;
    if (rec.status === 'SEEN') {
      cur.seenByUserIds.push(rec.userId);
    }
    receiptsByMsg.set(rec.messageId, cur);
  }

  const replyMap = new Map(replyRows.map((r) => [r.id, r]));
  const profileMap = new Map(profileRows.map((p) => [p.userId, p]));

  const hydrated = pageRows.map((m) => {
    const senderProf = m.senderUserId ? profileMap.get(m.senderUserId) : undefined;
    const replyTarget = m.replyToMessageId ? replyMap.get(m.replyToMessageId) : undefined;
    const receipts = receiptsByMsg.get(m.id) ?? { deliveredCount: 0, seenByUserIds: [] };
    const seenByOthers = receipts.seenByUserIds.filter((uid) => uid !== m.senderUserId);
    const deliveryStatus: 'SENT' | 'DELIVERED' | 'SEEN' =
      seenByOthers.length > 0
        ? 'SEEN'
        : receipts.deliveredCount > 0
        ? 'DELIVERED'
        : 'SENT';

    return {
      id: m.id,
      conversationId: m.conversationId,
      senderUserId: m.senderUserId,
      senderActorType: 'PERSONAL' as const,
      senderName: senderProf?.displayName || m.senderName,
      senderHandle: senderProf?.handle || '',
      senderAvatarUrl: senderProf?.avatarUrl || '',
      sourceLocale: m.sourceLocale,
      messageType: m.messageType,
      body: m.deletedAt ? '' : m.body,
      isDeleted: Boolean(m.deletedAt),
      editedAt: m.editedAt ? m.editedAt.toISOString() : null,
      replyTo: replyTarget
        ? {
            id: replyTarget.id,
            senderName: replyTarget.senderName,
            body: replyTarget.deletedAt ? 'Message deleted' : replyTarget.body,
            messageType: replyTarget.messageType,
          }
        : null,
      forwardedFromSenderName: m.forwardedFromSenderName || null,
      attachments: m.deletedAt ? [] : attachmentsByMsg.get(m.id) ?? [],
      reactions: reactionsByMsg.get(m.id) ?? [],
      deliveryStatus,
      seenByUserIds: seenByOthers,
      createdAt: m.createdAt.toISOString(),
    };
  });

  return { messages: hydrated, hasMore };
}

async function buildInboxSnapshot(
  currentUserId: number,
  options?: { tab?: string; q?: string },
) {
  await ensureStarterCommunityChannel(currentUserId);
  const myPrivacy = await getOrCreatePresence(currentUserId);

  const myMemberships = await db
    .select()
    .from(conversationMembers)
    .where(and(eq(conversationMembers.userId, currentUserId), isNull(conversationMembers.leftAt)));

  const visibleMemberships = myMemberships.filter((m) => !m.deletedAt);
  const convIds = visibleMemberships.map((m) => m.conversationId);

  const safetyRows = await db
    .select()
    .from(userSafetyControls)
    .where(
      and(
        eq(userSafetyControls.relationType, 'BLOCKED'),
        or(
          eq(userSafetyControls.ownerUserId, currentUserId),
          eq(userSafetyControls.targetUserId, currentUserId),
        ),
      ),
    );
  const blockedUserIds = new Set<number>();
  for (const s of safetyRows) {
    blockedUserIds.add(s.ownerUserId === currentUserId ? s.targetUserId : s.ownerUserId);
  }

  let hydratedConversations: Array<{
    id: number;
    kind: string;
    title: string;
    avatarUrl: string;
    isGroup: boolean;
    lastMessageAt: string;
    lastMessagePreview: string;
    unreadCount: number;
    isPinned: boolean;
    isMuted: boolean;
    isArchived: boolean;
    myRole: string;
    peerUserId: number | null;
    peerHandle: string;
    isOnline: boolean;
    lastActiveAt: string | null;
    messageRequest: {
      id: number;
      status: string;
      senderUserId: number;
      recipientUserId: number;
      isIncoming: boolean;
    } | null;
    members: Array<{
      userId: number;
      displayName: string;
      handle: string;
      avatarUrl: string;
      role: string;
      isOnline: boolean;
      lastActiveAt: string | null;
    }>;
  }> = [];

  if (convIds.length > 0) {
    const [convRows, allMemberRows, reqRows] = await Promise.all([
      db.select().from(conversations).where(inArray(conversations.id, convIds)),
      db
        .select()
        .from(conversationMembers)
        .where(
          and(
            inArray(conversationMembers.conversationId, convIds),
            isNull(conversationMembers.leftAt),
          ),
        ),
      db.select().from(messageRequests).where(inArray(messageRequests.conversationId, convIds)),
    ]);

    const allUserIds = Array.from(new Set(allMemberRows.map((m) => m.userId)));
    const [profileRows, presenceRows] = await Promise.all([
      allUserIds.length > 0
        ? db.select().from(personalProfiles).where(inArray(personalProfiles.userId, allUserIds))
        : Promise.resolve([]),
      allUserIds.length > 0
        ? db.select().from(userPresence).where(inArray(userPresence.userId, allUserIds))
        : Promise.resolve([]),
    ]);

    const profileMap = new Map(profileRows.map((p) => [p.userId, p]));
    const presenceMap = new Map(presenceRows.map((p) => [p.userId, p]));
    const reqByConv = new Map(reqRows.map((r) => [r.conversationId, r]));
    const myMemByConv = new Map(visibleMemberships.map((m) => [m.conversationId, m]));

    // Compute unread counts across my active conversations
    const msgRows = await db
      .select({
        id: messages.id,
        conversationId: messages.conversationId,
        senderUserId: messages.senderUserId,
        deletedAt: messages.deletedAt,
      })
      .from(messages)
      .where(inArray(messages.conversationId, convIds));

    const unreadByConv = new Map<number, number>();
    for (const msg of msgRows) {
      if (msg.deletedAt || msg.senderUserId === currentUserId) continue;
      const myMem = myMemByConv.get(msg.conversationId);
      if (!myMem) continue;
      const minId = Math.max(myMem.lastReadMessageId ?? 0, myMem.clearedBeforeMessageId ?? 0);
      if (msg.id > minId) {
        unreadByConv.set(msg.conversationId, (unreadByConv.get(msg.conversationId) ?? 0) + 1);
      }
    }

    for (const conv of convRows) {
      const myMem = myMemByConv.get(conv.id);
      if (!myMem) continue;
      const req = reqByConv.get(conv.id) ?? null;
      if (req && (req.status === 'DECLINED' || req.status === 'BLOCKED')) {
        if (req.recipientUserId === currentUserId) continue;
      }

      const convMembers = allMemberRows
        .filter((m) => m.conversationId === conv.id)
        .map((m) => {
          const prof = profileMap.get(m.userId);
          const pres = presenceMap.get(m.userId);
          const online = Boolean(pres?.isOnline || isUserConnectedOnline(m.userId));
          return {
            userId: m.userId,
            displayName: prof?.displayName || `Member #${m.userId}`,
            handle: prof?.handle || `member-${m.userId}`,
            avatarUrl: prof?.avatarUrl || '',
            role: m.role,
            isOnline: online,
            lastActiveAt: pres?.lastActiveAt ? pres.lastActiveAt.toISOString() : null,
          };
        });

      const isGroup = conv.isGroup || conv.kind === 'GROUP' || conv.kind === 'PROJECT';
      const peer = !isGroup
        ? convMembers.find((m) => m.userId !== currentUserId) ?? convMembers[0]
        : null;

      if (!isGroup && peer && blockedUserIds.has(peer.userId)) {
        continue;
      }

      hydratedConversations.push({
        id: conv.id,
        kind: conv.kind,
        title: isGroup ? conv.title || 'Group Chat' : peer?.displayName || conv.title || 'Direct Chat',
        avatarUrl: isGroup ? conv.avatarUrl : peer?.avatarUrl || conv.avatarUrl || '',
        isGroup,
        lastMessageAt: conv.lastMessageAt.toISOString(),
        lastMessagePreview: conv.lastMessagePreview || 'No messages yet',
        unreadCount: unreadByConv.get(conv.id) ?? 0,
        isPinned: myMem.isPinned,
        isMuted: myMem.isMuted,
        isArchived: myMem.isArchived,
        myRole: myMem.role,
        peerUserId: peer?.userId ?? null,
        peerHandle: peer?.handle ?? '',
        isOnline: isGroup
          ? convMembers.some((m) => m.userId !== currentUserId && m.isOnline)
          : Boolean(peer?.isOnline),
        lastActiveAt: peer?.lastActiveAt ?? null,
        messageRequest: req
          ? {
              id: req.id,
              status: req.status,
              senderUserId: req.senderUserId,
              recipientUserId: req.recipientUserId,
              isIncoming: req.recipientUserId === currentUserId,
            }
          : null,
        members: convMembers,
      });
    }

    hydratedConversations.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
    });
  }

  const pendingRequestsCount = hydratedConversations.filter(
    (c) => c.messageRequest?.status === 'PENDING' && c.messageRequest.isIncoming,
  ).length;
  const unreadTotal = hydratedConversations
    .filter(
      (c) =>
        !c.isArchived &&
        !(c.messageRequest?.status === 'PENDING' && c.messageRequest.isIncoming),
    )
    .reduce((acc, c) => acc + c.unreadCount, 0);

  // Filter by tab & query
  const tab = (options?.tab || 'all').toLowerCase();
  let filtered = hydratedConversations.filter((c) => {
    const isIncomingPending =
      c.messageRequest?.status === 'PENDING' && c.messageRequest.isIncoming;
    if (tab === 'requests') return isIncomingPending;
    if (tab === 'archived') return c.isArchived && !isIncomingPending;
    if (tab === 'unread') return !c.isArchived && !isIncomingPending && c.unreadCount > 0;
    return !c.isArchived && !isIncomingPending;
  });

  const q = (options?.q || '').trim().toLowerCase();
  if (q) {
    const matchedIds = new Set<number>();
    if (convIds.length > 0) {
      const msgMatches = await db
        .select({ conversationId: messages.conversationId })
        .from(messages)
        .where(and(inArray(messages.conversationId, convIds), ilike(messages.body, `%${q}%`)));
      for (const m of msgMatches) matchedIds.add(m.conversationId);
    }
    filtered = filtered.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.peerHandle.toLowerCase().includes(q) ||
        c.lastMessagePreview.toLowerCase().includes(q) ||
        matchedIds.has(c.id),
    );
  }

  // Active Now contacts strip (real users + presence)
  const [allProfiles, allPresences] = await Promise.all([
    db
      .select()
      .from(personalProfiles)
      .where(ne(personalProfiles.userId, currentUserId))
      .limit(24),
    db.select().from(userPresence),
  ]);
  const allPresenceMap = new Map(allPresences.map((p) => [p.userId, p]));

  const activeNow = allProfiles
    .filter((p) => !blockedUserIds.has(p.userId))
    .map((p) => {
      const pres = allPresenceMap.get(p.userId);
      const online = Boolean(pres?.isOnline || isUserConnectedOnline(p.userId));
      return {
        userId: p.userId,
        displayName: p.displayName,
        handle: p.handle,
        avatarUrl: p.avatarUrl,
        isOnline: online,
        lastActiveAt: pres?.lastActiveAt ? pres.lastActiveAt.toISOString() : null,
      };
    })
    .sort((a, b) => Number(b.isOnline) - Number(a.isOnline))
    .slice(0, 14);

  return {
    conversations: filtered,
    activeNow,
    unreadTotal,
    pendingRequestsCount,
    myPrivacy: {
      messagingPrivacy: myPrivacy.messagingPrivacy as MessagingPrivacy,
      muteAllPush: myPrivacy.muteAllPush,
      showReadReceipts: myPrivacy.showReadReceipts,
    },
  };
}

// ---------------------------------------------------------------------------
// 1. INBOX & USER SEARCH
// ---------------------------------------------------------------------------
messengerRouter.get('/inbox', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const tab = typeof req.query.tab === 'string' ? req.query.tab : 'all';
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const data = await buildInboxSnapshot(req.dbUser!.id, { tab, q });
    res.json({ success: true, data });
  } catch (err) {
    console.error('Messenger inbox error:', err);
    res.status(500).json({ success: false, error: 'Failed to load Messenger inbox.' });
  }
});

messengerRouter.get('/users/search', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const selfId = req.dbUser!.id;
    const profiles = await db
      .select()
      .from(personalProfiles)
      .where(
        q
          ? and(
              ne(personalProfiles.userId, selfId),
              or(
                ilike(personalProfiles.displayName, `%${q}%`),
                ilike(personalProfiles.handle, `%${q}%`),
              ),
            )
          : ne(personalProfiles.userId, selfId),
      )
      .limit(20);

    const [presences, connections, safetyRows] = await Promise.all([
      db.select().from(userPresence),
      db
        .select()
        .from(userConnections)
        .where(
          and(
            eq(userConnections.status, 'ACCEPTED'),
            or(
              eq(userConnections.requesterUserId, selfId),
              eq(userConnections.addresseeUserId, selfId),
            ),
          ),
        ),
      db
        .select()
        .from(userSafetyControls)
        .where(
          and(
            eq(userSafetyControls.relationType, 'BLOCKED'),
            or(
              eq(userSafetyControls.ownerUserId, selfId),
              eq(userSafetyControls.targetUserId, selfId),
            ),
          ),
        ),
    ]);

    const blockedIds = new Set<number>(
      safetyRows.map((s) => (s.ownerUserId === selfId ? s.targetUserId : s.ownerUserId)),
    );
    const connectedIds = new Set<number>(
      connections.map((c) => (c.requesterUserId === selfId ? c.addresseeUserId : c.requesterUserId)),
    );
    const presenceMap = new Map(presences.map((p) => [p.userId, p]));

    const results = profiles
      .filter((p) => !blockedIds.has(p.userId))
      .map((p) => {
        const pres = presenceMap.get(p.userId);
        return {
          userId: p.userId,
          displayName: p.displayName,
          handle: p.handle,
          avatarUrl: p.avatarUrl,
          workplace: p.workplace,
          verified: p.verified,
          isOnline: Boolean(pres?.isOnline || isUserConnectedOnline(p.userId)),
          lastActiveAt: pres?.lastActiveAt ? pres.lastActiveAt.toISOString() : null,
          isConnected: connectedIds.has(p.userId),
        };
      });

    res.json({ success: true, data: results });
  } catch (err) {
    console.error('Messenger user search error:', err);
    res.status(500).json({ success: false, error: 'Failed to search users.' });
  }
});

// ---------------------------------------------------------------------------
// 2. DIRECT & GROUP CONVERSATIONS
// ---------------------------------------------------------------------------
messengerRouter.post('/conversations/direct', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const selfId = req.dbUser!.id;
    const targetUserId = Number(req.body.targetUserId);
    if (!targetUserId || targetUserId === selfId) {
      return res.status(400).json({ success: false, error: 'Select a valid member to message.' });
    }

    const rate = requestLimiter.consume(`dm:${selfId}`);
    if (!rate.allowed) {
      return res.status(429).json({
        success: false,
        error: 'Rate limit reached. Please wait a moment before starting another chat.',
      });
    }

    const [targetUser] = await db
      .select()
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1);
    if (!targetUser) {
      return res.status(404).json({ success: false, error: 'Member not found.' });
    }

    // Check existing 1:1 thread between selfId and targetUserId
    const myConvs = await db
      .select({ conversationId: conversationMembers.conversationId })
      .from(conversationMembers)
      .where(eq(conversationMembers.userId, selfId));

    let existingDirectId: number | null = null;
    if (myConvs.length > 0) {
      const candidateIds = myConvs.map((c) => c.conversationId);
      const shared = await db
        .select({
          conversationId: conversationMembers.conversationId,
          kind: conversations.kind,
          isGroup: conversations.isGroup,
        })
        .from(conversationMembers)
        .innerJoin(conversations, eq(conversationMembers.conversationId, conversations.id))
        .where(
          and(
            inArray(conversationMembers.conversationId, candidateIds),
            eq(conversationMembers.userId, targetUserId),
            eq(conversations.kind, 'DIRECT'),
            eq(conversations.isGroup, false),
          ),
        )
        .limit(1);

      if (shared.length > 0) {
        existingDirectId = shared[0].conversationId;
      }
    }

    const [blocked, connected, targetPresence] = await Promise.all([
      isBlockedBetween(selfId, targetUserId),
      areUsersConnected(selfId, targetUserId),
      getOrCreatePresence(targetUserId),
    ]);

    if (blocked) {
      return res.status(403).json({ success: false, error: 'Messaging is unavailable because a block is active.' });
    }

    if (existingDirectId) {
      const [existingReq] = await db
        .select()
        .from(messageRequests)
        .where(eq(messageRequests.conversationId, existingDirectId))
        .limit(1);

      if (existingReq && existingReq.status === 'BLOCKED') {
        return res.status(403).json({ success: false, error: 'This message request was blocked.' });
      }

      // Restore conversation in caller's inbox if they previously deleted it
      await db
        .update(conversationMembers)
        .set({ deletedAt: null, isArchived: false, leftAt: null })
        .where(
          and(
            eq(conversationMembers.conversationId, existingDirectId),
            eq(conversationMembers.userId, selfId),
          ),
        );

      return res.json({
        success: true,
        data: {
          conversationId: existingDirectId,
          routing: existingReq?.status === 'PENDING' ? 'MESSAGE_REQUEST' : 'INBOX',
        },
      });
    }

    const routing = determineDirectChatRouting({
      isBlocked: blocked,
      areConnected: connected,
      recipientPrivacy: (targetPresence?.messagingPrivacy as MessagingPrivacy) ?? 'EVERYONE',
      hasAcceptedExistingThread: false,
    });

    if (routing === 'FORBIDDEN_PRIVACY') {
      return res.status(403).json({
        success: false,
        error: 'This user only accepts messages from connected members or has disabled new requests.',
      });
    }

    const [conv] = await db
      .insert(conversations)
      .values({
        kind: 'DIRECT',
        title: '',
        isGroup: false,
        createdByUserId: selfId,
        lastMessageAt: new Date(),
        lastMessagePreview: '',
      })
      .returning();

    await db.insert(conversationMembers).values([
      { conversationId: conv.id, userId: selfId, role: 'MEMBER' },
      { conversationId: conv.id, userId: targetUserId, role: 'MEMBER' },
    ]);

    if (routing === 'MESSAGE_REQUEST') {
      await db.insert(messageRequests).values({
        conversationId: conv.id,
        senderUserId: selfId,
        recipientUserId: targetUserId,
        status: 'PENDING',
      });

      const [senderProf] = await db
        .select()
        .from(personalProfiles)
        .where(eq(personalProfiles.userId, selfId))
        .limit(1);
      const senderName = senderProf?.displayName || req.dbUser!.displayName;
      const [notif] = await db
        .insert(notifications)
        .values({
          recipientUserId: targetUserId,
          actorType: 'PERSONAL',
          actorId: senderProf?.id ?? selfId,
          eventType: 'MESSAGE_REQUEST',
          title: `Message request from ${senderName}`,
          body: `${senderName} wants to connect with you on SOMAJ Messenger.`,
        })
        .returning();
      broadcastNotification(targetUserId, notif);
    }

    broadcastToUsers([selfId, targetUserId], 'conversation:updated', { conversationId: conv.id });

    return res.status(201).json({
      success: true,
      data: {
        conversationId: conv.id,
        routing,
      },
    });
  } catch (err) {
    console.error('Start direct conversation error:', err);
    res.status(500).json({ success: false, error: 'Failed to open conversation.' });
  }
});

const createGroupSchema = z.object({
  title: z.string().trim().min(2).max(80),
  avatarUrl: z.string().max(120000).optional(),
  memberUserIds: z.array(z.number().int().positive()).min(1).max(40),
});

messengerRouter.post('/conversations/group', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = createGroupSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }
    const selfId = req.dbUser!.id;
    const uniqueInvitees = Array.from(
      new Set(parsed.data.memberUserIds.filter((id) => id !== selfId)),
    );
    if (uniqueInvitees.length === 0) {
      return res.status(400).json({ success: false, error: 'Add at least one member to create a group.' });
    }

    const allowedInvitees: number[] = [];
    for (const uid of uniqueInvitees) {
      if (!(await isBlockedBetween(selfId, uid))) {
        allowedInvitees.push(uid);
      }
    }
    if (allowedInvitees.length === 0) {
      return res.status(400).json({ success: false, error: 'No eligible members could be added.' });
    }

    const [creatorProf] = await db
      .select()
      .from(personalProfiles)
      .where(eq(personalProfiles.userId, selfId))
      .limit(1);
    const creatorName = creatorProf?.displayName || req.dbUser!.displayName;
    const preview = `${creatorName} created "${parsed.data.title}"`;

    const [group] = await db
      .insert(conversations)
      .values({
        kind: 'GROUP',
        title: parsed.data.title,
        avatarUrl: parsed.data.avatarUrl ?? '',
        isGroup: true,
        createdByUserId: selfId,
        lastMessageAt: new Date(),
        lastMessagePreview: preview,
      })
      .returning();

    await db.insert(conversationMembers).values([
      { conversationId: group.id, userId: selfId, role: 'ADMIN' },
      ...allowedInvitees.map((uid) => ({
        conversationId: group.id,
        userId: uid,
        role: 'MEMBER' as const,
      })),
    ]);

    await db.insert(messages).values({
      conversationId: group.id,
      senderUserId: selfId,
      senderActorType: 'PERSONAL',
      senderName: creatorName,
      sourceLocale: 'en',
      messageType: 'SYSTEM',
      body: preview,
    });

    for (const uid of allowedInvitees) {
      const [notif] = await db
        .insert(notifications)
        .values({
          recipientUserId: uid,
          actorType: 'PERSONAL',
          actorId: creatorProf?.id ?? selfId,
          eventType: 'GROUP_MESSAGE',
          title: `Added to group: ${parsed.data.title}`,
          body: `${creatorName} added you to a new group conversation.`,
        })
        .returning();
      broadcastNotification(uid, notif);
    }

    broadcastToUsers([selfId, ...allowedInvitees], 'conversation:updated', {
      conversationId: group.id,
    });

    res.status(201).json({ success: true, data: { conversationId: group.id } });
  } catch (err) {
    console.error('Create group error:', err);
    res.status(500).json({ success: false, error: 'Failed to create group conversation.' });
  }
});

messengerRouter.patch('/conversations/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    const selfId = req.dbUser!.id;
    const myMem = await getActiveMember(convId, selfId);
    if (!myMem) {
      return res.status(403).json({ success: false, error: 'Access denied to this conversation.' });
    }

    const { isPinned, isMuted, isArchived, title, avatarUrl } = req.body as {
      isPinned?: boolean;
      isMuted?: boolean;
      isArchived?: boolean;
      title?: string;
      avatarUrl?: string;
    };

    if (
      typeof isPinned === 'boolean' ||
      typeof isMuted === 'boolean' ||
      typeof isArchived === 'boolean'
    ) {
      await db
        .update(conversationMembers)
        .set({
          ...(typeof isPinned === 'boolean' ? { isPinned } : {}),
          ...(typeof isMuted === 'boolean' ? { isMuted } : {}),
          ...(typeof isArchived === 'boolean' ? { isArchived } : {}),
        })
        .where(eq(conversationMembers.id, myMem.id));
    }

    if (typeof title === 'string' || typeof avatarUrl === 'string') {
      const [conv] = await db
        .select()
        .from(conversations)
        .where(eq(conversations.id, convId))
        .limit(1);
      if (!conv || (!conv.isGroup && conv.kind !== 'GROUP' && conv.kind !== 'PROJECT')) {
        return res.status(400).json({ success: false, error: 'Only group conversations can be renamed.' });
      }
      const perm = canManageGroupMember({
        actorRole: myMem.role as 'ADMIN' | 'MEMBER',
        actorLeftAt: myMem.leftAt,
        action: 'EDIT_GROUP',
        actorUserId: selfId,
      });
      if (!perm.ok) {
        return res.status(403).json({ success: false, error: perm.error });
      }

      const nextTitle = typeof title === 'string' && title.trim() ? title.trim().slice(0, 80) : conv.title;
      const nextAvatar = typeof avatarUrl === 'string' ? avatarUrl : conv.avatarUrl;
      await db
        .update(conversations)
        .set({ title: nextTitle, avatarUrl: nextAvatar, updatedAt: new Date() })
        .where(eq(conversations.id, convId));

      const members = await getActiveConversationUserIds(convId);
      broadcastToUsers(members, 'conversation:updated', { conversationId: convId });
    }

    res.json({ success: true });
  } catch (err) {
    console.error('Update conversation error:', err);
    res.status(500).json({ success: false, error: 'Failed to update conversation.' });
  }
});

messengerRouter.post('/conversations/:id/members', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    const targetUserId = Number(req.body.userId);
    const selfId = req.dbUser!.id;
    const myMem = await getActiveMember(convId, selfId);

    const perm = canManageGroupMember({
      actorRole: (myMem?.role as 'ADMIN' | 'MEMBER') ?? null,
      actorLeftAt: myMem?.leftAt ?? null,
      action: 'ADD_MEMBER',
      actorUserId: selfId,
    });
    if (!perm.ok) return res.status(403).json({ success: false, error: perm.error });

    if (!targetUserId || (await isBlockedBetween(selfId, targetUserId))) {
      return res.status(400).json({ success: false, error: 'Cannot add this member.' });
    }

    const [targetProf] = await db
      .select()
      .from(personalProfiles)
      .where(eq(personalProfiles.userId, targetUserId))
      .limit(1);
    if (!targetProf) return res.status(404).json({ success: false, error: 'User not found.' });

    await db
      .insert(conversationMembers)
      .values({ conversationId: convId, userId: targetUserId, role: 'MEMBER' })
      .onConflictDoUpdate({
        target: [conversationMembers.conversationId, conversationMembers.userId],
        set: { leftAt: null, deletedAt: null, role: 'MEMBER', joinedAt: new Date() },
      });

    const [sysMsg] = await db
      .insert(messages)
      .values({
        conversationId: convId,
        senderUserId: selfId,
        senderActorType: 'PERSONAL',
        senderName: req.actorContext?.displayName || req.dbUser!.displayName,
        sourceLocale: 'en',
        messageType: 'SYSTEM',
        body: `Added ${targetProf.displayName} to the group`,
      })
      .returning();

    const members = await getActiveConversationUserIds(convId);
    broadcastConversationMessage(convId, { ...sysMsg, attachments: [], reactions: [], deliveryStatus: 'SENT', seenByUserIds: [] }, members);
    broadcastToUsers(members, 'conversation:updated', { conversationId: convId });

    res.status(201).json({ success: true });
  } catch (err) {
    console.error('Add group member error:', err);
    res.status(500).json({ success: false, error: 'Failed to add member.' });
  }
});

messengerRouter.patch(
  '/conversations/:id/members/:targetUserId',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const convId = Number(req.params.id);
      const targetUserId = Number(req.params.targetUserId);
      const nextRole = req.body.role === 'ADMIN' ? 'ADMIN' : 'MEMBER';
      const selfId = req.dbUser!.id;
      const myMem = await getActiveMember(convId, selfId);

      const perm = canManageGroupMember({
        actorRole: (myMem?.role as 'ADMIN' | 'MEMBER') ?? null,
        actorLeftAt: myMem?.leftAt ?? null,
        action: nextRole === 'ADMIN' ? 'PROMOTE_ADMIN' : 'DEMOTE_ADMIN',
        targetUserId,
        actorUserId: selfId,
      });
      if (!perm.ok) return res.status(403).json({ success: false, error: perm.error });

      await db
        .update(conversationMembers)
        .set({ role: nextRole })
        .where(
          and(
            eq(conversationMembers.conversationId, convId),
            eq(conversationMembers.userId, targetUserId),
            isNull(conversationMembers.leftAt),
          ),
        );

      const members = await getActiveConversationUserIds(convId);
      broadcastToUsers(members, 'conversation:updated', { conversationId: convId });
      res.json({ success: true });
    } catch (err) {
      console.error('Update member role error:', err);
      res.status(500).json({ success: false, error: 'Failed to update member role.' });
    }
  },
);

messengerRouter.delete(
  '/conversations/:id/members/:targetUserId',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const convId = Number(req.params.id);
      const targetUserId = Number(req.params.targetUserId);
      const selfId = req.dbUser!.id;
      const myMem = await getActiveMember(convId, selfId);

      const perm = canManageGroupMember({
        actorRole: (myMem?.role as 'ADMIN' | 'MEMBER') ?? null,
        actorLeftAt: myMem?.leftAt ?? null,
        action: 'REMOVE_MEMBER',
        targetUserId,
        actorUserId: selfId,
      });
      if (!perm.ok) return res.status(403).json({ success: false, error: perm.error });

      await db
        .update(conversationMembers)
        .set({ leftAt: new Date() })
        .where(
          and(
            eq(conversationMembers.conversationId, convId),
            eq(conversationMembers.userId, targetUserId),
          ),
        );

      const [targetProf] = await db
        .select()
        .from(personalProfiles)
        .where(eq(personalProfiles.userId, targetUserId))
        .limit(1);

      await db.insert(messages).values({
        conversationId: convId,
        senderUserId: selfId,
        senderActorType: 'PERSONAL',
        senderName: req.actorContext?.displayName || req.dbUser!.displayName,
        sourceLocale: 'en',
        messageType: 'SYSTEM',
        body: `Removed ${targetProf?.displayName || 'a member'} from the group`,
      });

      const members = await getActiveConversationUserIds(convId);
      broadcastToUsers([...members, targetUserId], 'conversation:updated', { conversationId: convId });
      res.json({ success: true });
    } catch (err) {
      console.error('Remove member error:', err);
      res.status(500).json({ success: false, error: 'Failed to remove member.' });
    }
  },
);

messengerRouter.post('/conversations/:id/leave', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    const selfId = req.dbUser!.id;
    const myMem = await getActiveMember(convId, selfId);
    if (!myMem) return res.status(403).json({ success: false, error: 'Not a member.' });

    await db
      .update(conversationMembers)
      .set({ leftAt: new Date() })
      .where(eq(conversationMembers.id, myMem.id));

    // If leaving member was the only admin, promote next earliest active member
    const remaining = await db
      .select()
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, convId), isNull(conversationMembers.leftAt)))
      .orderBy(conversationMembers.joinedAt);

    if (remaining.length > 0 && !remaining.some((m) => m.role === 'ADMIN')) {
      await db
        .update(conversationMembers)
        .set({ role: 'ADMIN' })
        .where(eq(conversationMembers.id, remaining[0].id));
    }

    await db.insert(messages).values({
      conversationId: convId,
      senderUserId: selfId,
      senderActorType: 'PERSONAL',
      senderName: req.actorContext?.displayName || req.dbUser!.displayName,
      sourceLocale: 'en',
      messageType: 'SYSTEM',
      body: `${req.actorContext?.displayName || req.dbUser!.displayName} left the group`,
    });

    broadcastToUsers(
      [selfId, ...remaining.map((m) => m.userId)],
      'conversation:updated',
      { conversationId: convId },
    );
    res.json({ success: true });
  } catch (err) {
    console.error('Leave group error:', err);
    res.status(500).json({ success: false, error: 'Failed to leave group.' });
  }
});

messengerRouter.delete('/conversations/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    const selfId = req.dbUser!.id;
    const myMem = await getActiveMember(convId, selfId);
    if (!myMem) return res.status(403).json({ success: false, error: 'Access denied.' });

    const [latest] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(eq(messages.conversationId, convId))
      .orderBy(desc(messages.id))
      .limit(1);

    await db
      .update(conversationMembers)
      .set({
        deletedAt: new Date(),
        clearedBeforeMessageId: latest?.id ?? myMem.clearedBeforeMessageId ?? 0,
        isPinned: false,
        isArchived: false,
      })
      .where(eq(conversationMembers.id, myMem.id));

    res.json({ success: true });
  } catch (err) {
    console.error('Delete conversation error:', err);
    res.status(500).json({ success: false, error: 'Failed to delete conversation from inbox.' });
  }
});

// ---------------------------------------------------------------------------
// 3. FILE / MEDIA / VOICE UPLOAD & MESSAGES
// ---------------------------------------------------------------------------
messengerRouter.post(
  '/upload',
  express.raw({ type: 'application/octet-stream', limit: '16mb' }),
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const selfId = req.dbUser!.id;
      const rate = uploadLimiter.consume(`up:${selfId}`);
      if (!rate.allowed) {
        return res.status(429).json({ success: false, error: 'Upload rate limit exceeded. Wait briefly.' });
      }

      const rawBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const rawFileName = decodeURIComponent(String(req.headers['x-file-name'] || 'attachment'));
      const mimeType = String(req.headers['x-mime-type'] || 'application/octet-stream');
      const durationMs = Math.max(0, Number(req.headers['x-duration-ms'] || 0) || 0);
      const isVoice = req.headers['x-is-voice'] === 'true';

      const valid = validateUploadMetadata({
        mimeType,
        sizeBytes: rawBuffer.length,
        fileName: rawFileName,
        isVoice,
      });

      if (!valid.ok) {
        return res.status(400).json({ success: false, error: valid.error });
      }

      await ensureUploadDir();
      const storageKey = `${Date.now()}-${crypto.randomUUID()}.${valid.safeExtension}`;
      const diskPath = path.join(UPLOAD_DIR, storageKey);
      await fs.writeFile(diskPath, rawBuffer);

      const safeDisplayName = path.basename(rawFileName).slice(0, 120) || storageKey;
      res.status(201).json({
        success: true,
        data: {
          attachmentType: valid.attachmentType,
          storageKey,
          url: `/uploads/messenger/${storageKey}`,
          fileName: safeDisplayName,
          mimeType: mimeType.split(';')[0].trim(),
          sizeBytes: rawBuffer.length,
          durationMs,
        },
      });
    } catch (err) {
      console.error('Messenger upload error:', err);
      res.status(500).json({ success: false, error: 'Failed to store attachment.' });
    }
  },
);

messengerRouter.get('/conversations/:id/messages', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    const selfId = req.dbUser!.id;
    const myMem = await getActiveMember(convId, selfId);
    if (!myMem) {
      return res.status(403).json({
        success: false,
        error: 'Only conversation members can read these messages.',
      });
    }

    const beforeId = req.query.beforeId ? Number(req.query.beforeId) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 35;
    const searchQuery = typeof req.query.q === 'string' ? req.query.q : undefined;

    const result = await hydrateMessagesList({
      conversationId: convId,
      viewerUserId: selfId,
      clearedBeforeMessageId: myMem.clearedBeforeMessageId,
      beforeId,
      limit,
      searchQuery,
    });

    // Collect shared media/files for right-side conversation info drawer
    const sharedMediaRows = await db
      .select({
        id: messageAttachments.id,
        messageId: messageAttachments.messageId,
        attachmentType: messageAttachments.attachmentType,
        url: messageAttachments.url,
        fileName: messageAttachments.fileName,
        mimeType: messageAttachments.mimeType,
        sizeBytes: messageAttachments.sizeBytes,
        createdAt: messageAttachments.createdAt,
      })
      .from(messageAttachments)
      .innerJoin(messages, eq(messageAttachments.messageId, messages.id))
      .where(and(eq(messages.conversationId, convId), isNull(messages.deletedAt)))
      .orderBy(desc(messageAttachments.id))
      .limit(30);

    // Record DELIVERED receipts for unread incoming messages loaded now
    const incomingIds = result.messages
      .filter((m) => m.senderUserId !== selfId)
      .map((m) => m.id);
    if (incomingIds.length > 0) {
      for (const mId of incomingIds) {
        await db
          .insert(messageReceipts)
          .values({ messageId: mId, userId: selfId, status: 'DELIVERED' })
          .onConflictDoNothing();
      }
    }

    res.json({
      success: true,
      data: {
        messages: result.messages,
        hasMore: result.hasMore,
        sharedMedia: sharedMediaRows,
      },
    });
  } catch (err) {
    console.error('Load messenger messages error:', err);
    res.status(500).json({ success: false, error: 'Failed to load messages.' });
  }
});

const sendMessageSchema = z.object({
  body: z.string().max(4000).default(''),
  sourceLocale: z.enum(['en', 'bn']).default('en'),
  messageType: z.enum(['TEXT', 'IMAGE', 'VIDEO', 'FILE', 'VOICE']).default('TEXT'),
  replyToMessageId: z.number().int().positive().nullable().optional(),
  attachments: z
    .array(
      z.object({
        attachmentType: z.enum(['IMAGE', 'VIDEO', 'FILE', 'VOICE']),
        storageKey: z.string().min(1),
        url: z.string().min(1),
        fileName: z.string().min(1),
        mimeType: z.string().min(1),
        sizeBytes: z.number().int().nonnegative(),
        durationMs: z.number().int().nonnegative().default(0),
      }),
    )
    .max(6)
    .optional(),
});

messengerRouter.post('/conversations/:id/messages', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    const selfId = req.dbUser!.id;
    const myMem = await getActiveMember(convId, selfId);
    if (!myMem) {
      return res.status(403).json({
        success: false,
        error: 'Only conversation members can send messages.',
      });
    }

    const rate = sendLimiter.consume(`msg:${selfId}`);
    if (!rate.allowed) {
      return res.status(429).json({
        success: false,
        error: 'You are sending messages too quickly. Please pause briefly.',
      });
    }

    const parsed = sendMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
    }

    const bodyText = parsed.data.body.trim();
    const attachments = parsed.data.attachments ?? [];
    if (!bodyText && attachments.length === 0) {
      return res.status(400).json({ success: false, error: 'Write a message or attach a file.' });
    }

    const [conv] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, convId))
      .limit(1);
    if (!conv) return res.status(404).json({ success: false, error: 'Conversation not found.' });

    // Check blocks & rejected message requests on direct chats
    const memberIds = await getActiveConversationUserIds(convId);
    if (!conv.isGroup && conv.kind === 'DIRECT') {
      const peerId = memberIds.find((id) => id !== selfId);
      if (peerId && (await isBlockedBetween(selfId, peerId))) {
        return res.status(403).json({ success: false, error: 'Cannot message a blocked user.' });
      }
      const [reqRow] = await db
        .select()
        .from(messageRequests)
        .where(eq(messageRequests.conversationId, convId))
        .limit(1);
      if (reqRow && (reqRow.status === 'DECLINED' || reqRow.status === 'BLOCKED')) {
        return res.status(403).json({
          success: false,
          error: 'This message request is closed.',
        });
      }
    }

    const [senderProf] = await db
      .select()
      .from(personalProfiles)
      .where(eq(personalProfiles.userId, selfId))
      .limit(1);
    const senderName = senderProf?.displayName || req.dbUser!.displayName;
    const effectiveType =
      attachments.length > 0 ? attachments[0].attachmentType : parsed.data.messageType;

    const [created] = await db
      .insert(messages)
      .values({
        conversationId: convId,
        senderUserId: selfId,
        senderActorType: 'PERSONAL',
        senderName,
        sourceLocale: parsed.data.sourceLocale,
        messageType: effectiveType,
        body: bodyText,
        replyToMessageId: parsed.data.replyToMessageId ?? null,
      })
      .returning();

    let createdAttachments: (typeof messageAttachments.$inferSelect)[] = [];
    if (attachments.length > 0) {
      createdAttachments = await db
        .insert(messageAttachments)
        .values(
          attachments.map((att) => ({
            messageId: created.id,
            attachmentType: att.attachmentType,
            storageKey: att.storageKey,
            url: att.url,
            fileName: att.fileName,
            mimeType: att.mimeType,
            sizeBytes: att.sizeBytes,
            durationMs: att.durationMs ?? 0,
          })),
        )
        .returning();
    }

    const preview = buildLastMessagePreview({
      messageType: effectiveType,
      body: bodyText,
      attachmentFileName: createdAttachments[0]?.fileName,
    });

    await db
      .update(conversations)
      .set({ lastMessageAt: new Date(), lastMessagePreview: preview, updatedAt: new Date() })
      .where(eq(conversations.id, convId));

    // Un-delete conversation for recipients so new replies reappear, update sender's read pointer
    await db
      .update(conversationMembers)
      .set({ lastReadMessageId: created.id, deletedAt: null })
      .where(
        and(
          eq(conversationMembers.conversationId, convId),
          eq(conversationMembers.userId, selfId),
        ),
      );
    await db
      .update(conversationMembers)
      .set({ deletedAt: null })
      .where(
        and(
          eq(conversationMembers.conversationId, convId),
          ne(conversationMembers.userId, selfId),
        ),
      );

    // Mark DELIVERED for online other members and emit notifications
    const otherMembers = await db
      .select()
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, convId),
          ne(conversationMembers.userId, selfId),
          isNull(conversationMembers.leftAt),
        ),
      );

    let deliveredToAnyone = false;
    for (const m of otherMembers) {
      const online = isUserConnectedOnline(m.userId);
      if (online) {
        deliveredToAnyone = true;
        await db
          .insert(messageReceipts)
          .values({ messageId: created.id, userId: m.userId, status: 'DELIVERED' })
          .onConflictDoNothing();
      }
      if (!m.isMuted) {
        const targetPres = await getOrCreatePresence(m.userId);
        if (!targetPres?.muteAllPush) {
          const [notif] = await db
            .insert(notifications)
            .values({
              recipientUserId: m.userId,
              actorType: 'PERSONAL',
              actorId: senderProf?.id ?? selfId,
              eventType: conv.isGroup ? 'GROUP_MESSAGE' : 'DIRECT_MESSAGE',
              title: conv.isGroup ? `${senderName} in ${conv.title}` : `New message from ${senderName}`,
              body: preview,
            })
            .returning();
          broadcastNotification(m.userId, notif);
        }
      }
    }

    let replyTo = null;
    if (created.replyToMessageId) {
      const [rep] = await db
        .select()
        .from(messages)
        .where(eq(messages.id, created.replyToMessageId))
        .limit(1);
      if (rep) {
        replyTo = {
          id: rep.id,
          senderName: rep.senderName,
          body: rep.deletedAt ? 'Message deleted' : rep.body,
          messageType: rep.messageType,
        };
      }
    }

    const hydrated = {
      id: created.id,
      conversationId: created.conversationId,
      senderUserId: created.senderUserId,
      senderActorType: 'PERSONAL' as const,
      senderName,
      senderHandle: senderProf?.handle || '',
      senderAvatarUrl: senderProf?.avatarUrl || '',
      sourceLocale: created.sourceLocale,
      messageType: created.messageType,
      body: created.body,
      isDeleted: false,
      editedAt: null,
      replyTo,
      forwardedFromSenderName: null,
      attachments: createdAttachments,
      reactions: [],
      deliveryStatus: deliveredToAnyone ? ('DELIVERED' as const) : ('SENT' as const),
      seenByUserIds: [],
      createdAt: created.createdAt.toISOString(),
    };

    broadcastConversationMessage(convId, hydrated, memberIds);
    broadcastToUsers(memberIds, 'conversation:updated', { conversationId: convId });

    res.status(201).json({ success: true, data: hydrated });
  } catch (err) {
    console.error('Send messenger message error:', err);
    res.status(500).json({ success: false, error: 'Failed to send message.' });
  }
});

messengerRouter.post('/conversations/:id/forward', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const sourceConvId = Number(req.params.id);
    const targetConvId = Number(req.body.targetConversationId);
    const sourceMsgId = Number(req.body.messageId);
    const selfId = req.dbUser!.id;

    const [srcMem, dstMem] = await Promise.all([
      getActiveMember(sourceConvId, selfId),
      getActiveMember(targetConvId, selfId),
    ]);
    if (!srcMem || !dstMem) {
      return res.status(403).json({ success: false, error: 'You must belong to both conversations.' });
    }

    const [srcMsg] = await db
      .select()
      .from(messages)
      .where(and(eq(messages.id, sourceMsgId), eq(messages.conversationId, sourceConvId)))
      .limit(1);
    if (!srcMsg || srcMsg.deletedAt) {
      return res.status(404).json({ success: false, error: 'Original message is unavailable.' });
    }

    const srcAttachments = await db
      .select()
      .from(messageAttachments)
      .where(eq(messageAttachments.messageId, srcMsg.id));

    const [senderProf] = await db
      .select()
      .from(personalProfiles)
      .where(eq(personalProfiles.userId, selfId))
      .limit(1);
    const senderName = senderProf?.displayName || req.dbUser!.displayName;

    const [forwarded] = await db
      .insert(messages)
      .values({
        conversationId: targetConvId,
        senderUserId: selfId,
        senderActorType: 'PERSONAL',
        senderName,
        sourceLocale: srcMsg.sourceLocale,
        messageType: srcMsg.messageType === 'SYSTEM' ? 'TEXT' : srcMsg.messageType,
        body: srcMsg.body,
        forwardedFromMessageId: srcMsg.id,
        forwardedFromSenderName: srcMsg.senderName,
      })
      .returning();

    let copiedAtts: (typeof messageAttachments.$inferSelect)[] = [];
    if (srcAttachments.length > 0) {
      copiedAtts = await db
        .insert(messageAttachments)
        .values(
          srcAttachments.map((a) => ({
            messageId: forwarded.id,
            attachmentType: a.attachmentType,
            storageKey: a.storageKey,
            url: a.url,
            fileName: a.fileName,
            mimeType: a.mimeType,
            sizeBytes: a.sizeBytes,
            durationMs: a.durationMs,
          })),
        )
        .returning();
    }

    const preview = buildLastMessagePreview({
      messageType: forwarded.messageType,
      body: forwarded.body,
      attachmentFileName: copiedAtts[0]?.fileName,
    });

    await db
      .update(conversations)
      .set({ lastMessageAt: new Date(), lastMessagePreview: `Forwarded: ${preview}`, updatedAt: new Date() })
      .where(eq(conversations.id, targetConvId));

    const dstMemberIds = await getActiveConversationUserIds(targetConvId);
    const hydrated = {
      id: forwarded.id,
      conversationId: forwarded.conversationId,
      senderUserId: forwarded.senderUserId,
      senderActorType: 'PERSONAL' as const,
      senderName,
      senderHandle: senderProf?.handle || '',
      senderAvatarUrl: senderProf?.avatarUrl || '',
      sourceLocale: forwarded.sourceLocale,
      messageType: forwarded.messageType,
      body: forwarded.body,
      isDeleted: false,
      editedAt: null,
      replyTo: null,
      forwardedFromSenderName: forwarded.forwardedFromSenderName,
      attachments: copiedAtts,
      reactions: [],
      deliveryStatus: 'SENT' as const,
      seenByUserIds: [],
      createdAt: forwarded.createdAt.toISOString(),
    };

    broadcastConversationMessage(targetConvId, hydrated, dstMemberIds);
    broadcastToUsers(dstMemberIds, 'conversation:updated', { conversationId: targetConvId });

    res.status(201).json({ success: true, data: hydrated });
  } catch (err) {
    console.error('Forward message error:', err);
    res.status(500).json({ success: false, error: 'Failed to forward message.' });
  }
});

// ---------------------------------------------------------------------------
// 4. EDIT, DELETE, REACTIONS, RECEIPTS
// ---------------------------------------------------------------------------
messengerRouter.patch('/messages/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const msgId = Number(req.params.id);
    const selfId = req.dbUser!.id;
    const body = String(req.body.body ?? '').trim();
    if (!body) return res.status(400).json({ success: false, error: 'Message text cannot be empty.' });

    const [existing] = await db.select().from(messages).where(eq(messages.id, msgId)).limit(1);
    if (!existing) return res.status(404).json({ success: false, error: 'Message not found.' });

    if (!canEditMessage(existing, selfId)) {
      return res.status(403).json({ success: false, error: 'You can only edit your own messages.' });
    }

    const editedAt = new Date();
    await db.update(messages).set({ body, editedAt }).where(eq(messages.id, msgId));

    const memberIds = await getActiveConversationUserIds(existing.conversationId);
    broadcastToUsers(
      memberIds,
      'message:updated',
      { id: msgId, conversationId: existing.conversationId, body, editedAt: editedAt.toISOString() },
      existing.conversationId,
    );

    res.json({ success: true, data: { id: msgId, body, editedAt: editedAt.toISOString() } });
  } catch (err) {
    console.error('Edit message error:', err);
    res.status(500).json({ success: false, error: 'Failed to edit message.' });
  }
});

messengerRouter.delete('/messages/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const msgId = Number(req.params.id);
    const selfId = req.dbUser!.id;
    const scope = req.query.scope === 'me' ? 'me' : 'everyone';

    const [existing] = await db.select().from(messages).where(eq(messages.id, msgId)).limit(1);
    if (!existing) return res.status(404).json({ success: false, error: 'Message not found.' });

    const mem = await getActiveMember(existing.conversationId, selfId);
    if (!mem) return res.status(403).json({ success: false, error: 'Access denied.' });

    if (scope === 'me') {
      const nextHidden = Array.from(new Set([...(existing.deletedForUserIds ?? []), selfId]));
      await db
        .update(messages)
        .set({ deletedForUserIds: nextHidden })
        .where(eq(messages.id, msgId));
      return res.json({ success: true, data: { id: msgId, scope: 'me' } });
    }

    if (!canDeleteForEveryone(existing, selfId)) {
      return res.status(403).json({
        success: false,
        error: 'You can only delete your own messages for everyone.',
      });
    }

    const deletedAt = new Date();
    await db
      .update(messages)
      .set({ deletedAt, body: '' })
      .where(eq(messages.id, msgId));

    const memberIds = await getActiveConversationUserIds(existing.conversationId);
    broadcastToUsers(
      memberIds,
      'message:updated',
      { id: msgId, conversationId: existing.conversationId, isDeleted: true, body: '', attachments: [] },
      existing.conversationId,
    );

    res.json({ success: true, data: { id: msgId, scope: 'everyone' } });
  } catch (err) {
    console.error('Delete message error:', err);
    res.status(500).json({ success: false, error: 'Failed to delete message.' });
  }
});

messengerRouter.post('/messages/:id/react', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const msgId = Number(req.params.id);
    const selfId = req.dbUser!.id;
    const emoji = String(req.body.emoji ?? '').trim().slice(0, 12);
    if (!emoji) return res.status(400).json({ success: false, error: 'Select a reaction emoji.' });

    const [msg] = await db.select().from(messages).where(eq(messages.id, msgId)).limit(1);
    if (!msg || msg.deletedAt) return res.status(404).json({ success: false, error: 'Message not found.' });

    const mem = await getActiveMember(msg.conversationId, selfId);
    if (!mem) return res.status(403).json({ success: false, error: 'Access denied.' });

    const [existing] = await db
      .select()
      .from(messageReactions)
      .where(and(eq(messageReactions.messageId, msgId), eq(messageReactions.userId, selfId)))
      .limit(1);

    if (existing && existing.emoji === emoji) {
      await db.delete(messageReactions).where(eq(messageReactions.id, existing.id));
    } else if (existing) {
      await db.update(messageReactions).set({ emoji }).where(eq(messageReactions.id, existing.id));
    } else {
      await db.insert(messageReactions).values({ messageId: msgId, userId: selfId, emoji });
    }

    const allReactions = await db
      .select()
      .from(messageReactions)
      .where(eq(messageReactions.messageId, msgId));

    const groupedMap = new Map<string, number[]>();
    for (const r of allReactions) {
      const list = groupedMap.get(r.emoji) ?? [];
      list.push(r.userId);
      groupedMap.set(r.emoji, list);
    }
    const reactionsPayload = Array.from(groupedMap.entries()).map(([em, userIds]) => ({
      emoji: em,
      count: userIds.length,
      userIds,
    }));

    const memberIds = await getActiveConversationUserIds(msg.conversationId);
    broadcastToUsers(
      memberIds,
      'message:reaction',
      { messageId: msgId, conversationId: msg.conversationId, reactions: reactionsPayload },
      msg.conversationId,
    );

    res.json({ success: true, data: { messageId: msgId, reactions: reactionsPayload } });
  } catch (err) {
    console.error('React message error:', err);
    res.status(500).json({ success: false, error: 'Failed to react to message.' });
  }
});

messengerRouter.post('/conversations/:id/read', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    const selfId = req.dbUser!.id;
    const myMem = await getActiveMember(convId, selfId);
    if (!myMem) return res.status(403).json({ success: false, error: 'Access denied.' });

    const myPres = await getOrCreatePresence(selfId);
    const incoming = await db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.conversationId, convId), ne(messages.senderUserId, selfId)))
      .orderBy(desc(messages.id))
      .limit(40);

    const latestId = incoming[0]?.id ?? myMem.lastReadMessageId ?? 0;
    if (latestId > (myMem.lastReadMessageId ?? 0)) {
      await db
        .update(conversationMembers)
        .set({ lastReadMessageId: latestId, lastDeliveredMessageId: latestId })
        .where(eq(conversationMembers.id, myMem.id));
    }

    if (myPres?.showReadReceipts !== false && incoming.length > 0) {
      const now = new Date();
      for (const m of incoming) {
        await db
          .insert(messageReceipts)
          .values({
            messageId: m.id,
            userId: selfId,
            status: 'SEEN',
            deliveredAt: now,
            seenAt: now,
          })
          .onConflictDoUpdate({
            target: [messageReceipts.messageId, messageReceipts.userId],
            set: { status: 'SEEN', seenAt: now },
          });
      }
      const memberIds = await getActiveConversationUserIds(convId);
      broadcastToUsers(
        memberIds,
        'message:receipt',
        {
          conversationId: convId,
          userId: selfId,
          status: 'SEEN',
          upToMessageId: latestId,
        },
        convId,
      );
    }

    res.json({ success: true });
  } catch (err) {
    console.error('Mark read error:', err);
    res.status(500).json({ success: false, error: 'Failed to mark conversation read.' });
  }
});

// ---------------------------------------------------------------------------
// 5. MESSAGE REQUESTS, PRIVACY, SAFETY & REPORTING
// ---------------------------------------------------------------------------
messengerRouter.post('/requests/:id/respond', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const requestId = Number(req.params.id);
    const action = String(req.body.action || '').toUpperCase();
    const selfId = req.dbUser!.id;

    if (!['ACCEPT', 'DECLINE', 'BLOCK'].includes(action)) {
      return res.status(400).json({ success: false, error: 'Invalid action.' });
    }

    const [reqRow] = await db
      .select()
      .from(messageRequests)
      .where(eq(messageRequests.id, requestId))
      .limit(1);
    if (!reqRow) return res.status(404).json({ success: false, error: 'Message request not found.' });
    if (reqRow.recipientUserId !== selfId) {
      return res.status(403).json({ success: false, error: 'Only the recipient can respond to this request.' });
    }

    const nextStatus =
      action === 'ACCEPT' ? 'ACCEPTED' : action === 'DECLINE' ? 'DECLINED' : 'BLOCKED';

    await db
      .update(messageRequests)
      .set({ status: nextStatus, updatedAt: new Date() })
      .where(eq(messageRequests.id, requestId));

    if (action === 'ACCEPT') {
      const [myProf] = await db
        .select()
        .from(personalProfiles)
        .where(eq(personalProfiles.userId, selfId))
        .limit(1);
      const [notif] = await db
        .insert(notifications)
        .values({
          recipientUserId: reqRow.senderUserId,
          actorType: 'PERSONAL',
          actorId: myProf?.id ?? selfId,
          eventType: 'MESSAGE_REQUEST_ACCEPTED',
          title: `${myProf?.displayName || 'Member'} accepted your message request`,
          body: 'You can now chat directly in Messenger.',
        })
        .returning();
      broadcastNotification(reqRow.senderUserId, notif);
    } else {
      await db
        .update(conversationMembers)
        .set({ deletedAt: new Date() })
        .where(
          and(
            eq(conversationMembers.conversationId, reqRow.conversationId),
            eq(conversationMembers.userId, selfId),
          ),
        );
      if (action === 'BLOCK') {
        await db
          .insert(userSafetyControls)
          .values({
            ownerUserId: selfId,
            targetUserId: reqRow.senderUserId,
            relationType: 'BLOCKED',
          })
          .onConflictDoNothing();
      }
    }

    broadcastToUsers([selfId, reqRow.senderUserId], 'conversation:updated', {
      conversationId: reqRow.conversationId,
    });
    res.json({ success: true, data: { status: nextStatus } });
  } catch (err) {
    console.error('Respond message request error:', err);
    res.status(500).json({ success: false, error: 'Failed to update message request.' });
  }
});

messengerRouter.patch('/privacy', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const selfId = req.dbUser!.id;
    await getOrCreatePresence(selfId);

    const updates: Partial<typeof userPresence.$inferInsert> = { updatedAt: new Date() };
    if (
      req.body.messagingPrivacy === 'EVERYONE' ||
      req.body.messagingPrivacy === 'CONNECTIONS' ||
      req.body.messagingPrivacy === 'NOBODY'
    ) {
      updates.messagingPrivacy = req.body.messagingPrivacy;
    }
    if (typeof req.body.muteAllPush === 'boolean') {
      updates.muteAllPush = req.body.muteAllPush;
    }
    if (typeof req.body.showReadReceipts === 'boolean') {
      updates.showReadReceipts = req.body.showReadReceipts;
    }

    const [updated] = await db
      .update(userPresence)
      .set(updates)
      .where(eq(userPresence.userId, selfId))
      .returning();

    res.json({
      success: true,
      data: {
        messagingPrivacy: updated.messagingPrivacy,
        muteAllPush: updated.muteAllPush,
        showReadReceipts: updated.showReadReceipts,
      },
    });
  } catch (err) {
    console.error('Update messenger privacy error:', err);
    res.status(500).json({ success: false, error: 'Failed to save privacy settings.' });
  }
});

messengerRouter.post('/report', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const targetType = req.body.targetType === 'MESSAGE' ? 'MESSAGE' : 'USER';
    const targetId = Number(req.body.targetId);
    const reason = String(req.body.reason || '').trim();
    if (!targetId || reason.length < 4) {
      return res.status(400).json({ success: false, error: 'Provide a clear reason (4+ chars).' });
    }
    const [report] = await db
      .insert(moderationReports)
      .values({
        reporterUserId: req.dbUser!.id,
        targetType,
        targetId,
        reason,
      })
      .returning();
    res.status(201).json({ success: true, data: report });
  } catch (err) {
    console.error('Report message/user error:', err);
    res.status(500).json({ success: false, error: 'Failed to submit report.' });
  }
});
