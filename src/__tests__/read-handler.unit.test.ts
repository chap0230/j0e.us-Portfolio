import { describe, it, expect } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';

import { createHandler } from '../handlers/read';
import type { Repository } from '../lib/repository';
import type { PaginatedResponse, Post } from '../types/index';

/**
 * Unit tests for the ReadHandler Lambda function.
 *
 * A stub Repository is injected via {@link createHandler}; no DynamoDB calls
 * are made.
 *
 * Validates Requirements: 8.1, 8.2, 11.8, 15.5
 */

// ---------------------------------------------------------------------------
// Test fixtures and helpers
// ---------------------------------------------------------------------------

function postFixture(overrides: Partial<Post> = {}): Post {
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

function paginatedFixture(items: Post[]): PaginatedResponse<Post> {
  return {
    items,
    pagination: {
      page: 1,
      limit: 10,
      total: items.length,
      totalPages: items.length === 0 ? 0 : 1,
    },
  };
}

function makeRepoStub(overrides: Partial<Repository> = {}): Repository {
  const notImpl = (name: string) => () => {
    throw new Error(`stub ${name} not implemented`);
  };
  const base: Repository = {
    listPublishedPosts: async () => paginatedFixture([]),
    listPublishedPostsByCategory: async () => paginatedFixture([]),
    getPostBySlug: async () => null,
    getPostById: async () => null,
    listAllPostsAdmin: async () => paginatedFixture([]),
    listProjects: async () => [],
    listPublications: async () => [],
    listTalks: async () => [],
    listSkillGroups: async () => [],
    createPost: notImpl('createPost'),
    updatePost: notImpl('updatePost'),
    deletePost: notImpl('deletePost'),
    createProject: notImpl('createProject'),
    updateProject: notImpl('updateProject'),
    deleteProject: notImpl('deleteProject'),
    createPublication: notImpl('createPublication'),
    updatePublication: notImpl('updatePublication'),
    deletePublication: notImpl('deletePublication'),
    createTalk: notImpl('createTalk'),
    updateTalk: notImpl('updateTalk'),
    deleteTalk: notImpl('deleteTalk'),
    upsertSkillGroup: notImpl('upsertSkillGroup'),
    deleteSkillGroup: notImpl('deleteSkillGroup'),
    listSeries: async () => [],
    getSeriesBySlug: async () => null,
    getSeriesById: async () => null,
    listSeriesPostsAdmin: async () => [],
    createSeries: notImpl('createSeries'),
    updateSeries: notImpl('updateSeries'),
    deleteSeries: notImpl('deleteSeries'),
    getSiteProfile: async () => null,
    upsertSiteProfile: notImpl('upsertSiteProfile'),
    getResume: async () => null,
    upsertResume: notImpl('upsertResume'),
    createPresignedUpload: notImpl('createPresignedUpload'),
  };
  return { ...base, ...overrides };
}

function buildEvent(
  routeKey: string,
  options: {
    queryStringParameters?: Record<string, string>;
    pathParameters?: Record<string, string>;
  } = {},
): APIGatewayProxyEventV2 {
  // Cast through unknown — we only use a small subset of the v2 event shape.
  return {
    version: '2.0',
    routeKey,
    rawPath: '/',
    rawQueryString: '',
    headers: {},
    requestContext: {
      accountId: '0',
      apiId: 'test',
      domainName: 'test.example',
      domainPrefix: 'test',
      http: {
        method: routeKey.split(' ')[0] ?? 'GET',
        path: routeKey.split(' ')[1] ?? '/',
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'test',
      },
      requestId: 'rid',
      routeKey,
      stage: '$default',
      time: '01/Jan/2024:00:00:00 +0000',
      timeEpoch: 0,
    },
    isBase64Encoded: false,
    queryStringParameters: options.queryStringParameters,
    pathParameters: options.pathParameters,
  } as unknown as APIGatewayProxyEventV2;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ReadHandler — GET /api/posts', () => {
  it('returns 200 with a PaginatedResponse shape on a valid request', async () => {
    const repo = makeRepoStub({
      listPublishedPosts: async ({ page, limit }: { page?: number; limit?: number }) =>
        ({
          items: [postFixture({ id: '1' })],
          pagination: { page: page ?? 1, limit: limit ?? 10, total: 1, totalPages: 1 },
        }),
    });
    const handler = createHandler({ getRepository: () => repo });

    const result = await handler(
      buildEvent('GET /api/posts', {
        queryStringParameters: { page: '2', limit: '5' },
      }),
    );

    expect(result.statusCode).toBe(200);
    expect(result.headers?.['Content-Type']).toBe('application/json');
    const body = JSON.parse(result.body!);
    expect(body.items).toHaveLength(1);
    expect(body.pagination).toEqual({
      page: 2,
      limit: 5,
      total: 1,
      totalPages: 1,
    });
  });

  it('returns 400 when category is not one of the allowed values', async () => {
    const handler = createHandler({ getRepository: () => makeRepoStub() });

    const result = await handler(
      buildEvent('GET /api/posts', {
        queryStringParameters: { category: 'NotAReal' },
      }),
    );

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body!);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.message).toMatch(/category/i);
  });

  it('returns 400 when page is not a positive integer', async () => {
    const handler = createHandler({ getRepository: () => makeRepoStub() });

    const result = await handler(
      buildEvent('GET /api/posts', {
        queryStringParameters: { page: 'abc' },
      }),
    );

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body!);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.message).toMatch(/page/i);
  });

  it('returns 400 when page is zero or negative', async () => {
    const handler = createHandler({ getRepository: () => makeRepoStub() });

    const zeroResult = await handler(
      buildEvent('GET /api/posts', {
        queryStringParameters: { page: '0' },
      }),
    );
    expect(zeroResult.statusCode).toBe(400);

    const negResult = await handler(
      buildEvent('GET /api/posts', {
        queryStringParameters: { page: '-1' },
      }),
    );
    expect(negResult.statusCode).toBe(400);
  });

  it('returns 400 when page exceeds the MAX_PAGE cap (audit 1.9)', async () => {
    const handler = createHandler({ getRepository: () => makeRepoStub() });

    const result = await handler(
      buildEvent('GET /api/posts', {
        queryStringParameters: { page: '1001' },
      }),
    );
    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body!);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.message).toMatch(/page/i);
  });

  it('accepts page exactly at the MAX_PAGE cap', async () => {
    let observedPage: number | undefined;
    const repo = makeRepoStub({
      listPublishedPosts: async (params: { page?: number; limit?: number } = {}) => {
        observedPage = params.page;
        return paginatedFixture([]);
      },
    });
    const handler = createHandler({ getRepository: () => repo });

    const result = await handler(
      buildEvent('GET /api/posts', {
        queryStringParameters: { page: '1000' },
      }),
    );
    expect(result.statusCode).toBe(200);
    expect(observedPage).toBe(1000);
  });

  it('caps the limit at 100 when a larger value is requested', async () => {
    let observedLimit: number | undefined;
    const repo = makeRepoStub({
      listPublishedPosts: async (params: { page?: number; limit?: number } = {}) => {
        observedLimit = params.limit;
        return paginatedFixture([]);
      },
    });
    const handler = createHandler({ getRepository: () => repo });

    await handler(
      buildEvent('GET /api/posts', {
        queryStringParameters: { limit: '500' },
      }),
    );

    expect(observedLimit).toBe(100);
  });

  it('routes to listPublishedPostsByCategory when category is provided', async () => {
    let observedCategory: string | undefined;
    const repo = makeRepoStub({
      listPublishedPostsByCategory: async ({
        category,
      }: {
        category: string;
      }) => {
        observedCategory = category;
        return paginatedFixture([]);
      },
    });
    const handler = createHandler({ getRepository: () => repo });

    const result = await handler(
      buildEvent('GET /api/posts', {
        queryStringParameters: { category: 'AI' },
      }),
    );

    expect(result.statusCode).toBe(200);
    expect(observedCategory).toBe('AI');
  });
});

describe('ReadHandler — GET /api/posts/{slug}', () => {
  it('returns 404 when the slug does not resolve to a post', async () => {
    const repo = makeRepoStub({ getPostBySlug: async () => null });
    const handler = createHandler({ getRepository: () => repo });

    const result = await handler(
      buildEvent('GET /api/posts/{slug}', {
        pathParameters: { slug: 'unknown' },
      }),
    );

    expect(result.statusCode).toBe(404);
    const body = JSON.parse(result.body!);
    expect(body.error.code).toBe('NOT_FOUND');
  });

  it('returns 400 for a malformed slug (uppercase) — audit 1.x', async () => {
    let repoCalled = false;
    const repo = makeRepoStub({
      getPostBySlug: async () => {
        repoCalled = true;
        return null;
      },
    });
    const handler = createHandler({ getRepository: () => repo });

    const result = await handler(
      buildEvent('GET /api/posts/{slug}', {
        pathParameters: { slug: 'Hello-World' },
      }),
    );

    expect(result.statusCode).toBe(400);
    expect(repoCalled).toBe(false);
    const body = JSON.parse(result.body!);
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 400 for a slug containing path-traversal characters — audit 1.x', async () => {
    let repoCalled = false;
    const repo = makeRepoStub({
      getPostBySlug: async () => {
        repoCalled = true;
        return null;
      },
    });
    const handler = createHandler({ getRepository: () => repo });

    const result = await handler(
      buildEvent('GET /api/posts/{slug}', {
        pathParameters: { slug: '..' },
      }),
    );
    expect(result.statusCode).toBe(400);
    expect(repoCalled).toBe(false);
  });

  it('returns 400 for a slug longer than 200 characters — audit 1.x', async () => {
    let repoCalled = false;
    const repo = makeRepoStub({
      getPostBySlug: async () => {
        repoCalled = true;
        return null;
      },
    });
    const handler = createHandler({ getRepository: () => repo });

    const result = await handler(
      buildEvent('GET /api/posts/{slug}', {
        pathParameters: { slug: 'a'.repeat(201) },
      }),
    );
    expect(result.statusCode).toBe(400);
    expect(repoCalled).toBe(false);
  });

  it('returns 404 when the post exists but is not published (draft)', async () => {
    const repo = makeRepoStub({
      getPostBySlug: async () =>
        postFixture({ slug: 'draft-post', status: 'draft' }),
    });
    const handler = createHandler({ getRepository: () => repo });

    const result = await handler(
      buildEvent('GET /api/posts/{slug}', {
        pathParameters: { slug: 'draft-post' },
      }),
    );

    expect(result.statusCode).toBe(404);
    const body = JSON.parse(result.body!);
    expect(body.error.code).toBe('NOT_FOUND');
  });

  it('returns 404 when the post exists but is unpublished', async () => {
    const repo = makeRepoStub({
      getPostBySlug: async () =>
        postFixture({ slug: 'unpublished-post', status: 'unpublished' }),
    });
    const handler = createHandler({ getRepository: () => repo });

    const result = await handler(
      buildEvent('GET /api/posts/{slug}', {
        pathParameters: { slug: 'unpublished-post' },
      }),
    );

    expect(result.statusCode).toBe(404);
  });

  it('returns 200 with the post body when the slug resolves to a published post', async () => {
    const repo = makeRepoStub({
      getPostBySlug: async () =>
        postFixture({ slug: 'hello-world', title: 'Hello, World' }),
    });
    const handler = createHandler({ getRepository: () => repo });

    const result = await handler(
      buildEvent('GET /api/posts/{slug}', {
        pathParameters: { slug: 'hello-world' },
      }),
    );

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body!);
    expect(body.title).toBe('Hello, World');
  });
});

describe('ReadHandler — error responses do not expose internal details', () => {
  it('returns a generic 500 when the repository throws an unexpected error', async () => {
    const repo = makeRepoStub({
      listPublishedPosts: async () => {
        throw new Error('connection failed: dynamodb://internal-host:8000');
      },
    });
    const handler = createHandler({ getRepository: () => repo });

    const result = await handler(buildEvent('GET /api/posts'));

    expect(result.statusCode).toBe(500);
    const body = JSON.parse(result.body!);
    expect(body.error.code).toBe('INTERNAL_ERROR');
    // The internal hostname must NOT leak into the response body (Req 15.5).
    expect(JSON.stringify(body)).not.toContain('internal-host');
  });
});

describe('ReadHandler — other list endpoints', () => {
  it('GET /api/projects returns 200 with the project list', async () => {
    const repo = makeRepoStub({
      listProjects: async () =>
        [{ id: 'p1' }] as unknown as Awaited<ReturnType<Repository['listProjects']>>,
    });
    const handler = createHandler({ getRepository: () => repo });
    const result = await handler(buildEvent('GET /api/projects'));
    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body!)).toEqual([{ id: 'p1' }]);
  });

  it('GET /api/publications returns 200 with the publication list', async () => {
    const repo = makeRepoStub({
      listPublications: async () =>
        [{ id: 'pub1' }] as unknown as Awaited<
          ReturnType<Repository['listPublications']>
        >,
    });
    const handler = createHandler({ getRepository: () => repo });
    const result = await handler(buildEvent('GET /api/publications'));
    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body!)).toEqual([{ id: 'pub1' }]);
  });

  it('GET /api/talks returns 200 with the talk list', async () => {
    const repo = makeRepoStub({
      listTalks: async () =>
        [{ id: 't1' }] as unknown as Awaited<ReturnType<Repository['listTalks']>>,
    });
    const handler = createHandler({ getRepository: () => repo });
    const result = await handler(buildEvent('GET /api/talks'));
    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body!)).toEqual([{ id: 't1' }]);
  });

  it('GET /api/skills returns 200 with the skill group list', async () => {
    const repo = makeRepoStub({
      listSkillGroups: async () =>
        [{ id: 's1' }] as unknown as Awaited<
          ReturnType<Repository['listSkillGroups']>
        >,
    });
    const handler = createHandler({ getRepository: () => repo });
    const result = await handler(buildEvent('GET /api/skills'));
    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body!)).toEqual([{ id: 's1' }]);
  });

  it('GET /api/admin/posts returns 200 with the paginated all-posts list', async () => {
    const repo = makeRepoStub({
      listAllPostsAdmin: async () =>
        paginatedFixture([postFixture({ id: 'a1', status: 'draft' })]),
    });
    const handler = createHandler({ getRepository: () => repo });
    const result = await handler(buildEvent('GET /api/admin/posts'));
    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body!);
    expect(body.items).toHaveLength(1);
    expect(body.items[0].status).toBe('draft');
  });
});

describe('ReadHandler — unknown routes', () => {
  it('returns 404 for an unrecognised routeKey', async () => {
    const handler = createHandler({ getRepository: () => makeRepoStub() });
    const result = await handler(buildEvent('GET /api/unknown'));
    expect(result.statusCode).toBe(404);
  });
});
