// Validates: Requirements 14.4
// Property 3: Slug Immutability After Publish
//
// For any published post, updating the title without an explicit slug override
// SHALL NOT change the stored slug.

import { describe, it, expect, vi } from 'vitest';
import * as fc from 'fast-check';
import {
  GetCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';

import { createRepository } from '../lib/repository';
import type { Post, PostCategory } from '../types/index';

// ---------------------------------------------------------------------------
// Stub DocumentClient
// ---------------------------------------------------------------------------

type AnyCommand = GetCommand | TransactWriteCommand;

interface SendCall {
  command: AnyCommand;
}

/**
 * Creates a minimal stub that satisfies the surface used by `updatePost`:
 *   - `GetCommand` returns the supplied existing Post.
 *   - `TransactWriteCommand` resolves with an empty success response.
 *
 * No real DynamoDB calls are made.
 */
function makeStubClient(existing: Post) {
  const calls: SendCall[] = [];
  return {
    calls,
    send: vi.fn(async (command: AnyCommand) => {
      calls.push({ command });
      if (command instanceof GetCommand) {
        return { Item: existing };
      }
      return {};
    }),
  };
}

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

const POST_CATEGORIES: readonly PostCategory[] = [
  'AI',
  'Cloud',
  'Projects',
  'General',
];

/**
 * An arbitrary that produces an already-published Post fixture. The keys are
 * derived from the generated id/slug so the fixture is internally consistent
 * (PK/SK match `id`, slug is non-empty, status='published', publishedAt set).
 */
const publishedPostArb: fc.Arbitrary<Post> = fc
  .record({
    id: fc.uuid(),
    title: fc.string({ minLength: 1, maxLength: 200 }),
    // Slug constrained to the [a-z0-9-] alphabet without leading/trailing
    // hyphens so it round-trips through the repository's slug-immutability
    // check unchanged.
    slug: fc
      .stringMatching(/^[a-z0-9](?:[a-z0-9-]{0,198}[a-z0-9])?$/)
      .filter((s) => s.length > 0 && s.length <= 200),
    body: fc.string({ minLength: 1, maxLength: 1000 }),
    category: fc.constantFrom(...POST_CATEGORIES),
    createdAt: fc.constant('2024-01-01T00:00:00.000Z'),
    publishedAt: fc.constant('2024-02-01T00:00:00.000Z'),
  })
  .map(
    ({
      id,
      title,
      slug,
      body,
      category,
      createdAt,
      publishedAt,
    }): Post => ({
      PK: `POST#${id}`,
      SK: `POST#${id}`,
      GSI1PK: 'POST#all',
      GSI1SK: publishedAt,
      id,
      entityType: 'POST',
      title,
      slug,
      body,
      excerpt: body.slice(0, 200),
      category,
      status: 'published',
      publishedAt,
      createdAt,
      updatedAt: createdAt,
      featuredImageUrl: null,
      scheduledPublishAt: null,
      seriesId: null,
      seriesSlug: null,
      seriesOrder: null,
    }),
  );

/**
 * Arbitrary new title — non-empty string up to the 200-char limit enforced
 * by validatePost.
 */
const newTitleArb = fc.string({ minLength: 1, maxLength: 200 });

// ---------------------------------------------------------------------------
// Property test
// ---------------------------------------------------------------------------

describe('repository.updatePost — property tests', () => {
  /**
   * Property 3: Slug Immutability After Publish
   *
   * For any published Post and any arbitrary new title, calling
   * `updatePost(id, { title: newTitle })` (with no explicit slug override)
   * SHALL return a Post whose `slug` equals the original Post's `slug`.
   *
   * Validates: Requirements 14.4
   */
  it('Property 3: title updates on published posts never change the stored slug', async () => {
    await fc.assert(
      fc.asyncProperty(
        publishedPostArb,
        newTitleArb,
        async (existing, newTitle) => {
          const stub = makeStubClient(existing);
          const repo = createRepository({
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            client: stub as any,
            tableName: 'example-content-test',
          });

          const updated = await repo.updatePost(existing.id, {
            title: newTitle,
          });

          expect(updated.slug).toBe(existing.slug);
        },
      ),
    );
  });
});
