import test from 'node:test';
import assert from 'node:assert/strict';
import { truncatePostText } from './text.ts';

test('truncatePostText leaves short posts intact', () => {
  const shortText = 'Short community update from Dhaka.';
  const res = truncatePostText(shortText, 220, 4);
  assert.equal(res.isTruncated, false);
  assert.equal(res.previewText, shortText);
});

test('truncatePostText truncates posts exceeding maxChars on word boundaries', () => {
  const longText =
    'Today our local youth cooperative gathered at the community library to plan next month workshops on solar microgrids, rainwater harvesting, clean civic reporting, and digital literacy training for high school students across all twelve wards in the district.';
  const res = truncatePostText(longText, 120, 4);
  assert.equal(res.isTruncated, true);
  assert.ok(res.previewText.length <= 120);
  assert.ok(!res.previewText.endsWith(' '));
});

test('truncatePostText truncates multi-line posts exceeding maxLines even under maxChars', () => {
  const multiLine = 'Line 1\nLine 2\nLine 3\nLine 4\nLine 5\nLine 6';
  const res = truncatePostText(multiLine, 220, 4);
  assert.equal(res.isTruncated, true);
  assert.equal(res.previewText, 'Line 1\nLine 2\nLine 3\nLine 4');
});

test('truncatePostText handles Bengali text and emojis without splitting characters', () => {
  const bnLong =
    'বাংলাদেশের বিভিন্ন জেলায় তরুণ উদ্যোক্তা ও স্বেচ্ছাসেবীরা একসাথে কাজ করে স্থানীয় সমস্যা সমাধানে নতুন উদ্যোগ নিচ্ছেন। ' +
    'প্রযুক্তি, কৃষি, শিক্ষা এবং পরিবেশ সুরক্ষায় সবার সম্মিলিত প্রচেষ্টা সত্যিই অনুপ্রেরণাদায়ক এবং দীর্ঘমেয়াদে বড় পরিবর্তন আনবে। 🌟🇧🇩';
  const res = truncatePostText(bnLong, 100, 4);
  assert.equal(res.isTruncated, true);
  assert.ok(Array.from(res.previewText).length <= 100);
});
