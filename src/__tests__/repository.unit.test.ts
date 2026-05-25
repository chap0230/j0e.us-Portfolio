import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';

import { createRepository } from '../lib/repository';
import type { Post, SlugLookup } from '../types';

/**
 * Unit tests for the DynamoDB repository read layer.
 *
 * These tests inject a stub DocumentClient and assert that the right
 * commands are issued for each access pattern in the design doc.
 *
 * Validates Requirements: 8.1, 8.5, 11.3
 */

interface SendCall {
  command: QueryCommand | GetCommand;
}

function makeStubClient(handler: (call: SendCall) => unknown) {
  const calls: SendCall[] = [];
  return {
    calls,
    send: vi.fn(async (command: QueryCommand | GetCommand) => {
      const call: SendCall = { command };
      calls.push(call);
      return handler(call);
    }),
  };
}

const TABLE = 'example-content-test';

function postFixture(overrides: Partial<Post>): Post {
  const base: Post = {
    PK: 'POST#abc',
    SK: 'POST#abc',
    GSI1PK: 'POST#published',
    GSI1SK: '2024-01-01T00:00:00.000Z',
    id: 'abc',
    entityType: 'POST',
    title: 'Test',
    slug: 'test',
    body: 'body',
    excerpt: 'body',
    category: 'Cloud',
    status: 'published',
    publishedAt: '2024-01-01T00:00:00.000Z',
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

describe('repository.listPublishedPosts', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('queries GSI1 with POST#published partition descending and returns first page', async () => {
    const stub = makeStubClient((call) => {
      const cmd = call.command as QueryCommand;
      const input = cmd.input;
      if (input.Select === 'COUNT') {
        return { Count: 2 };
      }
      return {
        Items: [
          postFixture({ id: '1', GSI1SK: '2024-02-01T00:00:00.000Z' }),
          postFixture({ id: '2', GSI1SK: '2024-01-01T00:00:00.000Z' }),
        ],
      };
    });

    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    const result = await repo.listPublishedPosts({ page: 1, limit: 10 });

    expect(result.items.length).toBe(2);
    expect(result.pagination).toEqual({
      page: 1,
      limit: 10,
      total: 2,
      totalPages: 1,
    });

    // Find the page query (not the count query).
    const pageCall = stub.calls.find(
      (c) => (c.command as QueryCommand).input.Select !== 'COUNT',
    )!;
    const input = (pageCall.command as QueryCommand).input;
    expect(input.TableName).toBe(TABLE);
    expect(input.IndexName).toBe('GSI1');
    expect(input.ExpressionAttributeValues?.[':pk']).toBe('POST#published');
    expect(input.ScanIndexForward).toBe(false);
    expect(input.Limit).toBe(10);
  });

  it('walks pages forward to reach a page > 1', async () => {
    let calls = 0;
    const stub = makeStubClient((call) => {
      const cmd = call.command as QueryCommand;
      if (cmd.input.Select === 'COUNT') {
        return { Count: 25 };
      }
      calls += 1;
      if (calls === 1) {
        return {
          Items: Array.from({ length: 10 }, (_, i) =>
            postFixture({ id: `p1-${i}` }),
          ),
          LastEvaluatedKey: { PK: 'POST#p1-9', SK: 'POST#p1-9' },
        };
      }
      if (calls === 2) {
        return {
          Items: Array.from({ length: 10 }, (_, i) =>
            postFixture({ id: `p2-${i}` }),
          ),
          LastEvaluatedKey: { PK: 'POST#p2-9', SK: 'POST#p2-9' },
        };
      }
      return { Items: [postFixture({ id: 'p3-0' })] };
    });

    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    const result = await repo.listPublishedPosts({ page: 3, limit: 10 });

    expect(result.pagination.page).toBe(3);
    expect(result.pagination.total).toBe(25);
    expect(result.pagination.totalPages).toBe(3);
    expect(result.items.length).toBe(1);
    expect(result.items[0]!.id).toBe('p3-0');

    // Three page queries were made (we walked from page 1 → 3).
    const pageQueries = stub.calls.filter(
      (c) => (c.command as QueryCommand).input.Select !== 'COUNT',
    );
    expect(pageQueries.length).toBe(3);
  });

  it('returns last available page when requested page exceeds totalPages', async () => {
    let calls = 0;
    const stub = makeStubClient((call) => {
      const cmd = call.command as QueryCommand;
      if (cmd.input.Select === 'COUNT') {
        return { Count: 5 };
      }
      calls += 1;
      if (calls === 1) {
        // Single page; no LastEvaluatedKey → exhausted.
        return {
          Items: Array.from({ length: 5 }, (_, i) =>
            postFixture({ id: `only-${i}` }),
          ),
        };
      }
      return { Items: [] };
    });

    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    const result = await repo.listPublishedPosts({ page: 99, limit: 10 });

    // Page should clamp to the last non-empty page (1).
    expect(result.pagination.page).toBe(1);
    expect(result.pagination.totalPages).toBe(1);
    expect(result.items.length).toBe(5);
  });

  it('reports page=0 alongside totalPages=0 for an empty partition (audit 1.6)', async () => {
    // Audit 1.6 — when the partition is empty, return pagination.page === 0
    // so a client can detect "nothing here" by checking either page or
    // totalPages. The legacy implementation returned `page: 1, totalPages: 0`
    // which read inconsistently.
    const stub = makeStubClient((call) => {
      const cmd = call.command as QueryCommand;
      if (cmd.input.Select === 'COUNT') return { Count: 0 };
      return { Items: [] };
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    const result = await repo.listPublishedPosts({ page: 1, limit: 10 });
    expect(result.pagination.page).toBe(0);
    expect(result.pagination.totalPages).toBe(0);
    expect(result.pagination.total).toBe(0);
    expect(result.items).toEqual([]);
  });

  it('filters out future-dated posts (audit Req 8.1 — defense in depth)', async () => {
    // Inject a row with publishedAt in the year 3000 alongside a normal
    // past-dated row. The repository must drop the future-dated row from
    // the returned items even though the GSI1 partition contains both.
    const futureRow = postFixture({
      id: 'future',
      slug: 'future',
      publishedAt: '3000-01-01T00:00:00.000Z',
      GSI1SK: '3000-01-01T00:00:00.000Z',
    });
    const pastRow = postFixture({
      id: 'past',
      slug: 'past',
      publishedAt: '2024-01-01T00:00:00.000Z',
      GSI1SK: '2024-01-01T00:00:00.000Z',
    });
    const stub = makeStubClient((call) => {
      const cmd = call.command as QueryCommand;
      if (cmd.input.Select === 'COUNT') return { Count: 2 };
      return { Items: [futureRow, pastRow] };
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    const result = await repo.listPublishedPosts({ page: 1, limit: 10 });
    expect(result.items.length).toBe(1);
    expect(result.items[0]!.id).toBe('past');
  });

  it('listPublishedPostsByCategory also filters out future-dated posts (audit Req 8.1)', async () => {
    const futureRow = postFixture({
      id: 'future-ai',
      slug: 'future-ai',
      category: 'AI',
      publishedAt: '3000-01-01T00:00:00.000Z',
      GSI1SK: '3000-01-01T00:00:00.000Z',
    });
    const stub = makeStubClient((call) => {
      const cmd = call.command as QueryCommand;
      if (cmd.input.Select === 'COUNT') return { Count: 1 };
      return { Items: [futureRow] };
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    const result = await repo.listPublishedPostsByCategory({
      category: 'AI',
      page: 1,
      limit: 10,
    });
    expect(result.items).toEqual([]);
  });
});

describe('repository.listPublishedPostsByCategory', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('uses the POST#published#<category> partition', async () => {
    const stub = makeStubClient((call) => {
      const cmd = call.command as QueryCommand;
      if (cmd.input.Select === 'COUNT') {
        return { Count: 0 };
      }
      return { Items: [] };
    });

    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    await repo.listPublishedPostsByCategory({
      category: 'AI',
      page: 1,
      limit: 10,
    });

    const pageCall = stub.calls.find(
      (c) => (c.command as QueryCommand).input.Select !== 'COUNT',
    )!;
    const input = (pageCall.command as QueryCommand).input;
    expect(input.ExpressionAttributeValues?.[':pk']).toBe(
      'POST#published#AI',
    );
    expect(input.ScanIndexForward).toBe(false);
  });
});

describe('repository.getPostBySlug', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('returns null when the slug lookup item does not exist', async () => {
    const stub = makeStubClient(() => ({ Item: undefined }));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });

    const result = await repo.getPostBySlug('nope');
    expect(result).toBeNull();
    expect(stub.calls.length).toBe(1);
    const input = (stub.calls[0]!.command as GetCommand).input;
    expect(input.Key).toEqual({ PK: 'SLUG#nope', SK: 'SLUG#nope' });
  });

  it('looks up the SLUG record then fetches the post by id', async () => {
    let call = 0;
    const stub = makeStubClient(() => {
      call += 1;
      if (call === 1) {
        const lookup: SlugLookup = {
          PK: 'SLUG#hello-world',
          SK: 'SLUG#hello-world',
          postId: 'post-uuid-1',
          entityType: 'SLUG_LOOKUP',
        };
        return { Item: lookup };
      }
      return { Item: postFixture({ id: 'post-uuid-1', slug: 'hello-world' }) };
    });

    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    const result = await repo.getPostBySlug('hello-world');

    expect(result?.id).toBe('post-uuid-1');
    expect(stub.calls.length).toBe(2);
    expect((stub.calls[0]!.command as GetCommand).input.Key).toEqual({
      PK: 'SLUG#hello-world',
      SK: 'SLUG#hello-world',
    });
    expect((stub.calls[1]!.command as GetCommand).input.Key).toEqual({
      PK: 'POST#post-uuid-1',
      SK: 'POST#post-uuid-1',
    });
  });

  it('returns null when the slug lookup exists but the post is missing', async () => {
    let call = 0;
    const stub = makeStubClient(() => {
      call += 1;
      if (call === 1) {
        const lookup: SlugLookup = {
          PK: 'SLUG#orphan',
          SK: 'SLUG#orphan',
          postId: 'missing',
          entityType: 'SLUG_LOOKUP',
        };
        return { Item: lookup };
      }
      return { Item: undefined };
    });

    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    expect(await repo.getPostBySlug('orphan')).toBeNull();
  });
});

describe('repository entity list queries', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('listProjects queries PROJECT#all', async () => {
    const stub = makeStubClient(() => ({ Items: [] }));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    await repo.listProjects();
    const input = (stub.calls[0]!.command as QueryCommand).input;
    expect(input.ExpressionAttributeValues?.[':pk']).toBe('PROJECT#all');
  });

  it('listPublications queries PUBLICATION#all in descending order', async () => {
    const stub = makeStubClient(() => ({ Items: [] }));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    await repo.listPublications();
    const input = (stub.calls[0]!.command as QueryCommand).input;
    expect(input.ExpressionAttributeValues?.[':pk']).toBe('PUBLICATION#all');
    expect(input.ScanIndexForward).toBe(false);
  });

  it('listTalks queries TALK#all in descending order', async () => {
    const stub = makeStubClient(() => ({ Items: [] }));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    await repo.listTalks();
    const input = (stub.calls[0]!.command as QueryCommand).input;
    expect(input.ExpressionAttributeValues?.[':pk']).toBe('TALK#all');
    expect(input.ScanIndexForward).toBe(false);
  });

  it('listSkillGroups queries SKILL_GROUP#all in ascending order', async () => {
    const stub = makeStubClient(() => ({ Items: [] }));
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    await repo.listSkillGroups();
    const input = (stub.calls[0]!.command as QueryCommand).input;
    expect(input.ExpressionAttributeValues?.[':pk']).toBe('SKILL_GROUP#all');
    expect(input.ScanIndexForward).toBe(true);
  });

  it('listAllPostsAdmin queries POST#all', async () => {
    const stub = makeStubClient((call) => {
      const cmd = call.command as QueryCommand;
      if (cmd.input.Select === 'COUNT') return { Count: 0 };
      return { Items: [] };
    });
    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    await repo.listAllPostsAdmin({ page: 1, limit: 10 });
    const pageCall = stub.calls.find(
      (c) => (c.command as QueryCommand).input.Select !== 'COUNT',
    )!;
    const input = (pageCall.command as QueryCommand).input;
    expect(input.ExpressionAttributeValues?.[':pk']).toBe('POST#all');
    expect(input.ScanIndexForward).toBe(false);
  });
});

describe('repository.queryAll pagination', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('paginates internally using LastEvaluatedKey for non-paginated lists', async () => {
    let call = 0;
    const stub = makeStubClient(() => {
      call += 1;
      if (call === 1) {
        return {
          Items: [{ id: 'a' }, { id: 'b' }],
          LastEvaluatedKey: { PK: 'PROJECT#b', SK: 'PROJECT#b' },
        };
      }
      return { Items: [{ id: 'c' }] };
    });

    const repo = createRepository({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      tableName: TABLE,
    });
    const result = await repo.listProjects();
    expect(result.length).toBe(3);
    expect(result.map((p) => (p as unknown as { id: string }).id)).toEqual([
      'a',
      'b',
      'c',
    ]);

    // Second call should pass ExclusiveStartKey.
    const second = (stub.calls[1]!.command as QueryCommand).input;
    expect(second.ExclusiveStartKey).toEqual({
      PK: 'PROJECT#b',
      SK: 'PROJECT#b',
    });
  });
});
