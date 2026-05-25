import { describe, it } from 'vitest';
import * as fc from 'fast-check';

import { computeExcerpt, EXCERPT_MAX_LENGTH } from '../lib/excerpt';
import {
  FEED_PAGE_SIZE,
  filterAndSortPostsForFeed,
  paginatePostsForFeed,
} from '../lib/feed';
import type { Post, PostCategory, PostStatus } from '../types/index';

/**
 * Property-based tests for the public Feed contract.
 *
 * Validates: Requirements 8.1, 8.2, 8.5
 */

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

const POST_CATEGORIES: readonly PostCategory[] = [
  'AI',
  'Cloud',
  'Projects',
  'General',
];
const POST_STATUSES: readonly PostStatus[] = [
  'draft',
  'published',
  'unpublished',
];

/**
 * ISO-8601 timestamp arbitrary, constrained to a reasonable range so that the
 * lexicographic comparison `publishedAt <= now.toISOString()` is meaningful
 * across all generated values (all values share the same fixed-width
 * `YYYY-MM-DDTHH:mm:ss.sssZ` format).
 */
const isoTimestampArb = fc
  .date({
    min: new Date('1970-01-01T00:00:00.000Z'),
    max: new Date('2100-01-01T00:00:00.000Z'),
    noInvalidDate: true,
  })
  .map((d) => d.toISOString());

/**
 * Generates a single Post with intelligently-constrained fields. The keys
 * (PK/SK/GSI1PK/GSI1SK) are populated but only the domain fields the Feed
 * contract reads (status, publishedAt, id) actually drive the assertions.
 */
const postArb: fc.Arbitrary<Post> = fc.record({
  id: fc.uuid(),
  title: fc.string({ maxLength: 200 }),
  body: fc.string({ maxLength: 1000 }),
  category: fc.constantFrom(...POST_CATEGORIES),
  status: fc.constantFrom(...POST_STATUSES),
  publishedAt: fc.oneof(isoTimestampArb, fc.constant(null)),
  createdAt: isoTimestampArb,
  updatedAt: isoTimestampArb,
  featuredImageUrl: fc.constant(null) as fc.Arbitrary<string | null>,
}).map((fields) => {
  const post: Post = {
    PK: `POST#${fields.id}`,
    SK: `POST#${fields.id}`,
    GSI1PK:
      fields.status === 'published'
        ? `POST#published#${fields.category}`
        : 'POST#all',
    GSI1SK: fields.publishedAt ?? fields.createdAt,
    id: fields.id,
    entityType: 'POST',
    title: fields.title,
    slug: fields.id,
    body: fields.body,
    excerpt: fields.body.slice(0, EXCERPT_MAX_LENGTH),
    category: fields.category,
    status: fields.status,
    publishedAt: fields.publishedAt,
    createdAt: fields.createdAt,
    updatedAt: fields.updatedAt,
    featuredImageUrl: fields.featuredImageUrl,
    scheduledPublishAt: null,
    seriesId: null,
    seriesSlug: null,
    seriesOrder: null,
  };
  return post;
});

/**
 * Up to 50 posts per case keeps each property run fast while still exercising
 * a meaningful collection size.
 */
const postsArb = fc.array(postArb, { maxLength: 50 });

// ---------------------------------------------------------------------------
// Property 4 — Feed Filtering and Ordering
// ---------------------------------------------------------------------------

describe('Feed contract — property tests', () => {
  /**
   * Property 4: Feed Filtering and Ordering
   *
   * For any collection of posts and any `now`, the result of
   * `filterAndSortPostsForFeed` contains:
   *   - only posts with `status === 'published'`
   *   - only posts with `publishedAt !== null`
   *   - only posts with `publishedAt <= now.toISOString()`
   * and is ordered by `publishedAt` descending (non-strictly, ties allowed).
   *
   * Validates: Requirements 8.1
   */
  it('Property 4: result contains only visible published posts ordered by publishedAt descending', () => {
    fc.assert(
      fc.property(postsArb, isoTimestampArb, (posts, nowIso) => {
        const now = new Date(nowIso);
        const result = filterAndSortPostsForFeed(posts, now);
        const nowAt = now.toISOString();

        // Filter invariants
        for (const post of result) {
          if (post.status !== 'published') return false;
          if (post.publishedAt === null) return false;
          if (post.publishedAt > nowAt) return false;
        }

        // Ordering invariant — non-strictly descending by publishedAt
        for (let i = 1; i < result.length; i += 1) {
          const prev = result[i - 1]!.publishedAt as string;
          const curr = result[i]!.publishedAt as string;
          if (prev < curr) return false;
        }

        // Completeness — every visible post in the input appears in the output
        const expectedIds = new Set(
          posts
            .filter(
              (p) =>
                p.status === 'published' &&
                p.publishedAt !== null &&
                p.publishedAt <= nowAt,
            )
            .map((p) => p.id),
        );
        const actualIds = new Set(result.map((p) => p.id));
        if (expectedIds.size !== actualIds.size) return false;
        for (const id of expectedIds) {
          if (!actualIds.has(id)) return false;
        }

        return true;
      }),
    );
  });

  // -------------------------------------------------------------------------
  // Property 5 — Post Excerpt Generation
  // -------------------------------------------------------------------------

  /**
   * Property 5: Post Excerpt Generation
   *
   * For any body string `body`:
   *   - `computeExcerpt(body).length <= 200`
   *   - `computeExcerpt(body)` is a prefix of `body` (no characters added,
   *     reordered, or replaced)
   *   - The result is well-formed UTF-16: no orphan high or low surrogates
   *     (audit 1.4 — naive `body.slice(0, 200)` could split surrogate pairs)
   *
   * Validates: Requirements 8.2
   */
  it('Property 5: excerpt is a well-formed UTF-16 prefix at most 200 chars', () => {
    fc.assert(
      fc.property(fc.string(), (body) => {
        const excerpt = computeExcerpt(body);
        if (excerpt.length > EXCERPT_MAX_LENGTH) return false;
        if (!body.startsWith(excerpt)) return false;

        // Reject orphan surrogates. `String.prototype.slice` can produce
        // these when the cut lands inside a surrogate pair; the new
        // grapheme-aware truncate must not.
        for (let i = 0; i < excerpt.length; i += 1) {
          const code = excerpt.charCodeAt(i);
          const isHigh = code >= 0xd800 && code <= 0xdbff;
          const isLow = code >= 0xdc00 && code <= 0xdfff;
          if (isHigh) {
            const next = excerpt.charCodeAt(i + 1);
            if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
            i += 1;
          } else if (isLow) {
            return false;
          }
        }

        return true;
      }),
    );
  });

  // -------------------------------------------------------------------------
  // Property 6 — Feed Pagination Completeness
  // -------------------------------------------------------------------------

  /**
   * Property 6: Feed Pagination Completeness
   *
   * Paginating an arbitrary list of posts with `limit = 10` yields pages
   * such that:
   *   - Each page contains at most 10 items
   *   - Concatenating all pages in order reproduces the input exactly
   *     (no duplicates, no omissions)
   *   - The number of pages is `ceil(posts.length / 10)`
   *
   * Validates: Requirements 8.5
   */
  it('Property 6: paginating with limit=10 yields complete, non-overlapping pages of ≤10 items', () => {
    fc.assert(
      fc.property(postsArb, (posts) => {
        const pages = paginatePostsForFeed(posts, FEED_PAGE_SIZE);

        // Each page is at most FEED_PAGE_SIZE items
        for (const page of pages) {
          if (page.length > FEED_PAGE_SIZE) return false;
        }

        // Page count is ceil(posts.length / FEED_PAGE_SIZE)
        const expectedPageCount =
          posts.length === 0 ? 0 : Math.ceil(posts.length / FEED_PAGE_SIZE);
        if (pages.length !== expectedPageCount) return false;

        // Concatenation equals the input exactly (same ids, same order)
        const flattened = pages.flat();
        if (flattened.length !== posts.length) return false;
        for (let i = 0; i < posts.length; i += 1) {
          if (flattened[i]!.id !== posts[i]!.id) return false;
        }

        return true;
      }),
    );
  });
});
