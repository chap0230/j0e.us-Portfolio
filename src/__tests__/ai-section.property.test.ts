// Validates: Requirements 3.2, 3.3, 3.4
// Property 7: AI Section Filtering and Recency

import { describe, it } from 'vitest';
import * as fc from 'fast-check';

import { EXCERPT_MAX_LENGTH } from '../lib/excerpt';
import { AI_SECTION_LIMIT, selectAIRecent } from '../lib/feed';
import type { Post, PostCategory, PostStatus } from '../types/index';

/**
 * Property-based tests for the AI Exploration homepage section contract.
 *
 * The AI section is a derived view over an arbitrary collection of posts:
 *
 *   selectAIRecent(posts, now, limit = 3)
 *
 * SHALL return only posts with category `AI`, status `published`, and
 * `publishedAt <= now`, sorted descending by `publishedAt`, capped at
 * `limit`. When no such posts exist the result SHALL be empty.
 *
 * Validates: Requirements 3.2, 3.3, 3.4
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
 * ISO-8601 timestamp arbitrary, constrained to a fixed-width range so that
 * lexicographic comparison against `now.toISOString()` is meaningful for all
 * generated values.
 */
const isoTimestampArb = fc
  .date({
    min: new Date('1970-01-01T00:00:00.000Z'),
    max: new Date('2100-01-01T00:00:00.000Z'),
    noInvalidDate: true,
  })
  .map((d) => d.toISOString());

/**
 * Single Post arbitrary. Categories and statuses are weighted so that AI
 * posts and published posts appear with non-trivial frequency: a uniform
 * pick across 4 categories × 3 statuses × `publishedAt | null` would leave
 * AI-published-non-null posts in roughly 1/24 of generated items, which
 * makes Property 7's "non-empty AI" branch under-exercised.
 *
 * The keys (PK/SK/GSI1PK/GSI1SK) are populated so the generated values are
 * structurally valid Posts, but the contract only reads category, status,
 * publishedAt, and id.
 */
const postArb: fc.Arbitrary<Post> = fc
  .record({
    id: fc.uuid(),
    title: fc.string({ maxLength: 200 }),
    body: fc.string({ maxLength: 1000 }),
    category: fc.constantFrom(...POST_CATEGORIES),
    status: fc.constantFrom(...POST_STATUSES),
    publishedAt: fc.oneof(
      { weight: 4, arbitrary: isoTimestampArb },
      { weight: 1, arbitrary: fc.constant(null) },
    ),
    createdAt: isoTimestampArb,
    updatedAt: isoTimestampArb,
  })
  .map((fields): Post => ({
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
    scheduledPublishAt: null,
    createdAt: fields.createdAt,
    updatedAt: fields.updatedAt,
    featuredImageUrl: null,
    seriesId: null,
    seriesSlug: null,
    seriesOrder: null,
  }));

/**
 * Up to 50 posts per case keeps each property run fast while still
 * exercising collections larger than the 3-post AI section limit.
 */
const postsArb = fc.array(postArb, { maxLength: 50 });

// ---------------------------------------------------------------------------
// Property 7 — AI Section Filtering and Recency
// ---------------------------------------------------------------------------

describe('AI Exploration section contract — property tests', () => {
  /**
   * Property 7: AI Section Filtering and Recency
   *
   * For any collection of posts and any `now`:
   *   - Every returned post has `category === 'AI'`.
   *   - Every returned post has `status === 'published'` and
   *     `publishedAt !== null` and `publishedAt <= now`.
   *   - The result length is at most {@link AI_SECTION_LIMIT} (= 3).
   *   - When no AI post is visible at `now`, the result is empty (Req 3.3).
   *   - When at least one AI post is visible at `now`, the result is
   *     exactly the top-N visible AI posts ordered by `publishedAt`
   *     descending (Reqs 3.2, 3.4).
   *
   * Validates: Requirements 3.2, 3.3, 3.4
   */
  it('Property 7: result is exactly the top-3 most recent visible AI posts (or empty)', () => {
    fc.assert(
      fc.property(postsArb, isoTimestampArb, (posts, nowIso) => {
        const now = new Date(nowIso);
        const result = selectAIRecent(posts, now);
        const nowAt = now.toISOString();

        // (a) Length bound — Req 3.2.
        if (result.length > AI_SECTION_LIMIT) return false;

        // (b) Per-item filter invariants — Req 3.2 (category) and the
        //     visibility rule inherited from the public Feed contract.
        for (const post of result) {
          if (post.category !== 'AI') return false;
          if (post.status !== 'published') return false;
          if (post.publishedAt === null) return false;
          if (post.publishedAt > nowAt) return false;
        }

        // (c) Ordering — non-strictly descending by publishedAt — Req 3.2.
        for (let i = 1; i < result.length; i += 1) {
          const prev = result[i - 1]!.publishedAt as string;
          const curr = result[i]!.publishedAt as string;
          if (prev < curr) return false;
        }

        // Compute the set of visible AI posts in the input.
        const visibleAi = posts.filter(
          (p) =>
            p.category === 'AI' &&
            p.status === 'published' &&
            p.publishedAt !== null &&
            p.publishedAt <= nowAt,
        );

        // (d) Empty branch — Req 3.3.
        if (visibleAi.length === 0) {
          return result.length === 0;
        }

        // (e) Non-empty branch — Reqs 3.2, 3.4. The result must equal the
        //     top-N visible AI posts by publishedAt descending. Compare by
        //     publishedAt and by membership in the visible-AI set; we do
        //     not commit to the public contract specifying the tie-breaker
        //     for posts sharing a publishedAt, so we verify:
        //       - result length is min(visibleAi.length, LIMIT)
        //       - every result item is in the visible-AI set
        //       - no visible-AI post not in the result has a publishedAt
        //         strictly greater than any result item (i.e. nothing more
        //         recent was skipped)
        const expectedLength = Math.min(visibleAi.length, AI_SECTION_LIMIT);
        if (result.length !== expectedLength) return false;

        const resultIds = new Set(result.map((p) => p.id));
        for (const post of result) {
          if (!visibleAi.some((v) => v.id === post.id)) return false;
        }

        const minResultPublishedAt = result.reduce<string>(
          (acc, p) =>
            (p.publishedAt as string) < acc ? (p.publishedAt as string) : acc,
          result[0]!.publishedAt as string,
        );
        for (const post of visibleAi) {
          if (resultIds.has(post.id)) continue;
          // Any skipped visible-AI post must be no more recent than the
          // oldest item we kept.
          if ((post.publishedAt as string) > minResultPublishedAt) {
            return false;
          }
        }

        return true;
      }),
    );
  });
});
