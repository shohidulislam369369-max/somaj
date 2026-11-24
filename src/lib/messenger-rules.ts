export type MessagingPrivacy = 'EVERYONE' | 'CONNECTIONS' | 'NOBODY';
export type AttachmentKind = 'IMAGE' | 'VIDEO' | 'FILE' | 'VOICE';
export type GroupMemberRole = 'ADMIN' | 'MEMBER';
export type DirectChatRouting = 'INBOX' | 'MESSAGE_REQUEST' | 'BLOCKED' | 'FORBIDDEN_PRIVACY';

export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024; // 15 MB

const IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

const VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

const AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/mp4',
  'audio/aac',
  'audio/x-m4a',
]);

const DOC_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/zip',
]);

export function classifyAttachmentType(
  mimeTypeRaw: string,
  isVoiceHint = false,
): AttachmentKind | null {
  const mime = mimeTypeRaw.split(';')[0].trim().toLowerCase();
  if (IMAGE_MIMES.has(mime)) return 'IMAGE';
  if (VIDEO_MIMES.has(mime)) return 'VIDEO';
  if (AUDIO_MIMES.has(mime)) return isVoiceHint ? 'VOICE' : 'VOICE';
  if (DOC_MIMES.has(mime)) return 'FILE';
  return null;
}

export function validateUploadMetadata(params: {
  mimeType: string;
  sizeBytes: number;
  fileName: string;
  isVoice?: boolean;
}):
  | { ok: true; attachmentType: AttachmentKind; safeExtension: string }
  | { ok: false; error: string } {
  const mime = params.mimeType.split(';')[0].trim().toLowerCase();
  if (!params.sizeBytes || params.sizeBytes <= 0) {
    return { ok: false, error: 'Uploaded file cannot be empty.' };
  }
  if (params.sizeBytes > MAX_ATTACHMENT_BYTES) {
    return { ok: false, error: 'Attachment exceeds the 15 MB upload limit.' };
  }
  const attachmentType = classifyAttachmentType(mime, Boolean(params.isVoice));
  if (!attachmentType) {
    return {
      ok: false,
      error: 'Unsupported file type. Allowed: images, MP4/WebM video, voice audio, PDF, CSV, Office docs, TXT, ZIP.',
    };
  }

  const extMatch = params.fileName.toLowerCase().match(/\.([a-z0-9]{1,8})$/);
  let ext = extMatch ? extMatch[1] : '';
  if (!ext) {
    if (mime === 'image/jpeg') ext = 'jpg';
    else if (mime === 'image/png') ext = 'png';
    else if (mime === 'image/webp') ext = 'webp';
    else if (mime === 'image/gif') ext = 'gif';
    else if (mime === 'video/mp4') ext = 'mp4';
    else if (mime === 'video/webm') ext = 'webm';
    else if (mime === 'audio/webm') ext = 'webm';
    else if (mime === 'audio/ogg') ext = 'ogg';
    else if (mime === 'audio/mpeg' || mime === 'audio/mp3') ext = 'mp3';
    else if (mime === 'audio/wav') ext = 'wav';
    else if (mime === 'application/pdf') ext = 'pdf';
    else ext = 'bin';
  }
  return { ok: true, attachmentType, safeExtension: ext };
}

export function determineDirectChatRouting(params: {
  isBlocked: boolean;
  areConnected: boolean;
  recipientPrivacy: MessagingPrivacy;
  hasAcceptedExistingThread: boolean;
}): DirectChatRouting {
  if (params.isBlocked) return 'BLOCKED';
  if (params.hasAcceptedExistingThread) return 'INBOX';
  if (params.recipientPrivacy === 'NOBODY') return 'FORBIDDEN_PRIVACY';
  if (params.areConnected) return 'INBOX';
  if (params.recipientPrivacy === 'CONNECTIONS') return 'FORBIDDEN_PRIVACY';
  return 'MESSAGE_REQUEST';
}

export function canEditMessage(
  msg: { senderUserId: number | null; deletedAt: Date | string | null; messageType: string },
  actorUserId: number,
): boolean {
  if (!msg.senderUserId || msg.senderUserId !== actorUserId) return false;
  if (msg.deletedAt) return false;
  if (msg.messageType === 'SYSTEM') return false;
  return true;
}

export function canDeleteForEveryone(
  msg: { senderUserId: number | null; deletedAt: Date | string | null },
  actorUserId: number,
): boolean {
  if (!msg.senderUserId || msg.senderUserId !== actorUserId) return false;
  if (msg.deletedAt) return false;
  return true;
}

export function canManageGroupMember(params: {
  actorRole: GroupMemberRole | null;
  actorLeftAt: Date | string | null;
  action: 'ADD_MEMBER' | 'REMOVE_MEMBER' | 'PROMOTE_ADMIN' | 'DEMOTE_ADMIN' | 'EDIT_GROUP' | 'LEAVE';
  targetUserId?: number;
  actorUserId: number;
}): { ok: boolean; error?: string } {
  if (!params.actorRole || params.actorLeftAt) {
    return { ok: false, error: 'You are not an active member of this conversation.' };
  }
  if (params.action === 'LEAVE') {
    return { ok: true };
  }
  if (params.actorRole !== 'ADMIN') {
    return { ok: false, error: 'Only group admins can perform this action.' };
  }
  if (params.action === 'DEMOTE_ADMIN' && params.targetUserId === params.actorUserId) {
    return { ok: false, error: 'Demote must be performed by another admin or ensure an admin remains.' };
  }
  return { ok: true };
}

export function buildLastMessagePreview(params: {
  messageType: string;
  body: string;
  attachmentFileName?: string;
}): string {
  const cleanBody = params.body.trim();
  if (cleanBody) {
    return cleanBody.length > 90 ? `${cleanBody.slice(0, 87)}...` : cleanBody;
  }
  switch (params.messageType) {
    case 'IMAGE':
      return 'Sent a photo';
    case 'VIDEO':
      return 'Sent a video';
    case 'VOICE':
      return 'Sent a voice message';
    case 'FILE':
      return params.attachmentFileName ? `Sent a file: ${params.attachmentFileName}` : 'Sent an attachment';
    default:
      return 'New message';
  }
}

export class SlidingWindowRateLimiter {
  private hits = new Map<string, number[]>();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number,
  ) {}

  consume(key: string, nowMs = Date.now()): { allowed: boolean; retryAfterMs: number } {
    const cutoff = nowMs - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= this.maxRequests) {
      const oldest = recent[0] ?? nowMs;
      this.hits.set(key, recent);
      return { allowed: false, retryAfterMs: Math.max(250, oldest + this.windowMs - nowMs) };
    }
    recent.push(nowMs);
    this.hits.set(key, recent);
    return { allowed: true, retryAfterMs: 0 };
  }
}
