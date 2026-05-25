/**
 * Pure helper for generating a Post excerpt — at most 200 UTF-16 code units
 * of the post body, truncated on a grapheme cluster boundary so we never
 * split surrogate pairs, ZWJ sequences, or combining-mark sequences in half.
 *
 * Used by:
 *   - The Lambda write handler (computed on every Post create/update; see
 *     task 7.2)
 *   - Property tests in src/__tests__/feed.property.test.ts
 *   - The Next.js Feed and Post detail pages (when an excerpt is needed
 *     client-side without a fresh server fetch)
 *
 * This is framework-agnostic — no Node.js or DOM imports — so it can be
 * used in both Lambda handlers and the browser.
 *
 * Audit reference: 1.4 — `body.slice(0, 200)` previously split surrogate
 * pairs and graphemes, producing malformed UTF-16 in the excerpt.
 *
 * Requirements: 8.2
 */

/**
 * Maximum length of a Post excerpt, in JavaScript string indexing units
 * (UTF-16 code units). Requirement 8.2.
 */
export const EXCERPT_MAX_LENGTH = 200;

/**
 * Returns a leading slice of `body` that is at most {@link EXCERPT_MAX_LENGTH}
 * UTF-16 code units long AND ends on a grapheme cluster boundary so the
 * result is always well-formed UTF-16 (no orphan surrogates, no split ZWJ
 * sequences, no split combining marks).
 *
 * Strategy:
 *   1. When `Intl.Segmenter` is available (Node 16+, all evergreen browsers),
 *      iterate grapheme segments and accumulate them until adding the next
 *      segment would push the running length past the limit.
 *   2. Otherwise, fall back to `body.slice(0, EXCERPT_MAX_LENGTH)` and trim
 *      a trailing high-surrogate (0xD800–0xDBFF) so we at least never emit
 *      an orphan surrogate pair.
 *
 * When `body` is shorter than the limit, returns `body` unchanged.
 */
export function computeExcerpt(body: string): string {
  if (body.length <= EXCERPT_MAX_LENGTH) return body;

  const SegmenterCtor = (
    globalThis as { Intl?: { Segmenter?: typeof Intl.Segmenter } }
  ).Intl?.Segmenter;

  if (typeof SegmenterCtor === 'function') {
    const segmenter = new SegmenterCtor(undefined, { granularity: 'grapheme' });
    let result = '';
    for (const { segment } of segmenter.segment(body)) {
      if (result.length + segment.length > EXCERPT_MAX_LENGTH) break;
      result += segment;
    }
    return result;
  }

  // Fallback: trim a trailing orphan high surrogate so the result is at
  // least well-formed UTF-16, even if it splits a ZWJ sequence.
  let cut = body.slice(0, EXCERPT_MAX_LENGTH);
  if (cut.length > 0) {
    const lastCode = cut.charCodeAt(cut.length - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
      cut = cut.slice(0, -1);
    }
  }
  return cut;
}
