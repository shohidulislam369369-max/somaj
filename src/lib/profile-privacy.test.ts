import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canViewProfile,
  canViewProfileField,
  filterArrayField,
  filterStringField,
  isPostHiddenBySafety,
  ProfileAccessContext,
} from './profile-privacy.ts';

const basePublicViewer: ProfileAccessContext = {
  viewerUserId: 99,
  isOwnerOrAuthorizedMember: false,
  isConnected: false,
  isBlockedEitherWay: false,
  isRestrictedByOwner: false,
};

test('canViewProfile enforces PUBLIC, CONNECTIONS, PRIVATE, and BLOCKED precedence', () => {
  assert.equal(canViewProfile('PUBLIC', basePublicViewer), true);
  assert.equal(canViewProfile('CONNECTIONS', basePublicViewer), false);
  assert.equal(
    canViewProfile('CONNECTIONS', { ...basePublicViewer, isConnected: true }),
    true,
  );
  assert.equal(
    canViewProfile('PRIVATE', { ...basePublicViewer, isConnected: true }),
    false,
  );
  assert.equal(
    canViewProfile('PRIVATE', { ...basePublicViewer, isOwnerOrAuthorizedMember: true }),
    true,
  );
  assert.equal(
    canViewProfile('PUBLIC', { ...basePublicViewer, isBlockedEitherWay: true }),
    false,
  );
});

test('canViewProfileField redacts ONLY_ME and CONNECTIONS fields for unauthorized or restricted viewers', () => {
  const fp = {
    bio: 'PUBLIC' as const,
    hometown: 'CONNECTIONS' as const,
    contactEmail: 'ONLY_ME' as const,
  };

  // Unconnected visitor
  assert.equal(canViewProfileField('bio', fp, basePublicViewer), true);
  assert.equal(canViewProfileField('hometown', fp, basePublicViewer), false);
  assert.equal(canViewProfileField('contactEmail', fp, basePublicViewer), false);

  // Connected visitor (non-restricted)
  const connectedCtx = { ...basePublicViewer, isConnected: true };
  assert.equal(canViewProfileField('hometown', fp, connectedCtx), true);
  assert.equal(canViewProfileField('contactEmail', fp, connectedCtx), false);

  // Connected BUT restricted by owner -> cannot see CONNECTIONS-only fields
  const restrictedCtx = { ...connectedCtx, isRestrictedByOwner: true };
  assert.equal(canViewProfileField('hometown', fp, restrictedCtx), false);

  // Owner sees all fields
  const ownerCtx = { ...basePublicViewer, isOwnerOrAuthorizedMember: true };
  assert.equal(canViewProfileField('contactEmail', fp, ownerCtx), true);
});

test('filterStringField and filterArrayField redact sensitive values server-side', () => {
  const fp = {
    contactPhone: 'ONLY_ME' as const,
    placesLived: 'CONNECTIONS' as const,
  };

  assert.equal(
    filterStringField('+8801700000000', 'contactPhone', fp, {
      ...basePublicViewer,
      isConnected: true,
    }),
    '',
  );
  assert.equal(
    filterStringField('+8801700000000', 'contactPhone', fp, {
      ...basePublicViewer,
      isOwnerOrAuthorizedMember: true,
    }),
    '+8801700000000',
  );

  assert.deepEqual(
    filterArrayField(['Dhaka', 'Sylhet'], 'placesLived', fp, basePublicViewer),
    [],
  );
  assert.deepEqual(
    filterArrayField(['Dhaka', 'Sylhet'], 'placesLived', fp, {
      ...basePublicViewer,
      isConnected: true,
    }),
    ['Dhaka', 'Sylhet'],
  );
});

test('isPostHiddenBySafety hides posts from blocked or muted users', () => {
  const blocked = new Set([4]);
  const muted = new Set([7]);

  assert.equal(isPostHiddenBySafety(4, blocked, muted), true);
  assert.equal(isPostHiddenBySafety(7, blocked, muted), true);
  assert.equal(isPostHiddenBySafety(2, blocked, muted), false);
});
