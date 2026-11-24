import { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { and, eq, isNull } from 'drizzle-orm';
import { authenticateBearerToken } from '../middleware/auth.ts';
import { db } from '../db/index.ts';
import { conversationMembers, userPresence } from '../db/schema.ts';

interface ClientSocket {
  ws: WebSocket;
  userId?: number;
  conversationIds: Set<number>;
}

const clients = new Set<ClientSocket>();
const socketsByUser = new Map<number, Set<ClientSocket>>();

function addUserSocket(userId: number, client: ClientSocket) {
  let set = socketsByUser.get(userId);
  if (!set) {
    set = new Set();
    socketsByUser.set(userId, set);
  }
  set.add(client);
}

function removeUserSocket(userId: number, client: ClientSocket) {
  const set = socketsByUser.get(userId);
  if (!set) return;
  set.delete(client);
  if (set.size === 0) {
    socketsByUser.delete(userId);
  }
}

export function isUserConnectedOnline(userId: number): boolean {
  const set = socketsByUser.get(userId);
  if (!set) return false;
  for (const c of set) {
    if (c.ws.readyState === WebSocket.OPEN) return true;
  }
  return false;
}

async function markPresence(userId: number, isOnline: boolean) {
  const now = new Date();
  try {
    await db
      .insert(userPresence)
      .values({
        userId,
        isOnline,
        lastActiveAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: userPresence.userId,
        set: {
          isOnline,
          lastActiveAt: now,
          updatedAt: now,
        },
      });

    broadcastAuthenticatedEvent('presence:update', {
      userId,
      isOnline,
      lastActiveAt: now.toISOString(),
    });
  } catch (err) {
    console.warn('Presence update warning:', err);
  }
}

export function attachWebSocketServer(httpServer: HttpServer) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws) => {
    const client: ClientSocket = {
      ws,
      conversationIds: new Set(),
    };
    clients.add(client);

    ws.send(JSON.stringify({ type: 'ws:connected', timestamp: new Date().toISOString() }));

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          token?: string;
          conversationId?: number;
        };

        if (msg.type === 'auth:bind' && typeof msg.token === 'string' && msg.token.length > 10) {
          try {
            const authResult = await authenticateBearerToken(msg.token);
            const dbUser = authResult?.dbUser;

            if (dbUser) {
              if (client.userId && client.userId !== dbUser.id) {
                removeUserSocket(client.userId, client);
              }
              client.userId = dbUser.id;
              addUserSocket(dbUser.id, client);
              await markPresence(dbUser.id, true);
              ws.send(JSON.stringify({ type: 'auth:bound', userId: dbUser.id }));
            }
          } catch {
            // Invalid token ignored cleanly
          }
          return;
        }

        if (msg.type === 'room:join' && typeof msg.conversationId === 'number' && client.userId) {
          const [member] = await db
            .select({ id: conversationMembers.id })
            .from(conversationMembers)
            .where(
              and(
                eq(conversationMembers.conversationId, msg.conversationId),
                eq(conversationMembers.userId, client.userId),
                isNull(conversationMembers.leftAt),
              ),
            )
            .limit(1);
          if (member) {
            client.conversationIds.add(msg.conversationId);
          }
          return;
        }

        if (
          (msg.type === 'typing:start' || msg.type === 'typing:stop') &&
          typeof msg.conversationId === 'number' &&
          client.userId
        ) {
          const convId = msg.conversationId;
          const members = await db
            .select({ userId: conversationMembers.userId })
            .from(conversationMembers)
            .where(
              and(
                eq(conversationMembers.conversationId, convId),
                isNull(conversationMembers.leftAt),
              ),
            );
          const isMember = members.some((m) => m.userId === client.userId);
          if (!isMember) return;

          const otherUserIds = members
            .map((m) => m.userId)
            .filter((id) => id !== client.userId);

          broadcastToUsers(otherUserIds, 'typing:update', {
            conversationId: convId,
            userId: client.userId,
            isTyping: msg.type === 'typing:start',
          });
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    ws.on('close', () => {
      clients.delete(client);
      if (client.userId) {
        const uid = client.userId;
        removeUserSocket(uid, client);
        if (!isUserConnectedOnline(uid)) {
          void markPresence(uid, false);
        }
      }
    });
  });

  return wss;
}

export function broadcastToUsers(
  userIds: number[],
  eventType: string,
  payload: unknown,
  conversationId?: number,
) {
  const frame = JSON.stringify({
    type: eventType,
    conversationId,
    data: payload,
  });

  const targetSet = new Set(userIds);
  for (const uid of targetSet) {
    const userClients = socketsByUser.get(uid);
    if (!userClients) continue;
    for (const c of userClients) {
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(frame);
      }
    }
  }
}

export function broadcastAuthenticatedEvent(eventType: string, payload: unknown) {
  const frame = JSON.stringify({
    type: eventType,
    data: payload,
  });

  for (const client of clients) {
    if (client.ws.readyState === WebSocket.OPEN && client.userId) {
      client.ws.send(frame);
    }
  }
}

export function broadcastConversationMessage(
  conversationId: number,
  payload: unknown,
  recipientUserIds?: number[],
) {
  if (recipientUserIds && recipientUserIds.length > 0) {
    broadcastToUsers(recipientUserIds, 'message:created', payload, conversationId);
    return;
  }
  const frame = JSON.stringify({
    type: 'message:created',
    conversationId,
    data: payload,
  });

  for (const client of clients) {
    if (client.ws.readyState === WebSocket.OPEN && client.userId) {
      if (client.conversationIds.size === 0 || client.conversationIds.has(conversationId)) {
        client.ws.send(frame);
      }
    }
  }
}

export function broadcastNotification(recipientUserId: number, payload: unknown) {
  broadcastToUsers([recipientUserId], 'notification:created', payload);
}

export function broadcastEcosystemEvent(eventType: string, payload: unknown) {
  const frame = JSON.stringify({
    type: eventType,
    data: payload,
  });

  for (const client of clients) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(frame);
    }
  }
}
