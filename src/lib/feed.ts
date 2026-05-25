/**
 * Pure helpers describing the public Feed contract: filtering, ordering, and
 * pagination of {@link Post} entries.
 *
 * The DynamoDB GSI1 design (see design.md "Access Patterns") is what actually
 * performs filtering and ordering at query time. This module captures the
 * same contract as plain in-memory functions so we can:
 *
 *   1. Property-test the contract independently of DynamoDB
 *      (see src/__tests__/feed.property.test.ts).
 *   2. Reuse the same logic in the Next.js client (e.g. when the homepage
 *      AI section receives more candidates than it needs and trims locally).
 *   3. Have a single source of truth for the rules in Requirement 8.1, 8.2,
 *      and 8.5.
 *
 * Framework-agnostic — no Node.js or DOM imports.
 *
 * Requirements: 8.1, 8.2, 8.5
 */

import type { Post } from '../types/index';

/**
 * Default page size for the public Feed (Requirement 8.5).
 */
export const FEED_PAGE_SIZE = 10;

/**
 * Default number of posts shown in the homepage AI Exploration section
 * (Requirement 3.2).
 */
export const AI_SECTION_LIMIT = 3;

/**
 * Returns the subset of `posts` that are visible in the public Feed at the
 * instant `now`, ordered by `publishedAt` descending.
 *
 * A post is visible iff:
 *   - `status === 'published'`, AND
 *   - `publishedAt` is non-null, AND
 *   - `publishedAt <= now` (ISO 8601 lexicographic comparison)
 *
 * Ordering: descending by `publishedAt`. Ties are broken by `id` ascending
 * for a deterministic order; the public contract only requires `publishedAt`
 * descending, so callers must not rely on the tie-breaking rule.
 *
 * Pure: does not mutate the input array.
 *
 * Requirements: 8.1
 */
export function filterAndSortPostsForFeed(
  posts: readonly Post[],
  now: Date,
): Post[] {
  const nowIso = now.toISOString();

  const visible = posts.filter((post) => {
    if (post.status !== 'published') return false;
    if (post.publishedAt === null) return false;
    return post.publishedAt <= nowIso;
  });

  // Copy before sorting — Array.prototype.sort mutates in place.
  return [...visible].sort((a, b) => {
    // publishedAt is non-null on every visible post (filter above).
    const aAt = a.publishedAt as string;
    const bAt = b.publishedAt as string;
    if (aAt > bAt) return -1;
    if (aAt < bAt) return 1;
    // Stable tie-breaker: id ascending. Keeps the result deterministic
    // without committing to a public ordering for tied timestamps.
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  });
}

/**
 * Splits `posts` into pages of size `limit` (default {@link FEED_PAGE_SIZE}).
 *
 * Properties (validated by Property 6 in feed.property.test.ts):
 *   - Each page contains at most `limit` items.
 *   - Concatenating all pages reproduces `posts` exactly (no duplicates,
 *     no omissions, original order preserved).
 *   - Empty input → empty array of pages.
 *
 * Requirements: 8.5
 */
export function paginatePostsForFeed(
  posts: readonly Post[],
  limit: number = FEED_PAGE_SIZE,
): Post[][] {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError(
      `paginatePostsForFeed: limit must be a positive integer (got ${limit})`,
    );
  }

  const pages: Post[][] = [];
  for (let i = 0; i < posts.length; i += limit) {
    pages.push(posts.slice(i, i + limit));
  }
  return pages;
}

/**
 * Returns the posts that should appear in the homepage AI Exploration
 * section: published `AI` posts whose `publishedAt` is on or before `now`,
 * sorted by `publishedAt` descending, capped at `limit` (default
 * {@link AI_SECTION_LIMIT}).
 *
 * A post is selected iff:
 *   - `category === 'AI'`, AND
 *   - `status === 'published'`, AND
 *   - `publishedAt` is non-null, AND
 *   - `publishedAt <= now` (ISO 8601 lexicographic comparison)
 *
 * Ordering: descending by `publishedAt`. Ties are broken by `id` ascending
 * for a deterministic order; the public contract only requires "the three
 * most recent" so callers must not rely on the tie-breaking rule.
 *
 * Returns at most `limit` posts. When no AI posts are visible, returns an
 * empty array (Requirement 3.3).
 *
 * Pure: does not mutate the input array.
 *
 * Requirements: 3.2, 3.3, 3.4
 */
export function selectAIRecent(
  posts: readonly Post[],
  now: Date,
  limit: number = AI_SECTION_LIMIT,
): Post[] {
  if (!Number.isInteger(limit) || limit < 0) {
    throw new RangeError(
      `selectAIRecent: limit must be a non-negative integer (got ${limit})`,
    );
  }

  // Reuse the Feed contract for the published/visible-by-now filter and the
  // descending-by-publishedAt ordering, then narrow to AI and slice.
  const visible = filterAndSortPostsForFeed(posts, now);
  const aiOnly = visible.filter((post) => post.category === 'AI');
  return aiOnly.slice(0, limit);
}
