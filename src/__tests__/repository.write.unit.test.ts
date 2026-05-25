import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  GetCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';

import { createRepository } from '../lib/repository';
import {
  MultiConditionalCheckError,
  NotFoundError,
  SlugConflictError,
  ValidationError,
} from '../lib/errors';
import type {
  Post,
  Project,
  Publication,
  SkillGroup,
  Talk,
} from '../types';

/**
 * Unit tests for the DynamoDB repository write layer.
 *
 * These tests inject a stub DocumentClient and assert that the right
 * commands and key shapes are issued for each write path. They also cover
 * slug uniqueness enforcement (TransactWriteItems with
 * `attribute_not_exists(PK)`), slug immutability after publish, excerpt
 * computation, and round-trips for projects/publications/talks/skill groups.
 *
 * Validates Requirements: 9.6, 9.7, 9.8, 9.10, 9.12, 9.13, 14.1, 14.4
 */

type AnyCommand =
  | GetCommand
  | TransactWriteCommand;

interface SendCall {
  command: AnyCommand;
}

function makeStubClient(handler: (call: SendCall) => unknown) {
  const calls: SendCall[] = [];
  return {
    calls,
    send: vi.fn(async (command: AnyCommand) => {
      const call: SendCall = { command };
      calls.push(call);
      return handler(call);
    }),
  };
}

const TABLE = 'example-content-test';

function postFixture(overrides: Partial<Post> = {}): Post {
  const base: Post = {
    PK: 'POST#existing-id',
    SK: 'POST#existing-id',
    GSI1PK: 'POST#all',
    GSI1SK: '2024-01-01T00:00:00.000Z',
    id: 'existing-id',
    entityType: 'POST',
    title: 'Existing Title',
    slug: 'existing-title',
    body: 'Existing body content.',
    excerpt: 'Existing body content.',
    category: 'Cloud',
    status: 'draft',
    publishedAt: null,
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
    featuredImageUrl: null,
    scheduledPublishAt: null,
    seriesId: null,
    seriesSlug: null,
    seriesOrder: null,
  };
  return { ...base, ...overrides };
}

// ---------------------------------------------------------------------------
// createPost
// ---------------------------------------------------------------------------

describe('repository.createPost', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('writes only the post item for a draft (slug not reserved until publish — audit 1.1)', async () => {
    const stub = makeStubClient(() => ({}));

    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const created = await repo.createPost({
      title: 'Hello World',
      body: 'Welcome to my new blog post about cloud architecture.',
      category: 'Cloud',
      status: 'draft',
    });

    expect(created.id).toBeDefined();
    expect(created.slug).toBe('hello-world');
    expect(created.entityType).toBe('POST');
    expect(created.GSI1PK).toBe('POST#all');
    expect(created.publishedAt).toBeNull();

    // One TransactWriteCommand was sent.
    const transactCalls = stub.calls.filter(
      (c) => c.command instanceof TransactWriteCommand,
    );
    expect(transactCalls.length).toBe(1);

    const input = (transactCalls[0]!.command as TransactWriteCommand).input;
    const items = input.TransactItems ?? [];
    // Only the canonical post row — the SLUG lookup is deferred to
    // publish time (audit 1.1/1.2).
    expect(items.length).toBe(1);

    const postPut = items[0]!.Put;
    expect(postPut?.TableName).toBe(TABLE);
    expect((postPut?.Item as Post).PK).toBe(`POST#${created.id}`);
    expect((postPut?.Item as Post).SK).toBe(`POST#${created.id}`);

    // Assert no SLUG#... row was written.
    const slugWrites = items.filter(
      (it) =>
        typeof (it.Put?.Item as { PK?: string } | undefined)?.PK === 'string' &&
        (it.Put?.Item as { PK: string }).PK.startsWith('SLUG#'),
    );
    expect(slugWrites.length).toBe(0);
  });

  it('writes the post and SLUG lookup item for a published post', async () => {
    const stub = makeStubClient(() => ({}));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const created = await repo.createPost({
      title: 'Live On Day One',
      body: 'Body.',
      category: 'Cloud',
      status: 'published',
    });

    expect(created.publishedAt).not.toBeNull();
    const input = (stub.calls[0]!.command as TransactWriteCommand).input;
    const items = input.TransactItems ?? [];
    // Canonical post + SLUG lookup + 2 published-feed duplicates.
    expect(items.length).toBe(4);

    const slugPut = items.find((it) =>
      (it.Put?.Item as { PK?: string } | undefined)?.PK?.startsWith('SLUG#'),
    )?.Put;
    expect(slugPut?.Item).toMatchObject({
      PK: `SLUG#${created.slug}`,
      SK: `SLUG#${created.slug}`,
      postId: created.id,
      entityType: 'SLUG_LOOKUP',
    });
    expect(slugPut?.ConditionExpression).toBe('attribute_not_exists(PK)');
  });

  it('does not reserve the slug for the unpublished status either (audit 1.1)', async () => {
    const stub = makeStubClient(() => ({}));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    await repo.createPost({
      title: 'Pre-Hidden',
      body: 'Body.',
      category: 'General',
      status: 'unpublished',
    });

    const input = (stub.calls[0]!.command as TransactWriteCommand).input;
    const items = input.TransactItems ?? [];
    expect(items.length).toBe(1);
    const slugWrites = items.filter((it) =>
      (it.Put?.Item as { PK?: string } | undefined)?.PK?.startsWith('SLUG#'),
    );
    expect(slugWrites.length).toBe(0);
  });

  it('allows a second draft to use the same auto-derived slug as an existing draft (audit 1.1)', async () => {
    // No SLUG lookup row exists, so the conditional write that previously
    // tripped a TransactionCanceledException is no longer issued. We assert
    // this by sending the same title twice with no failure injection.
    const stub = makeStubClient(() => ({}));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const first = await repo.createPost({
      title: 'My Draft',
      body: 'A',
      category: 'General',
      status: 'draft',
    });
    const second = await repo.createPost({
      title: 'My Draft',
      body: 'B',
      category: 'General',
      status: 'draft',
    });

    expect(first.slug).toBe('my-draft');
    expect(second.slug).toBe('my-draft');
    expect(first.id).not.toBe(second.id);
  });

  it('uses the supplied slug when provided', async () => {
    const stub = makeStubClient(() => ({}));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const created = await repo.createPost({
      title: 'Some Other Title',
      slug: 'custom-slug',
      body: 'Body content here.',
      category: 'AI',
      status: 'draft',
    });

    expect(created.slug).toBe('custom-slug');
  });

  it('computes excerpt as the first 200 chars of body', async () => {
    const stub = makeStubClient(() => ({}));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const longBody = 'a'.repeat(500);
    const created = await repo.createPost({
      title: 'Excerpt Test',
      body: longBody,
      category: 'General',
      status: 'draft',
    });

    expect(created.excerpt.length).toBe(200);
    expect(created.excerpt).toBe('a'.repeat(200));
  });

  it('preserves short bodies entirely in the excerpt', async () => {
    const stub = makeStubClient(() => ({}));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const shortBody = 'Short.';
    const created = await repo.createPost({
      title: 'Short Body',
      body: shortBody,
      category: 'General',
      status: 'draft',
    });

    expect(created.excerpt).toBe(shortBody);
  });

  it('sets publishedAt when status is published and writes published-feed duplicate rows', async () => {
    const stub = makeStubClient(() => ({}));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const before = Date.now();
    const created = await repo.createPost({
      title: 'Live Post',
      body: 'Now live.',
      category: 'Cloud',
      status: 'published',
    });
    const after = Date.now();

    expect(created.publishedAt).not.toBeNull();
    const publishedAtMs = Date.parse(created.publishedAt as string);
    expect(publishedAtMs).toBeGreaterThanOrEqual(before);
    expect(publishedAtMs).toBeLessThanOrEqual(after);

    const input = (stub.calls[0]!.command as TransactWriteCommand).input;
    const items = input.TransactItems ?? [];
    // Canonical post + slug lookup + 2 duplicates (published-feed + per-category).
    expect(items.length).toBe(4);

    const skValues = items
      .map((it) => (it.Put?.Item as { SK?: string } | undefined)?.SK)
      .filter((v): v is string => typeof v === 'string');
    expect(skValues).toEqual(
      expect.arrayContaining([
        `POST#${created.id}`,
        `PUB#${created.id}`,
        `PUBCAT#Cloud#${created.id}`,
      ]),
    );
  });

  it('throws SlugConflictError when the slug-lookup conditional write fails on publish', async () => {
    // The SLUG row is now only written when the post becomes published
    // (audit 1.1). Use a published create so the conditional write path
    // is exercised.
    const stub = makeStubClient(() => {
      const err = Object.assign(
        new Error('Transaction cancelled, please refer cancellation reasons for specific reasons'),
        {
          name: 'TransactionCanceledException',
          CancellationReasons: [
            { Code: 'None' },
            { Code: 'ConditionalCheckFailed' },
            { Code: 'None' },
            { Code: 'None' },
          ],
        },
      );
      throw err;
    });

    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    await expect(
      repo.createPost({
        title: 'Conflict',
        body: 'Body.',
        category: 'Cloud',
        status: 'published',
      }),
    ).rejects.toBeInstanceOf(SlugConflictError);
  });

  it('rethrows non-conditional transact errors', async () => {
    const stub = makeStubClient(() => {
      throw new Error('boom');
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    await expect(
      repo.createPost({
        title: 'Whatever',
        body: 'Body.',
        category: 'Cloud',
        status: 'draft',
      }),
    ).rejects.toThrow('boom');
  });

  it('surfaces a MultiConditionalCheckError when a TransactionCanceledException trips conditions outside the slug index (audit 1.12)', async () => {
    // Inject a cancellation whose only failed condition is at an index
    // we have no specific mapping for. The repo must not silently swallow
    // this as a generic 500; it should throw MultiConditionalCheckError
    // with the failed indices populated.
    const stub = makeStubClient(() => {
      const err = Object.assign(
        new Error('Transaction cancelled'),
        {
          name: 'TransactionCanceledException',
          CancellationReasons: [
            { Code: 'ConditionalCheckFailed' },
            { Code: 'None' },
            { Code: 'None' },
            { Code: 'None' },
          ],
        },
      );
      throw err;
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    let caught: unknown;
    try {
      await repo.createPost({
        title: 'X',
        body: 'B',
        category: 'Cloud',
        status: 'published',
      });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(MultiConditionalCheckError);
    expect(
      (caught as MultiConditionalCheckError).failedIndices,
    ).toEqual([0]);
  });

  it('rejects when the title slugifies to empty and no explicit slug is given', async () => {
    const stub = makeStubClient(() => ({}));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    await expect(
      repo.createPost({
        title: '!!!',
        body: 'Body.',
        category: 'General',
        status: 'draft',
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

// ---------------------------------------------------------------------------
// updatePost
// ---------------------------------------------------------------------------

describe('repository.updatePost', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('throws NotFoundError when the post does not exist', async () => {
    const stub = makeStubClient(() => ({ Item: undefined }));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    await expect(
      repo.updatePost('missing', { title: 'New Title' }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('updates the canonical post item and recomputes the excerpt on body changes', async () => {
    const existing = postFixture({
      id: 'p1',
      PK: 'POST#p1',
      SK: 'POST#p1',
      slug: 'old-slug',
      body: 'old body',
      excerpt: 'old body',
      status: 'draft',
    });
    const stub = makeStubClient((call) => {
      if (call.command instanceof GetCommand) {
        return { Item: existing };
      }
      return {};
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const newBody = 'b'.repeat(500);
    const updated = await repo.updatePost('p1', { body: newBody });

    expect(updated.body).toBe(newBody);
    expect(updated.excerpt.length).toBe(200);
    expect(updated.excerpt).toBe('b'.repeat(200));
    expect(updated.slug).toBe('old-slug');
    expect(updated.createdAt).toBe(existing.createdAt);
    expect(updated.updatedAt).not.toBe(existing.updatedAt);
  });

  it('rejects slug changes on already-published posts (Requirement 14.4)', async () => {
    const existing = postFixture({
      id: 'p2',
      PK: 'POST#p2',
      SK: 'POST#p2',
      slug: 'locked-slug',
      status: 'published',
      publishedAt: '2024-02-01T00:00:00.000Z',
    });
    const stub = makeStubClient((call) => {
      if (call.command instanceof GetCommand) {
        return { Item: existing };
      }
      return {};
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    // Slug is not part of UpdatePostInput, but the repository must defend
    // against callers that smuggle it through anyway. Cast through unknown
    // to bypass the structural type check.
    const payload = { slug: 'new-slug' } as unknown as Parameters<
      typeof repo.updatePost
    >[1];
    await expect(repo.updatePost('p2', payload)).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it('keeps the slug stable when published posts have title updates (no automatic re-slugging)', async () => {
    const existing = postFixture({
      id: 'p3',
      PK: 'POST#p3',
      SK: 'POST#p3',
      slug: 'original-slug',
      title: 'Original Title',
      status: 'published',
      publishedAt: '2024-02-01T00:00:00.000Z',
    });
    const stub = makeStubClient((call) => {
      if (call.command instanceof GetCommand) {
        return { Item: existing };
      }
      return {};
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const updated = await repo.updatePost('p3', {
      title: 'A Brand New Title',
    });

    expect(updated.title).toBe('A Brand New Title');
    expect(updated.slug).toBe('original-slug');
  });

  it('sets publishedAt the first time a post transitions to published', async () => {
    const existing = postFixture({
      id: 'p4',
      PK: 'POST#p4',
      SK: 'POST#p4',
      status: 'draft',
      publishedAt: null,
    });
    const stub = makeStubClient((call) => {
      if (call.command instanceof GetCommand) {
        return { Item: existing };
      }
      return {};
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const before = Date.now();
    const updated = await repo.updatePost('p4', { status: 'published' });
    const after = Date.now();

    expect(updated.publishedAt).not.toBeNull();
    const ms = Date.parse(updated.publishedAt as string);
    expect(ms).toBeGreaterThanOrEqual(before);
    expect(ms).toBeLessThanOrEqual(after);
  });

  it('writes the SLUG lookup row on draft → published (audit 1.1/1.2)', async () => {
    const existing = postFixture({
      id: 'p4b',
      PK: 'POST#p4b',
      SK: 'POST#p4b',
      slug: 'my-slug',
      status: 'draft',
      publishedAt: null,
    });
    const stub = makeStubClient((call) => {
      if (call.command instanceof GetCommand) return { Item: existing };
      return {};
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    await repo.updatePost('p4b', { status: 'published' });

    const tx = stub.calls.find(
      (c) => c.command instanceof TransactWriteCommand,
    );
    const items =
      (tx!.command as TransactWriteCommand).input.TransactItems ?? [];
    const slugWrite = items.find((it) =>
      (it.Put?.Item as { PK?: string } | undefined)?.PK?.startsWith('SLUG#'),
    );
    expect(slugWrite).toBeDefined();
    expect(slugWrite?.Put?.Item).toMatchObject({
      PK: 'SLUG#my-slug',
      SK: 'SLUG#my-slug',
      postId: 'p4b',
    });
    // Idempotent condition so a republish never trips a spurious conflict.
    expect(slugWrite?.Put?.ConditionExpression).toMatch(/attribute_not_exists/);
  });

  it('clears publishedAt on published → unpublished (audit 1.5/1.7)', async () => {
    const existing = postFixture({
      id: 'p4c',
      PK: 'POST#p4c',
      SK: 'POST#p4c',
      status: 'published',
      publishedAt: '2024-02-01T00:00:00.000Z',
    });
    const stub = makeStubClient((call) => {
      if (call.command instanceof GetCommand) return { Item: existing };
      return {};
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const updated = await repo.updatePost('p4c', { status: 'unpublished' });
    expect(updated.publishedAt).toBeNull();
  });

  it('keeps the SLUG lookup row on published → unpublished (audit 1.5)', async () => {
    const existing = postFixture({
      id: 'p4d',
      PK: 'POST#p4d',
      SK: 'POST#p4d',
      slug: 'reserved-slug',
      status: 'published',
      publishedAt: '2024-02-01T00:00:00.000Z',
    });
    const stub = makeStubClient((call) => {
      if (call.command instanceof GetCommand) return { Item: existing };
      return {};
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    await repo.updatePost('p4d', { status: 'unpublished' });

    const tx = stub.calls.find(
      (c) => c.command instanceof TransactWriteCommand,
    );
    const items =
      (tx!.command as TransactWriteCommand).input.TransactItems ?? [];
    // No Put or Delete on the SLUG row.
    const slugTouches = items.filter((it) => {
      const putKey = (it.Put?.Item as { PK?: string } | undefined)?.PK;
      const delKey = (it.Delete?.Key as { PK?: string } | undefined)?.PK;
      return (
        (putKey && putKey.startsWith('SLUG#')) ||
        (delKey && delKey.startsWith('SLUG#'))
      );
    });
    expect(slugTouches.length).toBe(0);
  });

  it('republishes (unpublished → published) without spurious slug conflict and updates publishedAt to now (audit 1.5/1.7)', async () => {
    // After audit 1.5, an unpublished post still owns its SLUG row. The
    // republish path uses an idempotent condition so the existing row
    // owned by this post does NOT trip a TransactionCanceledException.
    const existing = postFixture({
      id: 'p4e',
      PK: 'POST#p4e',
      SK: 'POST#p4e',
      slug: 'reserved-slug',
      status: 'unpublished',
      publishedAt: null,
    });
    const stub = makeStubClient((call) => {
      if (call.command instanceof GetCommand) return { Item: existing };
      return {};
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const before = Date.now();
    const updated = await repo.updatePost('p4e', { status: 'published' });
    const after = Date.now();

    expect(updated.status).toBe('published');
    expect(updated.publishedAt).not.toBeNull();
    const ms = Date.parse(updated.publishedAt as string);
    expect(ms).toBeGreaterThanOrEqual(before);
    expect(ms).toBeLessThanOrEqual(after);

    const tx = stub.calls.find(
      (c) => c.command instanceof TransactWriteCommand,
    );
    const items =
      (tx!.command as TransactWriteCommand).input.TransactItems ?? [];
    const slugWrite = items.find((it) =>
      (it.Put?.Item as { PK?: string } | undefined)?.PK?.startsWith('SLUG#'),
    );
    expect(slugWrite).toBeDefined();
    // Idempotent condition: succeeds when no SLUG row exists OR the
    // existing one is owned by this same post.
    expect(slugWrite?.Put?.ConditionExpression).toMatch(/postId/);
  });

  it('allows slug change on a draft post (audit 1.3)', async () => {
    const existing = postFixture({
      id: 'p4f',
      PK: 'POST#p4f',
      SK: 'POST#p4f',
      slug: 'old-draft-slug',
      status: 'draft',
      publishedAt: null,
    });
    const stub = makeStubClient((call) => {
      if (call.command instanceof GetCommand) return { Item: existing };
      return {};
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const updated = await repo.updatePost('p4f', { slug: 'new-draft-slug' });
    expect(updated.slug).toBe('new-draft-slug');

    // The transaction must include a SLUG Put for the new slug (uniqueness
    // gate). It may also include a defensive Delete on the old slug.
    const tx = stub.calls.find(
      (c) => c.command instanceof TransactWriteCommand,
    );
    const items =
      (tx!.command as TransactWriteCommand).input.TransactItems ?? [];
    const newSlugPut = items.find(
      (it) =>
        (it.Put?.Item as { PK?: string } | undefined)?.PK ===
        'SLUG#new-draft-slug',
    );
    expect(newSlugPut?.Put?.ConditionExpression).toBe(
      'attribute_not_exists(PK)',
    );
  });

  it('rejects slug change on an unpublished post that was previously published (audit 1.3)', async () => {
    const existing = postFixture({
      id: 'p4g',
      PK: 'POST#p4g',
      SK: 'POST#p4g',
      slug: 'locked-slug',
      status: 'unpublished',
      publishedAt: '2024-02-01T00:00:00.000Z',
    });
    const stub = makeStubClient((call) => {
      if (call.command instanceof GetCommand) return { Item: existing };
      return {};
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    await expect(
      repo.updatePost('p4g', { slug: 'attempted-change' }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

// ---------------------------------------------------------------------------
// deletePost
// ---------------------------------------------------------------------------

describe('repository.deletePost', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('throws NotFoundError when the post does not exist', async () => {
    const stub = makeStubClient(() => ({ Item: undefined }));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    await expect(repo.deletePost('missing')).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('issues both post and slug-lookup deletes in a single transaction', async () => {
    const existing = postFixture({
      id: 'p5',
      PK: 'POST#p5',
      SK: 'POST#p5',
      slug: 'goodbye',
      status: 'draft',
    });
    const stub = makeStubClient((call) => {
      if (call.command instanceof GetCommand) return { Item: existing };
      return {};
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    await repo.deletePost('p5');

    const transactCall = stub.calls.find(
      (c) => c.command instanceof TransactWriteCommand,
    );
    expect(transactCall).toBeDefined();
    const items =
      (transactCall!.command as TransactWriteCommand).input.TransactItems ?? [];
    expect(items.length).toBe(2);
    const keys = items.map((it) => it.Delete?.Key);
    expect(keys).toEqual(
      expect.arrayContaining([
        { PK: 'POST#p5', SK: 'POST#p5' },
        { PK: 'SLUG#goodbye', SK: 'SLUG#goodbye' },
      ]),
    );
  });

  it('also deletes published-feed duplicates for published posts', async () => {
    const existing = postFixture({
      id: 'p6',
      PK: 'POST#p6',
      SK: 'POST#p6',
      slug: 'live-bye',
      status: 'published',
      category: 'AI',
      publishedAt: '2024-02-02T00:00:00.000Z',
    });
    const stub = makeStubClient((call) => {
      if (call.command instanceof GetCommand) return { Item: existing };
      return {};
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    await repo.deletePost('p6');

    const transactCall = stub.calls.find(
      (c) => c.command instanceof TransactWriteCommand,
    );
    const items =
      (transactCall!.command as TransactWriteCommand).input.TransactItems ?? [];
    expect(items.length).toBe(4);
    const sks = items
      .map((it) => it.Delete?.Key as { SK?: string } | undefined)
      .map((k) => k?.SK);
    expect(sks).toEqual(
      expect.arrayContaining([
        'POST#p6',
        'PUB#p6',
        'PUBCAT#AI#p6',
      ]),
    );
  });
});

// ---------------------------------------------------------------------------
// Project round-trip
// ---------------------------------------------------------------------------

describe('repository project writes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('createProject writes a project item with PROJECT#all GSI keys', async () => {
    const stub = makeStubClient(() => ({}));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const created = await repo.createProject({
      title: 'My Project',
      description: 'A neat thing.',
      techStack: ['TypeScript', 'AWS'],
      githubUrl: 'https://github.com/example/project',
    });

    expect(created.id).toBeDefined();
    expect(created.GSI1PK).toBe('PROJECT#all');
    expect(created.GSI1SK).toBe(created.createdAt);
    expect(created.entityType).toBe('PROJECT');
    expect(created.PK).toBe(`PROJECT#${created.id}`);
    expect(created.SK).toBe(`PROJECT#${created.id}`);
  });

  it('updateProject merges fields and bumps updatedAt', async () => {
    const now = '2024-01-01T00:00:00.000Z';
    const existing: Project = {
      PK: 'PROJECT#prj1',
      SK: 'PROJECT#prj1',
      GSI1PK: 'PROJECT#all',
      GSI1SK: now,
      id: 'prj1',
      entityType: 'PROJECT',
      title: 'Old Title',
      description: 'Old description.',
      techStack: ['Old'],
      githubUrl: 'https://github.com/example/old',
      liveDemoUrl: null,
      createdAt: now,
      updatedAt: now,
    };
    const stub = makeStubClient((call) => {
      if (call.command instanceof GetCommand) return { Item: existing };
      return {};
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const updated = await repo.updateProject('prj1', {
      title: 'New Title',
    });

    expect(updated.title).toBe('New Title');
    expect(updated.description).toBe('Old description.');
    expect(updated.updatedAt).not.toBe(now);
    expect(updated.createdAt).toBe(now);
  });

  it('updateProject throws NotFoundError for unknown ids', async () => {
    const stub = makeStubClient(() => ({ Item: undefined }));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    await expect(
      repo.updateProject('missing', { title: 'X' }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('deleteProject issues a Delete TransactWrite on the project key', async () => {
    const stub = makeStubClient(() => ({}));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    await repo.deleteProject('prj-del');

    const tx = stub.calls.find(
      (c) => c.command instanceof TransactWriteCommand,
    );
    const items =
      (tx!.command as TransactWriteCommand).input.TransactItems ?? [];
    expect(items.length).toBe(1);
    expect(items[0]!.Delete?.Key).toEqual({
      PK: 'PROJECT#prj-del',
      SK: 'PROJECT#prj-del',
    });
  });
});

// ---------------------------------------------------------------------------
// Publication round-trip
// ---------------------------------------------------------------------------

describe('repository publication writes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('createPublication writes a publication with PUBLICATION#all and date sort key', async () => {
    const stub = makeStubClient(() => ({}));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const created = await repo.createPublication({
      title: 'Some Paper',
      venue: 'Conference X',
      publishedDate: '2024-05-01',
      externalUrl: 'https://example.com/paper',
    });

    expect(created.GSI1PK).toBe('PUBLICATION#all');
    expect(created.GSI1SK).toBe('2024-05-01');
    expect(created.entityType).toBe('PUBLICATION');
  });

  it('updatePublication updates the date sort key when publishedDate changes', async () => {
    const existing: Publication = {
      PK: 'PUBLICATION#pub1',
      SK: 'PUBLICATION#pub1',
      GSI1PK: 'PUBLICATION#all',
      GSI1SK: '2024-01-01',
      id: 'pub1',
      entityType: 'PUBLICATION',
      title: 'Old',
      venue: 'Old Venue',
      publishedDate: '2024-01-01',
      externalUrl: 'https://example.com/old',
      description: null,
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-01T00:00:00.000Z',
    };
    const stub = makeStubClient((call) => {
      if (call.command instanceof GetCommand) return { Item: existing };
      return {};
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const updated = await repo.updatePublication('pub1', {
      publishedDate: '2024-06-15',
    });

    expect(updated.publishedDate).toBe('2024-06-15');
    expect(updated.GSI1SK).toBe('2024-06-15');
  });

  it('deletePublication issues a Delete TransactWrite', async () => {
    const stub = makeStubClient(() => ({}));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    await repo.deletePublication('pub-del');

    const tx = stub.calls.find(
      (c) => c.command instanceof TransactWriteCommand,
    );
    const items =
      (tx!.command as TransactWriteCommand).input.TransactItems ?? [];
    expect(items[0]!.Delete?.Key).toEqual({
      PK: 'PUBLICATION#pub-del',
      SK: 'PUBLICATION#pub-del',
    });
  });
});

// ---------------------------------------------------------------------------
// Talk round-trip
// ---------------------------------------------------------------------------

describe('repository talk writes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('createTalk uses zero-padded year as GSI1SK', async () => {
    const stub = makeStubClient(() => ({}));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const created = await repo.createTalk({
      eventName: 'AWS re:Invent',
      sessionTitle: 'Some Talk',
      year: 2024,
      description: 'A talk.',
    });

    expect(created.GSI1PK).toBe('TALK#all');
    expect(created.GSI1SK).toBe('2024');
    expect(created.entityType).toBe('TALK');
  });

  it('updateTalk recomputes the year sort key when year changes', async () => {
    const existing: Talk = {
      PK: 'TALK#t1',
      SK: 'TALK#t1',
      GSI1PK: 'TALK#all',
      GSI1SK: '2023',
      id: 't1',
      entityType: 'TALK',
      eventName: 'Conference',
      sessionTitle: 'Talk',
      year: 2023,
      description: 'Description.',
      recordingUrl: null,
      sessionPageUrl: null,
      sessionId: null,
      sessionType: null,
      contentCsat: null,
      speakerCsat: null,
      createdAt: '2023-01-01T00:00:00.000Z',
      updatedAt: '2023-01-01T00:00:00.000Z',
    };
    const stub = makeStubClient((call) => {
      if (call.command instanceof GetCommand) return { Item: existing };
      return {};
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const updated = await repo.updateTalk('t1', { year: 2025 });

    expect(updated.year).toBe(2025);
    expect(updated.GSI1SK).toBe('2025');
  });

  it('deleteTalk issues a Delete TransactWrite', async () => {
    const stub = makeStubClient(() => ({}));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    await repo.deleteTalk('t-del');

    const tx = stub.calls.find(
      (c) => c.command instanceof TransactWriteCommand,
    );
    const items =
      (tx!.command as TransactWriteCommand).input.TransactItems ?? [];
    expect(items[0]!.Delete?.Key).toEqual({
      PK: 'TALK#t-del',
      SK: 'TALK#t-del',
    });
  });
});

// ---------------------------------------------------------------------------
// SkillGroup round-trip
// ---------------------------------------------------------------------------

describe('repository skill group writes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('upsertSkillGroup inserts a new group with a generated id', async () => {
    const stub = makeStubClient(() => ({}));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const created = await repo.upsertSkillGroup({
      groupName: 'Cloud',
      skills: ['AWS', 'GCP'],
      sortOrder: 5,
    });

    expect(created.id).toBeDefined();
    expect(created.GSI1PK).toBe('SKILL_GROUP#all');
    // sortOrder zero-padded for ascending lexicographic sort.
    expect(created.GSI1SK).toMatch(/^0+5$/);
    expect(created.entityType).toBe('SKILL_GROUP');
  });

  it('upsertSkillGroup updates an existing group when an id is supplied', async () => {
    const existing: SkillGroup = {
      PK: 'SKILL_GROUP#sg1',
      SK: 'SKILL_GROUP#sg1',
      GSI1PK: 'SKILL_GROUP#all',
      GSI1SK: '000001',
      id: 'sg1',
      entityType: 'SKILL_GROUP',
      groupName: 'Old Name',
      skills: ['old'],
      sortOrder: 1,
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-01T00:00:00.000Z',
    };
    const stub = makeStubClient((call) => {
      if (call.command instanceof GetCommand) return { Item: existing };
      return {};
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const updated = await repo.upsertSkillGroup({
      id: 'sg1',
      groupName: 'New Name',
      skills: ['new'],
      sortOrder: 2,
    });

    expect(updated.id).toBe('sg1');
    expect(updated.groupName).toBe('New Name');
    expect(updated.sortOrder).toBe(2);
    expect(updated.createdAt).toBe(existing.createdAt);
    expect(updated.updatedAt).not.toBe(existing.updatedAt);
  });

  it('upsertSkillGroup throws NotFoundError when the supplied id is missing', async () => {
    const stub = makeStubClient(() => ({ Item: undefined }));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    await expect(
      repo.upsertSkillGroup({
        id: 'missing',
        groupName: 'X',
        skills: ['x'],
        sortOrder: 1,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('deleteSkillGroup issues a Delete TransactWrite', async () => {
    const stub = makeStubClient(() => ({}));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    await repo.deleteSkillGroup('sg-del');

    const tx = stub.calls.find(
      (c) => c.command instanceof TransactWriteCommand,
    );
    const items =
      (tx!.command as TransactWriteCommand).input.TransactItems ?? [];
    expect(items[0]!.Delete?.Key).toEqual({
      PK: 'SKILL_GROUP#sg-del',
      SK: 'SKILL_GROUP#sg-del',
    });
  });
});
