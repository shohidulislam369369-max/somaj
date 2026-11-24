import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getPermalinkCooldownStatus,
  normalizePermalinkInput,
  PERMALINK_COOLDOWN_DAYS,
  validatePermalink,
} from './permalink.ts';

test('validatePermalink normalizes and rejects reserved or malformed slugs', () => {
  assert.equal(normalizePermalinkInput(' /@Arifur Rahman '), 'arifur-rahman');

  const ok = validatePermalink('GreenDelta-Labs');
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.slug, 'greendelta-labs');

  assert.equal(validatePermalink('ab').ok, false);
  assert.equal(validatePermalink('admin').ok, false);
  assert.equal(validatePermalink('pages').ok, false);
});

test('getPermalinkCooldownStatus enforces 60-day change cooldown strictly', () => {
  const now = new Date('2026-11-15T12:00:00Z');

  // Never changed before -> allowed
  const initial = getPermalinkCooldownStatus(null, now);
  assert.equal(initial.canEdit, true);
  assert.equal(initial.daysRemaining, 0);

  // Changed 10 days ago -> blocked with 50 days remaining
  const tenDaysAgo = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
  const blocked = getPermalinkCooldownStatus(tenDaysAgo, now);
  assert.equal(blocked.canEdit, false);
  assert.equal(blocked.daysRemaining, PERMALINK_COOLDOWN_DAYS - 10);
  assert.ok(blocked.nextEditableAt);

  // Changed 59 days and 23 hours ago -> still blocked with 1 day remaining
  const almostReady = new Date(now.getTime() - (59 * 24 + 23) * 60 * 60 * 1000);
  const stillBlocked = getPermalinkCooldownStatus(almostReady, now);
  assert.equal(stillBlocked.canEdit, false);
  assert.equal(stillBlocked.daysRemaining, 1);

  // Changed exactly 60 days ago -> unlocked
  const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);
  const unlocked = getPermalinkCooldownStatus(sixtyDaysAgo, now);
  assert.equal(unlocked.canEdit, true);
  assert.equal(unlocked.daysRemaining, 0);
});
