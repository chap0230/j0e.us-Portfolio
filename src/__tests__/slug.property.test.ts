import { describe, it } from 'vitest';
import * as fc from 'fast-check';
import { generateSlug } from '../lib/slug';

/**
 * Property-based tests for the generateSlug utility.
 * Validates: Requirements 14.1, 14.2, 14.3
 */

describe('generateSlug — property tests', () => {
  /**
   * Property 1: Slug Output Invariants
   *
   * For any string input, the generated slug must:
   *   - Contain only lowercase alphanumeric characters and hyphens [a-z0-9-]
   *   - Not start with a hyphen
   *   - Not end with a hyphen
   *   - Be at most 200 characters long
   *
   * Validates: Requirements 14.1, 14.3
   */
  it('Property 1: output contains only [a-z0-9-], does not start/end with hyphen, and is ≤ 200 chars', () => {
    fc.assert(
      fc.property(fc.string(), (input) => {
        const slug = generateSlug(input);

        // Must contain only lowercase alphanumeric characters and hyphens
        const validCharsOnly = /^[a-z0-9-]*$/.test(slug);

        // Must not start with a hyphen (empty string is allowed)
        const doesNotStartWithHyphen = !slug.startsWith('-');

        // Must not end with a hyphen (empty string is allowed)
        const doesNotEndWithHyphen = !slug.endsWith('-');

        // Must be at most 200 characters
        const withinMaxLength = slug.length <= 200;

        return (
          validCharsOnly &&
          doesNotStartWithHyphen &&
          doesNotEndWithHyphen &&
          withinMaxLength
        );
      }),
    );
  });

  /**
   * Property 2: Slug Idempotence
   *
   * Applying generateSlug twice must produce the same result as applying it once.
   * generateSlug(generateSlug(s)) === generateSlug(s) for all strings s.
   *
   * Validates: Requirements 14.2
   */
  it('Property 2: generateSlug is idempotent — applying it twice yields the same result', () => {
    fc.assert(
      fc.property(fc.string(), (input) => {
        const once = generateSlug(input);
        const twice = generateSlug(once);
        return once === twice;
      }),
    );
  });
});
