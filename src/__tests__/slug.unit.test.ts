import { describe, it, expect } from 'vitest';
import { generateSlug } from '../lib/slug';

/**
 * Unit tests for the generateSlug utility — edge cases.
 * Validates: Requirements 14.1, 14.3
 */

describe('generateSlug — unit tests (edge cases)', () => {
  // ── Empty / blank inputs ──────────────────────────────────────────────────

  it('returns an empty string for an empty input', () => {
    expect(generateSlug('')).toBe('');
  });

  it('returns an empty string for an all-whitespace input', () => {
    // Whitespace → hyphens, then leading/trailing hyphens are stripped
    expect(generateSlug('   ')).toBe('');
    expect(generateSlug('\t\n\r')).toBe('');
    expect(generateSlug('   \t   ')).toBe('');
  });

  // ── Special characters only ───────────────────────────────────────────────

  it('returns an empty string when the input contains only special characters', () => {
    // All non-alphanumeric, non-whitespace characters are stripped in step 3
    expect(generateSlug('!@#$%^&*()')).toBe('');
    expect(generateSlug('---')).toBe('');
    expect(generateSlug('...')).toBe('');
    expect(generateSlug('™©®')).toBe('');
  });

  it('strips special characters and keeps alphanumeric content', () => {
    expect(generateSlug('hello! world?')).toBe('hello-world');
    expect(generateSlug('C++ is great')).toBe('c-is-great');
    expect(generateSlug('100% done')).toBe('100-done');
  });

  // ── Truncation at 200 characters ──────────────────────────────────────────

  it('truncates output to exactly 200 characters', () => {
    // 201 'a' characters → slug is 200 'a' characters
    const longInput = 'a'.repeat(201);
    const slug = generateSlug(longInput);
    expect(slug.length).toBe(200);
    expect(slug).toBe('a'.repeat(200));
  });

  it('truncates a long title to at most 200 characters', () => {
    // 50 repetitions of "word " = 250 chars → slug truncated to 200
    const longTitle = 'word '.repeat(50); // "word word word ..."
    const slug = generateSlug(longTitle);
    expect(slug.length).toBeLessThanOrEqual(200);
  });

  it('does not truncate a title that produces a slug of exactly 200 characters', () => {
    const input = 'a'.repeat(200);
    const slug = generateSlug(input);
    expect(slug.length).toBe(200);
  });

  // ── Leading/trailing hyphens after truncation ─────────────────────────────

  it('strips a trailing hyphen introduced by truncation', () => {
    // Build a string whose slug would be "aaa...a-b" at 201 chars before truncation.
    // After truncation to 200 the last char is '-', which must be stripped.
    // "a".repeat(199) + " b" → after step 2: "a".repeat(199) + "-b"
    // After step 4 (slice 200): "a".repeat(199) + "-"  (201 chars → 200 chars, last is '-')
    // After step 5: "a".repeat(199)
    const input = 'a'.repeat(199) + ' b';
    const slug = generateSlug(input);
    expect(slug).toBe('a'.repeat(199));
    expect(slug.endsWith('-')).toBe(false);
  });

  it('strips a leading hyphen introduced by truncation (via reverse construction)', () => {
    // A slug cannot have a leading hyphen from truncation in the forward direction,
    // but we can verify that any input whose processed form starts with hyphens
    // has those hyphens stripped.
    // " hello" → step 2: "-hello" → step 5: "hello"
    expect(generateSlug(' hello')).toBe('hello');
    expect(generateSlug('   hello')).toBe('hello');
  });

  it('strips both leading and trailing hyphens', () => {
    // " hello world " → "-hello-world-" → strip → "hello-world"
    expect(generateSlug(' hello world ')).toBe('hello-world');
  });

  // ── Normal behaviour sanity checks ───────────────────────────────────────

  it('lowercases all characters', () => {
    expect(generateSlug('Hello World')).toBe('hello-world');
    expect(generateSlug('AWS Re:Invent 2024')).toBe('aws-reinvent-2024');
  });

  it('collapses multiple consecutive whitespace characters into a single hyphen', () => {
    expect(generateSlug('hello   world')).toBe('hello-world');
    expect(generateSlug('a\t\tb')).toBe('a-b');
  });

  it('handles a typical post title correctly', () => {
    expect(generateSlug('My First Blog Post')).toBe('my-first-blog-post');
    expect(generateSlug('Building Multi-Region Architectures on AWS')).toBe(
      'building-multi-region-architectures-on-aws',
    );
  });
});
