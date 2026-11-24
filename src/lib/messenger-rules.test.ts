import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildLastMessagePreview,
  canDeleteForEveryone,
  canEditMessage,
  canManageGroupMember,
  determineDirectChatRouting,
  MAX_ATTACHMENT_BYTES,
  SlidingWindowRateLimiter,
  validateUploadMetadata,
} from './messenger-rules.ts';

test('determineDirectChatRouting enforces blocking, privacy, connections, and message requests', () => {
  assert.equal(
    determineDirectChatRouting({
      isBlocked: true,
      areConnected: true,
      recipientPrivacy: 'EVERYONE',
      hasAcceptedExistingThread: true,
    }),
    'BLOCKED',
  );

  assert.equal(
    determineDirectChatRouting({
      isBlocked: false,
      areConnected: false,
      recipientPrivacy: 'NOBODY',
      hasAcceptedExistingThread: false,
    }),
    'FORBIDDEN_PRIVACY',
  );

  assert.equal(
    determineDirectChatRouting({
      isBlocked: false,
      areConnected: false,
      recipientPrivacy: 'CONNECTIONS',
      hasAcceptedExistingThread: false,
    }),
    'FORBIDDEN_PRIVACY',
  );

  assert.equal(
    determineDirectChatRouting({
      isBlocked: false,
      areConnected: false,
      recipientPrivacy: 'EVERYONE',
      hasAcceptedExistingThread: false,
    }),
    'MESSAGE_REQUEST',
  );

  assert.equal(
    determineDirectChatRouting({
      isBlocked: false,
      areConnected: true,
      recipientPrivacy: 'CONNECTIONS',
      hasAcceptedExistingThread: false,
    }),
    'INBOX',
  );
});

test('message ownership rules restrict edit and delete-for-everyone strictly to sender', () => {
  assert.equal(canEditMessage({ senderUserId: 10, deletedAt: null, messageType: 'TEXT' }, 10), true);
  assert.equal(canEditMessage({ senderUserId: 10, deletedAt: null, messageType: 'TEXT' }, 99), false);
  assert.equal(
    canEditMessage({ senderUserId: 10, deletedAt: new Date(), messageType: 'TEXT' }, 10),
    false,
  );
  assert.equal(canEditMessage({ senderUserId: 10, deletedAt: null, messageType: 'SYSTEM' }, 10), false);

  assert.equal(canDeleteForEveryone({ senderUserId: 10, deletedAt: null }, 10), true);
  assert.equal(canDeleteForEveryone({ senderUserId: 10, deletedAt: null }, 11), false);
});

test('group member permissions restrict admin operations to active ADMIN members', () => {
  assert.equal(
    canManageGroupMember({
      actorRole: 'MEMBER',
      actorLeftAt: null,
      action: 'ADD_MEMBER',
      actorUserId: 2,
    }).ok,
    false,
  );

  assert.equal(
    canManageGroupMember({
      actorRole: 'ADMIN',
      actorLeftAt: null,
      action: 'ADD_MEMBER',
      actorUserId: 1,
    }).ok,
    true,
  );

  assert.equal(
    canManageGroupMember({
      actorRole: 'MEMBER',
      actorLeftAt: null,
      action: 'LEAVE',
      actorUserId: 2,
    }).ok,
    true,
  );

  assert.equal(
    canManageGroupMember({
      actorRole: 'ADMIN',
      actorLeftAt: new Date(),
      action: 'EDIT_GROUP',
      actorUserId: 1,
    }).ok,
    false,
  );
});

test('validateUploadMetadata rejects oversized or disallowed MIME uploads', () => {
  const okImg = validateUploadMetadata({
    mimeType: 'image/png',
    sizeBytes: 240_000,
    fileName: 'diagram.png',
  });
  assert.equal(okImg.ok, true);
  if (okImg.ok) {
    assert.equal(okImg.attachmentType, 'IMAGE');
    assert.equal(okImg.safeExtension, 'png');
  }

  const badType = validateUploadMetadata({
    mimeType: 'application/x-msdownload',
    sizeBytes: 1024,
    fileName: 'malware.exe',
  });
  assert.equal(badType.ok, false);

  const tooBig = validateUploadMetadata({
    mimeType: 'video/mp4',
    sizeBytes: MAX_ATTACHMENT_BYTES + 1,
    fileName: 'huge.mp4',
  });
  assert.equal(tooBig.ok, false);
});

test('SlidingWindowRateLimiter enforces spam caps cleanly', () => {
  const limiter = new SlidingWindowRateLimiter(3, 1000);
  assert.equal(limiter.consume('u:1', 100).allowed, true);
  assert.equal(limiter.consume('u:1', 200).allowed, true);
  assert.equal(limiter.consume('u:1', 300).allowed, true);
  assert.equal(limiter.consume('u:1', 400).allowed, false);
  assert.equal(limiter.consume('u:2', 400).allowed, true);
  assert.equal(limiter.consume('u:1', 1200).allowed, true);
});

test('buildLastMessagePreview formats text and attachment previews safely', () => {
  assert.equal(buildLastMessagePreview({ messageType: 'VOICE', body: '' }), 'Sent a voice message');
  assert.equal(
    buildLastMessagePreview({ messageType: 'FILE', body: '', attachmentFileName: 'specs.pdf' }),
    'Sent a file: specs.pdf',
  );
});
