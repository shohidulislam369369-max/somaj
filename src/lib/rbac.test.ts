import test from 'node:test';
import assert from 'node:assert/strict';
import { hasPermission, SYSTEM_BUSINESS_ROLES } from './rbac.ts';

test('Sovereign Owner has all permissions including ownership transfer', () => {
  const ownerRole = SYSTEM_BUSINESS_ROLES.find((r) => r.slug === 'owner');
  assert.ok(ownerRole, 'Owner role definition must exist');
  assert.equal(hasPermission(ownerRole.permissions, 'business:ownership:transfer', true), true);
  assert.equal(hasPermission([], 'projects:milestone:approve', true), true);
});

test('Super Admin has operational control but CANNOT transfer business ownership', () => {
  const superAdmin = SYSTEM_BUSINESS_ROLES.find((r) => r.slug === 'super-admin');
  assert.ok(superAdmin, 'Super Admin role must exist');
  assert.equal(
    hasPermission(superAdmin.permissions, 'business:ownership:transfer', false),
    false,
  );
  assert.equal(hasPermission(superAdmin.permissions, 'business:members:manage', false), true);
});

test('Support Agent is strictly scoped to Shared Inbox and Order Support', () => {
  const support = SYSTEM_BUSINESS_ROLES.find((r) => r.slug === 'support-agent');
  assert.ok(support, 'Support Agent role must exist');
  assert.equal(hasPermission(support.permissions, 'inbox:reply', false), true);
  assert.equal(hasPermission(support.permissions, 'projects:milestone:approve', false), false);
  assert.equal(hasPermission(support.permissions, 'business:roles:manage', false), false);
});

test('Analyst has read-only analytics and audit permissions', () => {
  const analyst = SYSTEM_BUSINESS_ROLES.find((r) => r.slug === 'analyst');
  assert.ok(analyst, 'Analyst role must exist');
  assert.equal(hasPermission(analyst.permissions, 'analytics:view', false), true);
  assert.equal(hasPermission(analyst.permissions, 'audit:view', false), true);
  assert.equal(hasPermission(analyst.permissions, 'posts:publish', false), false);
});
