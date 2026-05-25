import { describe, it, expect } from 'vitest';

import { computeExcerpt, EXCERPT_MAX_LENGTH } from '../lib/excerpt';

/**
 * Targeted unit tests for grapheme-aware excerpt truncation.
 *
 * Audit reference: 1.4 — replace naive `body.slice(0, 200)` with a
 * grapheme-cluster-safe truncate so the excerpt is always well-formed
 * UTF-16 (no orphan surrogates) and never splits ZWJ family emoji,
 * combining-mark sequences, or CJK multi-byte content visually mid-glyph.
 *
 * Requirements: 8.2
 */

/**
 * Returns true iff `s` contains any orphan surrogate (a high surrogate not
 * followed by a low surrogate, or a low surrogate not preceded by a high
 * surrogate). Used to assert the excerpt is well-formed UTF-16.
 */
function hasOrphanSurrogate(s: string): boolean {
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    const isHigh = code >= 0xd800 && code <= 0xdbff;
    const isLow = code >= 0xdc00 && code <= 0xdfff;
    if (isHigh) {
      const next = s.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i += 1; // skip the low surrogate we just verified
    } else if (isLow) {
      // A low surrogate at this position can only be valid if the previous
      // iteration consumed it via the high-surrogate branch; reaching it
      // here directly means it is orphaned.
      return true;
    }
  }
  return false;
}

describe('computeExcerpt — short bodies pass through unchanged', () => {
  it('returns the full body when it is under the limit', () => {
    const body = 'Short body that is well under 200 chars.';
    expect(computeExcerpt(body)).toBe(body);
  });

  it('returns an empty string for an empty body', () => {
    expect(computeExcerpt('')).toBe('');
  });

  it('returns the full body when it is exactly at the limit', () => {
    const body = 'a'.repeat(EXCERPT_MAX_LENGTH);
    const result = computeExcerpt(body);
    expect(result).toBe(body);
    expect(result.length).toBe(EXCERPT_MAX_LENGTH);
  });
});

describe('computeExcerpt — grapheme-safe truncation', () => {
  it('never produces an orphan surrogate from an emoji-only body', () => {
    // 🎉 is a non-BMP code point that occupies 2 UTF-16 code units. A naive
    // slice(0, 200) would return 100 emoji that fit perfectly, but if we
    // tighten the limit by one (e.g. by also including a leading char) the
    // tail must drop the partial pair, not split it.
    const body = '🎉'.repeat(150);
    const result = computeExcerpt(body);
    expect(result.length).toBeLessThanOrEqual(EXCERPT_MAX_LENGTH);
    expect(hasOrphanSurrogate(result)).toBe(false);
    // Each emoji is 2 code units → result must be an even count of code
    // units.
    expect(result.length % 2).toBe(0);
  });

  it('never produces an orphan surrogate from a mixed ASCII + emoji body', () => {
    // Construct a body whose 200th UTF-16 code unit lands inside a
    // surrogate pair: 199 ASCII chars followed by an emoji puts the 🎉's
    // high surrogate at index 199 and its low surrogate at index 200.
    const body = 'a'.repeat(199) + '🎉'.repeat(50);
    const result = computeExcerpt(body);
    expect(result.length).toBeLessThanOrEqual(EXCERPT_MAX_LENGTH);
    expect(hasOrphanSurrogate(result)).toBe(false);
    // The naive slice would have ended with a high surrogate; we expect
    // the trimmed result to either drop the partial emoji or include the
    // whole pair.
    expect(result.endsWith('a') || result.endsWith('🎉')).toBe(true);
  });

  it('does not split a ZWJ family-emoji cluster', () => {
    // ZWJ-joined family: 👨‍👩‍👧 — a single grapheme cluster spanning many
    // UTF-16 code units. We pad with ASCII so the cluster straddles the
    // 200-code-unit boundary, and assert the result either includes the
    // whole cluster or excludes it entirely.
    const family = '👨\u200d👩\u200d👧';
    const padding = 'a'.repeat(EXCERPT_MAX_LENGTH - 2);
    const body = padding + family + 'b'.repeat(50);
    const result = computeExcerpt(body);
    expect(result.length).toBeLessThanOrEqual(EXCERPT_MAX_LENGTH);
    expect(hasOrphanSurrogate(result)).toBe(false);
    // The cluster should not appear partially. Either the result ends in
    // padding (cluster excluded) or it contains the whole family (cluster
    // included). It must NOT contain a leading ZWJ or a half-cluster.
    const containsFullFamily = result.includes(family);
    const endsInPadding = /a$/.test(result);
    expect(containsFullFamily || endsInPadding).toBe(true);
  });

  it('handles CJK characters cleanly at the boundary', () => {
    // CJK characters in the BMP are single UTF-16 code units, but
    // exercising them confirms the segmenter treats each as its own
    // grapheme cluster.
    const body = '日本語'.repeat(100);
    const result = computeExcerpt(body);
    expect(result.length).toBeLessThanOrEqual(EXCERPT_MAX_LENGTH);
    expect(hasOrphanSurrogate(result)).toBe(false);
    // Each CJK char is 1 code unit → result is exactly 200 code units.
    expect(result.length).toBe(EXCERPT_MAX_LENGTH);
  });

  it('does not split a combining-mark sequence', () => {
    // "é" decomposed as e + U+0301 combining acute. Place the combining
    // mark exactly at the 200-code-unit boundary so a naive slice would
    // strand it.
    const body = 'a'.repeat(199) + 'e\u0301' + 'b'.repeat(50);
    const result = computeExcerpt(body);
    expect(result.length).toBeLessThanOrEqual(EXCERPT_MAX_LENGTH);
    expect(hasOrphanSurrogate(result)).toBe(false);
    // The "e\u0301" cluster should either be present whole or excluded —
    // the result must not end with a bare combining mark.
    expect(result.endsWith('\u0301')).toBe(false);
  });
});
