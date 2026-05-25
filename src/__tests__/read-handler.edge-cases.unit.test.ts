import { describe, it, expect } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';

import { createHandler } from '../handlers/read';
import type { Repository } from '../lib/repository';
import type { PaginatedResponse, Post } from '../types/index';

/**
 * Unit tests for ReadHandler edge cases.
 *
 * These tests complement {@link ./read-handler.unit.test.ts} and cover the
 * specific edge-case scenarios called out in task 6.4 of the spec:
 *
 *   - 404 for an unknown slug
 *   - empty feed returns the placeholder shape (empty items + zero totals)
 *   - page beyond total returns the last available page
 *   - category filter with no matches returns an empty list
 *
 * A stub Repository is injected via {@link createHandler}; no DynamoDB calls
 * are made.
 *
 * Validates Requirements: 8.4, 8.6, 8.7, 8.9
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

function emptyPage(
  page = 1,
  limit = 10,
): PaginatedResponse<Post> {
  return {
    items: [],
    pagination: { page, limit, total: 0, totalPages: 0 },
  };
}

function makeRepoStub(overrides: Partial<Repository> = {}): Repository {
  const notImpl = (name: string) => () => {
    throw new Error(`stub ${name} not implemented`);
  };
  const base: Repository = {
    listPublishedPosts: async () => emptyPage(),
    listPublishedPostsByCategory: async () => emptyPage(),
    getPostBySlug: async () => null,
    getPostById: async () => null,
    listAllPostsAdmin: async () => emptyPage(),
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

describe('ReadHandler — GET /api/posts/{slug} edge cases', () => {
  it('returns 404 with the standard ApiError body shape when slug does not resolve to any post', async () => {
    // Validates Requirement 8.9: an unknown slug yields HTTP 404 with the
    // standard `{ error: { code, message } }` body and a JSON content type.
    const repo = makeRepoStub({ getPostBySlug: async () => null });
    const handler = createHandler({ getRepository: () => repo });

    const result = await handler(
      buildEvent('GET /api/posts/{slug}', {
        pathParameters: { slug: 'never-published' },
      }),
    );

    expect(result.statusCode).toBe(404);
    expect(result.headers?.['Content-Type']).toBe('application/json');

    const body = JSON.parse(result.body!);
    expect(body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: expect.any(String),
      },
    });
    // The message must be human-readable (non-empty) per Req 15.5.
    expect(body.error.message.length).toBeGreaterThan(0);
  });
});

describe('ReadHandler — GET /api/posts edge cases', () => {
  it('returns 200 with empty items[] and zero-shaped pagination when no posts exist', async () => {
    // Validates Requirement 8.7. The *Site* surfaces the "content coming soon"
    // message in the UI; the *API* simply returns an empty list with zero totals.
    const repo = makeRepoStub({
      listPublishedPosts: async ({
        page,
        limit,
      }: {
        page?: number;
        limit?: number;
      } = {}) => emptyPage(page ?? 1, limit ?? 10),
    });
    const handler = createHandler({ getRepository: () => repo });

    const result = await handler(buildEvent('GET /api/posts'));

    expect(result.statusCode).toBe(200);
    expect(result.headers?.['Content-Type']).toBe('application/json');

    const body = JSON.parse(result.body!) as PaginatedResponse<Post>;
    expect(body.items).toEqual([]);
    expect(body.pagination).toEqual({
      page: 1,
      limit: 10,
      total: 0,
      totalPages: 0,
    });
  });

  it('returns the last available page when the requested page exceeds totalPages', async () => {
    // Validates Requirement 8.6.
    //
    // The repository (src/lib/repository.ts) is responsible for clamping
    // out-of-range pages to the last available page and reporting the actual
    // page number in `pagination.page`. The handler must trust this contract
    // and pass the response through unchanged. This test stubs that behaviour:
    // when asked for page 99 of a 2-page collection, the repo returns the
    // page-2 items with `pagination.page === 2`.
    const lastPagePost = postFixture({ id: 'last-page-post', slug: 'last-page-post' });
    const repo = makeRepoStub({
      listPublishedPosts: async () => ({
        items: [lastPagePost],
        pagination: { page: 2, limit: 10, total: 12, totalPages: 2 },
      }),
    });
    const handler = createHandler({ getRepository: () => repo });

    const result = await handler(
      buildEvent('GET /api/posts', {
        queryStringParameters: { page: '99' },
      }),
    );

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body!) as PaginatedResponse<Post>;
    expect(body.pagination.page).toBe(2);
    expect(body.pagination.totalPages).toBe(2);
    expect(body.pagination.total).toBe(12);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.id).toBe('last-page-post');
  });

  it('returns 200 with an empty list when the category filter matches no posts', async () => {
    // Validates Requirement 8.4.
    //
    // Note: 8.4 specifies that the *Site* displays a user-facing
    // "no posts available for that category" message. The *API* contract is
    // simpler — return an empty `items[]` with zero totals; the UI layer is
    // responsible for surfacing the message. This test pins the API contract
    // and verifies that providing a `category` query param routes the call
    // through `listPublishedPostsByCategory` (NOT the unfiltered list).
    let observedCategory: string | undefined;
    let categoryListCalls = 0;
    let unfilteredListCalls = 0;
    const repo = makeRepoStub({
      listPublishedPosts: async () => {
        unfilteredListCalls += 1;
        return emptyPage();
      },
      listPublishedPostsByCategory: async ({
        category,
        page,
        limit,
      }: {
        category: string;
        page?: number;
        limit?: number;
      }) => {
        categoryListCalls += 1;
        observedCategory = category;
        return emptyPage(page ?? 1, limit ?? 10);
      },
    });
    const handler = createHandler({ getRepository: () => repo });

    const result = await handler(
      buildEvent('GET /api/posts', {
        queryStringParameters: { category: 'AI' },
      }),
    );

    expect(result.statusCode).toBe(200);
    expect(categoryListCalls).toBe(1);
    expect(observedCategory).toBe('AI');
    // The unfiltered list endpoint must NOT be called when a category is supplied.
    expect(unfilteredListCalls).toBe(0);

    const body = JSON.parse(result.body!) as PaginatedResponse<Post>;
    expect(body.items).toEqual([]);
    expect(body.pagination.total).toBe(0);
    expect(body.pagination.totalPages).toBe(0);
  });
});
