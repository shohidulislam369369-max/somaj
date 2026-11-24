import test from 'node:test';
import assert from 'node:assert/strict';
import { formatRelativePostTime } from './time.ts';

const NOW = Date.parse('2026-11-15T12:00:00.000Z');
const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

test('formatRelativePostTime shows hours when under 24 hours', () => {
  assert.equal(formatRelativePostTime(new Date(NOW - 20_000), 'en', NOW), 'Just now');
  assert.equal(formatRelativePostTime(new Date(NOW - 20_000), 'bn', NOW), 'এইমাত্র');

  assert.equal(formatRelativePostTime(new Date(NOW - 15 * MIN), 'en', NOW), '15 mins ago');
  assert.equal(formatRelativePostTime(new Date(NOW - 15 * MIN), 'bn', NOW), '15 মিনিট আগে');

  assert.equal(formatRelativePostTime(new Date(NOW - 1 * HOUR), 'en', NOW), '1 hour ago');
  assert.equal(formatRelativePostTime(new Date(NOW - 5 * HOUR), 'en', NOW), '5 hours ago');
  assert.equal(formatRelativePostTime(new Date(NOW - 5 * HOUR), 'bn', NOW), '5 ঘণ্টা আগে');
  assert.equal(formatRelativePostTime(new Date(NOW - 23 * HOUR), 'bn', NOW), '23 ঘণ্টা আগে');
});

test('formatRelativePostTime progresses through days, months, and years for older posts', () => {
  assert.equal(formatRelativePostTime(new Date(NOW - 1 * DAY), 'en', NOW), '1 day ago');
  assert.equal(formatRelativePostTime(new Date(NOW - 6 * DAY), 'bn', NOW), '6 দিন আগে');

  assert.equal(formatRelativePostTime(new Date(NOW - 35 * DAY), 'en', NOW), '1 month ago');
  assert.equal(formatRelativePostTime(new Date(NOW - 95 * DAY), 'bn', NOW), '3 মাস আগে');

  assert.equal(formatRelativePostTime(new Date(NOW - 400 * DAY), 'en', NOW), '1 year ago');
  assert.equal(formatRelativePostTime(new Date(NOW - 800 * DAY), 'bn', NOW), '2 বছর আগে');
});
