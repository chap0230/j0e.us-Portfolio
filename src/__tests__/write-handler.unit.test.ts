import { describe, it, expect, vi } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';

import { createHandler } from '../handlers/write';
import {
  NotFoundError,
  SlugConflictError,
  ValidationError,
} from '../lib/errors';
import { computeExcerpt, EXCERPT_MAX_LENGTH } from '../lib/excerpt';
import type { Invalidator } from '../lib/invalidation';
import type { Repository } from '../lib/repository';
import type {
  Post,
  Project,
  Publication,
  SkillGroup,
  Talk,
} from '../types/index';

/**
 * Unit tests for the WriteHandler Lambda function.
 *
 * Stub Repository + Invalidator are injected via {@link createHandler}; no
 * AWS SDK calls are made.
 *
 * Validates Requirements: 9.6, 9.7, 9.8, 9.10, 9.13, 9.14, 10.1–10.8,
 *                         11.7, 15.5
 */

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function postFixture(overrides: Partial<Post> = {}): Post {
  const base: Post = {
    PK: 'POST#abc',
    SK: 'POST#abc',
    GSI1PK: 'POST#all',
    GSI1SK: '2024-01-01T00:00:00.000Z',
    id: 'abc',
    entityType: 'POST',
    title: 'Hello',
    slug: 'hello',
    body: 'body',
    excerpt: 'body',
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

function projectFixture(overrides: Partial<Project> = {}): Project {
  const base: Project = {
    PK: 'PROJECT#p1',
    SK: 'PROJECT#p1',
    GSI1PK: 'PROJECT#all',
    GSI1SK: '2024-01-01T00:00:00.000Z',
    id: 'p1',
    entityType: 'PROJECT',
    title: 'Project',
    description: 'desc',
    techStack: ['ts'],
    githubUrl: 'https://github.com/example/repo',
    liveDemoUrl: null,
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
  };
  return { ...base, ...overrides };
}

function publicationFixture(
  overrides: Partial<Publication> = {},
): Publication {
  const base: Publication = {
    PK: 'PUBLICATION#u1',
    SK: 'PUBLICATION#u1',
    GSI1PK: 'PUBLICATION#all',
    GSI1SK: '2024-01-01',
    id: 'u1',
    entityType: 'PUBLICATION',
    title: 'Pub',
    venue: 'Venue',
    publishedDate: '2024-01-01',
    externalUrl: 'https://example.com/pub',
    description: null,
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
  };
  return { ...base, ...overrides };
}

function talkFixture(overrides: Partial<Talk> = {}): Talk {
  const base: Talk = {
    PK: 'TALK#t1',
    SK: 'TALK#t1',
    GSI1PK: 'TALK#all',
    GSI1SK: '2024',
    id: 't1',
    entityType: 'TALK',
    eventName: 'Event',
    sessionTitle: 'Session',
    year: 2024,
    description: 'desc',
    recordingUrl: null,
    sessionPageUrl: null,
    sessionId: null,
    sessionType: null,
    contentCsat: null,
    speakerCsat: null,
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
  };
  return { ...base, ...overrides };
}

function skillFixture(overrides: Partial<SkillGroup> = {}): SkillGroup {
  const base: SkillGroup = {
    PK: 'SKILL_GROUP#s1',
    SK: 'SKILL_GROUP#s1',
    GSI1PK: 'SKILL_GROUP#all',
    GSI1SK: '000001',
    id: 's1',
    entityType: 'SKILL_GROUP',
    groupName: 'Cloud',
    skills: ['AWS'],
    sortOrder: 1,
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
  };
  return { ...base, ...overrides };
}

// ---------------------------------------------------------------------------
// Stubs
// ---------------------------------------------------------------------------

/**
 * Builds a Repository stub. Every method that has not been overridden throws
 * — this surfaces accidental routing mistakes (e.g. a POST /api/projects
 * route that accidentally calls `createPost`) as loud test failures rather
 * than silent passes.
 */
function makeRepoStub(overrides: Partial<Repository> = {}): Repository {
  const notImpl = (name: string) => () => {
    throw new Error(`stub ${name} not implemented`);
  };
  const base: Repository = {
    listPublishedPosts: notImpl('listPublishedPosts'),
    listPublishedPostsByCategory: notImpl('listPublishedPostsByCategory'),
    getPostBySlug: notImpl('getPostBySlug'),
    getPostById: notImpl('getPostById'),
    listAllPostsAdmin: notImpl('listAllPostsAdmin'),
    listProjects: notImpl('listProjects'),
    listPublications: notImpl('listPublications'),
    listTalks: notImpl('listTalks'),
    listSkillGroups: notImpl('listSkillGroups'),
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
    listSeries: notImpl('listSeries'),
    getSeriesBySlug: notImpl('getSeriesBySlug'),
    getSeriesById: notImpl('getSeriesById'),
    listSeriesPostsAdmin: notImpl('listSeriesPostsAdmin'),
    createSeries: notImpl('createSeries'),
    updateSeries: notImpl('updateSeries'),
    deleteSeries: notImpl('deleteSeries'),
    getSiteProfile: notImpl('getSiteProfile'),
    upsertSiteProfile: notImpl('upsertSiteProfile'),
    getResume: notImpl('getResume'),
    upsertResume: notImpl('upsertResume'),
    createPresignedUpload: notImpl('createPresignedUpload'),
  };
  return { ...base, ...overrides };
}

interface InvalidatorStub extends Invalidator {
  invalidatePostPaths: ReturnType<typeof vi.fn> &
    ((slug: string, id: string) => Promise<void>);
}

function makeInvalidatorStub(): InvalidatorStub {
  const fn = vi.fn(
    async (_slug: string, _id: string): Promise<void> => {},
  );
  // The cast bridges the gap between vitest's `Mock<any[], unknown>` shape
  // and our typed `Invalidator.invalidatePostPaths` signature; both are
  // satisfied at runtime by the same function reference.
  return {
    invalidatePostPaths: fn as unknown as InvalidatorStub['invalidatePostPaths'],
  };
}

function buildEvent(
  routeKey: string,
  options: {
    body?: unknown;
    rawBody?: string;
    pathParameters?: Record<string, string>;
    isBase64Encoded?: boolean;
  } = {},
): APIGatewayProxyEventV2 {
  let body: string | undefined;
  if (options.rawBody !== undefined) {
    body = options.rawBody;
  } else if (options.body !== undefined) {
    body = JSON.stringify(options.body);
  }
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
        method: routeKey.split(' ')[0] ?? 'POST',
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
    isBase64Encoded: options.isBase64Encoded ?? false,
    body,
    pathParameters: options.pathParameters,
  } as unknown as APIGatewayProxyEventV2;
}

// ---------------------------------------------------------------------------
// Posts — create
// ---------------------------------------------------------------------------

describe('WriteHandler — POST /api/posts', () => {
  it('returns 201 with the created post on success', async () => {
    const created = postFixture({ id: 'new-id', slug: 'hello-world' });
    const repo = makeRepoStub({
      createPost: async () => created,
    });
    const invalidator = makeInvalidatorStub();

    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => invalidator,
    });

    const result = await handler(
      buildEvent('POST /api/posts', {
        body: {
          title: 'Hello World',
          body: 'body',
          category: 'Cloud',
          status: 'draft',
        },
      }),
    );

    expect(result.statusCode).toBe(201);
    expect(result.headers?.['Content-Type']).toBe('application/json');
    expect(JSON.parse(result.body!)).toEqual(created);
  });

  it('returns 409 when the repository raises SlugConflictError', async () => {
    const repo = makeRepoStub({
      createPost: async () => {
        throw new SlugConflictError('slug "x" is already in use', 'x');
      },
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('POST /api/posts', {
        body: {
          title: 't',
          body: 'b',
          category: 'Cloud',
          status: 'draft',
        },
      }),
    );

    // Per Requirement 9.13, conflicts must be surfaced as HTTP 409 with a
    // structured body so the Admin UI can render a slug-specific error
    // without parsing free-form text.
    expect(result.statusCode).toBe(409);
    const body = JSON.parse(result.body!);
    expect(body).toEqual({
      error: {
        code: 'SLUG_CONFLICT',
        message: 'slug "x" is already in use',
      },
    });
    // The error message must be human-readable and not contain stack traces
    // or internal identifiers (Requirement 15.5).
    expect(body.error.message.length).toBeGreaterThan(0);
    expect(body.error.message).not.toMatch(/at\s+\w+.*:\d+:\d+/);
  });

  it('returns 400 with fieldErrors when the validator throws a fieldErrors map', async () => {
    const repo = makeRepoStub({
      createPost: async () => {
        throw new ValidationError('Validation failed', {
          title: 'title is required',
          body: 'body is required',
        });
      },
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('POST /api/posts', {
        body: {},
      }),
    );

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body!);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.fieldErrors).toEqual({
      title: 'title is required',
      body: 'body is required',
    });
  });

  it('returns 400 when the body is missing', async () => {
    const handler = createHandler({
      getRepository: () => makeRepoStub(),
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(buildEvent('POST /api/posts'));

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body!);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.message).toMatch(/required/i);
  });

  it('returns 400 when the body is not valid JSON', async () => {
    const handler = createHandler({
      getRepository: () => makeRepoStub(),
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('POST /api/posts', { rawBody: '{not json' }),
    );

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body!);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.message).toMatch(/json/i);
  });

  it('decodes base64-encoded request bodies before parsing', async () => {
    const created = postFixture({ id: 'b64' });
    const repo = makeRepoStub({
      createPost: async () => created,
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const json = JSON.stringify({
      title: 'b64',
      body: 'b',
      category: 'Cloud',
      status: 'draft',
    });
    const encoded = Buffer.from(json, 'utf8').toString('base64');

    const result = await handler(
      buildEvent('POST /api/posts', {
        rawBody: encoded,
        isBase64Encoded: true,
      }),
    );

    expect(result.statusCode).toBe(201);
  });

  it('invalidates CloudFront when a post is born published', async () => {
    const created = postFixture({
      id: 'new-id',
      slug: 'born-published',
      status: 'published',
      publishedAt: '2024-01-02T00:00:00.000Z',
    });
    const repo = makeRepoStub({
      createPost: async () => created,
    });
    const invalidator = makeInvalidatorStub();
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => invalidator,
    });

    await handler(
      buildEvent('POST /api/posts', {
        body: {
          title: 'Hello',
          body: 'body',
          category: 'Cloud',
          status: 'published',
        },
      }),
    );

    expect(invalidator.invalidatePostPaths).toHaveBeenCalledTimes(1);
    expect(invalidator.invalidatePostPaths).toHaveBeenCalledWith(
      'born-published',
      'new-id',
    );
  });

  it('does not invalidate CloudFront when a post is created as a draft', async () => {
    const created = postFixture({ status: 'draft' });
    const repo = makeRepoStub({
      createPost: async () => created,
    });
    const invalidator = makeInvalidatorStub();
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => invalidator,
    });

    await handler(
      buildEvent('POST /api/posts', {
        body: {
          title: 'Hello',
          body: 'body',
          category: 'Cloud',
          status: 'draft',
        },
      }),
    );

    expect(invalidator.invalidatePostPaths).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Posts — update
// ---------------------------------------------------------------------------

describe('WriteHandler — PUT /api/posts/{id}', () => {
  it('returns 200 with the updated post on success', async () => {
    const previous = postFixture({ status: 'draft' });
    const next = postFixture({ status: 'draft', title: 'Updated' });
    const repo = makeRepoStub({
      getPostById: async () => previous,
      updatePost: async () => next,
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('PUT /api/posts/{id}', {
        body: { title: 'Updated' },
        pathParameters: { id: 'abc' },
      }),
    );

    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body!)).toEqual(next);
  });

  it('returns 404 when the id is unknown', async () => {
    const repo = makeRepoStub({
      getPostById: async () => null,
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('PUT /api/posts/{id}', {
        body: { title: 'x' },
        pathParameters: { id: 'missing' },
      }),
    );

    expect(result.statusCode).toBe(404);
    const body = JSON.parse(result.body!);
    expect(body.error.code).toBe('NOT_FOUND');
  });

  it('returns 400 when the path id is missing', async () => {
    const handler = createHandler({
      getRepository: () => makeRepoStub(),
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('PUT /api/posts/{id}', {
        body: { title: 'x' },
        // pathParameters omitted
      }),
    );

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body!);
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.message).toMatch(/id/i);
  });

  it('invalidates CloudFront on a publish transition', async () => {
    const previous = postFixture({ status: 'draft' });
    const next = postFixture({
      status: 'published',
      publishedAt: '2024-02-01T00:00:00.000Z',
    });
    const repo = makeRepoStub({
      getPostById: async () => previous,
      updatePost: async () => next,
    });
    const invalidator = makeInvalidatorStub();
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => invalidator,
    });

    await handler(
      buildEvent('PUT /api/posts/{id}', {
        body: { status: 'published' },
        pathParameters: { id: 'abc' },
      }),
    );

    expect(invalidator.invalidatePostPaths).toHaveBeenCalledTimes(1);
    expect(invalidator.invalidatePostPaths).toHaveBeenCalledWith(
      next.slug,
      next.id,
    );
  });

  it('invalidates CloudFront on an unpublish transition', async () => {
    const previous = postFixture({
      status: 'published',
      publishedAt: '2024-01-01T00:00:00.000Z',
    });
    const next = postFixture({
      status: 'unpublished',
      publishedAt: '2024-01-01T00:00:00.000Z',
    });
    const repo = makeRepoStub({
      getPostById: async () => previous,
      updatePost: async () => next,
    });
    const invalidator = makeInvalidatorStub();
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => invalidator,
    });

    await handler(
      buildEvent('PUT /api/posts/{id}', {
        body: { status: 'unpublished' },
        pathParameters: { id: 'abc' },
      }),
    );

    expect(invalidator.invalidatePostPaths).toHaveBeenCalledTimes(1);
  });

  it('does not invalidate CloudFront when status stays draft', async () => {
    const previous = postFixture({ status: 'draft' });
    const next = postFixture({ status: 'draft', title: 'Renamed' });
    const repo = makeRepoStub({
      getPostById: async () => previous,
      updatePost: async () => next,
    });
    const invalidator = makeInvalidatorStub();
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => invalidator,
    });

    await handler(
      buildEvent('PUT /api/posts/{id}', {
        body: { title: 'Renamed' },
        pathParameters: { id: 'abc' },
      }),
    );

    expect(invalidator.invalidatePostPaths).not.toHaveBeenCalled();
  });

  it('does not invalidate CloudFront when status stays published (body edit)', async () => {
    // Editing a published post's body is not a publish/unpublish transition,
    // and per the design's invalidation policy we do not flush the cache.
    // The TTL on /blog/<slug> (≤ 1 hour) is expected to bound staleness.
    const previous = postFixture({
      status: 'published',
      publishedAt: '2024-01-01T00:00:00.000Z',
    });
    const next = postFixture({
      status: 'published',
      publishedAt: '2024-01-01T00:00:00.000Z',
      body: 'updated body',
    });
    const repo = makeRepoStub({
      getPostById: async () => previous,
      updatePost: async () => next,
    });
    const invalidator = makeInvalidatorStub();
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => invalidator,
    });

    await handler(
      buildEvent('PUT /api/posts/{id}', {
        body: { body: 'updated body' },
        pathParameters: { id: 'abc' },
      }),
    );

    expect(invalidator.invalidatePostPaths).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Posts — delete
// ---------------------------------------------------------------------------

describe('WriteHandler — DELETE /api/posts/{id}', () => {
  it('returns 204 with no body on a successful draft delete', async () => {
    const repo = makeRepoStub({
      getPostById: async () => postFixture({ status: 'draft' }),
      deletePost: async () => {},
    });
    const invalidator = makeInvalidatorStub();
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => invalidator,
    });

    const result = await handler(
      buildEvent('DELETE /api/posts/{id}', {
        pathParameters: { id: 'abc' },
      }),
    );

    expect(result.statusCode).toBe(204);
    expect(result.body).toBeUndefined();
    expect(invalidator.invalidatePostPaths).not.toHaveBeenCalled();
  });

  it('invalidates CloudFront when a published post is deleted', async () => {
    const existing = postFixture({
      status: 'published',
      slug: 'published-slug',
      publishedAt: '2024-01-01T00:00:00.000Z',
    });
    const repo = makeRepoStub({
      getPostById: async () => existing,
      deletePost: async () => {},
    });
    const invalidator = makeInvalidatorStub();
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => invalidator,
    });

    const result = await handler(
      buildEvent('DELETE /api/posts/{id}', {
        pathParameters: { id: existing.id },
      }),
    );

    expect(result.statusCode).toBe(204);
    expect(invalidator.invalidatePostPaths).toHaveBeenCalledWith(
      'published-slug',
      existing.id,
    );
  });

  it('returns 404 when the post does not exist', async () => {
    const repo = makeRepoStub({
      getPostById: async () => null,
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('DELETE /api/posts/{id}', {
        pathParameters: { id: 'missing' },
      }),
    );

    expect(result.statusCode).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Projects, Publications, Talks
// ---------------------------------------------------------------------------

describe('WriteHandler — projects / publications / talks', () => {
  it('returns 201 on POST /api/projects', async () => {
    const created = projectFixture();
    const repo = makeRepoStub({
      createProject: async () => created,
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('POST /api/projects', {
        body: {
          title: 't',
          description: 'd',
          techStack: ['ts'],
          githubUrl: 'https://github.com/example/repo',
        },
      }),
    );

    expect(result.statusCode).toBe(201);
    expect(JSON.parse(result.body!)).toEqual(created);
  });

  it('returns 200 on PUT /api/projects/{id}', async () => {
    const next = projectFixture({ title: 'Updated' });
    const repo = makeRepoStub({
      updateProject: async () => next,
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('PUT /api/projects/{id}', {
        body: { title: 'Updated' },
        pathParameters: { id: next.id },
      }),
    );

    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body!)).toEqual(next);
  });

  it('returns 204 on DELETE /api/projects/{id}', async () => {
    const repo = makeRepoStub({
      deleteProject: async () => {},
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('DELETE /api/projects/{id}', {
        pathParameters: { id: 'p1' },
      }),
    );

    expect(result.statusCode).toBe(204);
    expect(result.body).toBeUndefined();
  });

  it('returns 404 on PUT /api/projects/{id} when repository raises NotFoundError', async () => {
    const repo = makeRepoStub({
      updateProject: async () => {
        throw new NotFoundError('Project missing not found');
      },
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('PUT /api/projects/{id}', {
        body: { title: 'x' },
        pathParameters: { id: 'missing' },
      }),
    );

    expect(result.statusCode).toBe(404);
  });

  it('returns 201 on POST /api/publications and 204 on DELETE', async () => {
    const created = publicationFixture();
    const repo = makeRepoStub({
      createPublication: async () => created,
      deletePublication: async () => {},
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const create = await handler(
      buildEvent('POST /api/publications', {
        body: {
          title: 't',
          venue: 'v',
          publishedDate: '2024-01-01',
          externalUrl: 'https://example.com',
        },
      }),
    );
    expect(create.statusCode).toBe(201);
    expect(JSON.parse(create.body!)).toEqual(created);

    const remove = await handler(
      buildEvent('DELETE /api/publications/{id}', {
        pathParameters: { id: created.id },
      }),
    );
    expect(remove.statusCode).toBe(204);
  });

  it('returns 200 on PUT /api/talks/{id}', async () => {
    const next = talkFixture({ year: 2025 });
    const repo = makeRepoStub({
      updateTalk: async () => next,
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('PUT /api/talks/{id}', {
        body: { year: 2025 },
        pathParameters: { id: next.id },
      }),
    );

    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body!)).toEqual(next);
  });
});

// ---------------------------------------------------------------------------
// Skills
// ---------------------------------------------------------------------------

describe('WriteHandler — skills', () => {
  it('returns 201 on POST /api/skills without an id (create)', async () => {
    const created = skillFixture();
    const repo = makeRepoStub({
      upsertSkillGroup: async () => created,
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('POST /api/skills', {
        body: { groupName: 'Cloud', skills: ['AWS'], sortOrder: 1 },
      }),
    );

    expect(result.statusCode).toBe(201);
    expect(JSON.parse(result.body!)).toEqual(created);
  });

  it('returns 200 on POST /api/skills with an id (upsert/update)', async () => {
    const updated = skillFixture({ groupName: 'Updated' });
    const repo = makeRepoStub({
      upsertSkillGroup: async () => updated,
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('POST /api/skills', {
        body: {
          id: 's1',
          groupName: 'Updated',
          skills: ['AWS'],
          sortOrder: 1,
        },
      }),
    );

    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body!)).toEqual(updated);
  });

  it('returns 200 on PUT /api/skills/{id}', async () => {
    const updated = skillFixture({ groupName: 'Updated' });
    const repo = makeRepoStub({
      // Capture the id passed through to confirm the path id wins.
      upsertSkillGroup: async (input) => {
        expect(input.id).toBe('s1');
        return updated;
      },
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('PUT /api/skills/{id}', {
        body: { groupName: 'Updated', skills: ['AWS'], sortOrder: 1 },
        pathParameters: { id: 's1' },
      }),
    );

    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body!)).toEqual(updated);
  });

  it('returns 204 on DELETE /api/skills/{id}', async () => {
    const repo = makeRepoStub({
      deleteSkillGroup: async () => {},
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('DELETE /api/skills/{id}', {
        pathParameters: { id: 's1' },
      }),
    );

    expect(result.statusCode).toBe(204);
    expect(result.body).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Routing fallback / unhandled errors
// ---------------------------------------------------------------------------

describe('WriteHandler — routing and unhandled errors', () => {
  it('returns 404 when the routeKey does not match any registered route', async () => {
    const handler = createHandler({
      getRepository: () => makeRepoStub(),
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('PATCH /api/unknown', { body: {} }),
    );

    expect(result.statusCode).toBe(404);
    const body = JSON.parse(result.body!);
    expect(body.error.code).toBe('NOT_FOUND');
  });

  it('returns 500 with an opaque body when the repository throws an unknown error', async () => {
    const consoleErrorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const repo = makeRepoStub({
      createProject: async () => {
        throw new Error('boom');
      },
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('POST /api/projects', {
        body: { title: 't' },
      }),
    );

    expect(result.statusCode).toBe(500);
    const body = JSON.parse(result.body!);
    expect(body.error.code).toBe('INTERNAL_ERROR');
    // The message must NOT leak the internal error detail.
    expect(body.error.message).not.toContain('boom');
    consoleErrorSpy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// 401 / Authorization (Requirement 11.7)
//
// JWT validation lives in the API Gateway HTTP API authorizer
// (`HttpJwtAuthorizer` configured with the Cognito user pool issuer URL —
// see infra/lib/api-stack.ts). API Gateway short-circuits requests with a
// missing or invalid `Authorization` header to a 401 response BEFORE the
// Lambda is invoked, so the WriteHandler never sees those requests in
// production.
//
// These tests document and enforce that contract:
//
//   1. The Lambda assumes a valid token has already been validated upstream
//      and never decodes, parses, or otherwise inspects an Authorization
//      header itself. This keeps the auth boundary in exactly one place.
//
//   2. We do NOT assert that the Lambda returns 401 on a missing token —
//      that response code is owned by API Gateway. Doing the check twice
//      would be redundant at best and could mask an authorizer
//      misconfiguration at worst.
// ---------------------------------------------------------------------------

describe('WriteHandler — JWT enforcement (delegated to API Gateway)', () => {
  it('does not read or decode the Authorization header itself', async () => {
    // If the Lambda performs no token validation, an event without any auth
    // header should be processed exactly the same as one with an arbitrary
    // string in the header — both are simply forwarded to the repository.
    // We confirm this by invoking the handler with a junk Authorization
    // header and verifying the repository was called with the parsed body
    // and that no error references the header value.
    const created = projectFixture();
    const createSpy = vi.fn(async () => created);
    const repo = makeRepoStub({
      createProject: createSpy as unknown as Repository['createProject'],
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const event = buildEvent('POST /api/projects', {
      body: {
        title: 't',
        description: 'd',
        techStack: ['ts'],
        githubUrl: 'https://github.com/example/repo',
      },
    });
    // Inject an obviously bogus Authorization header. If the Lambda tried
    // to validate it, this request would be rejected. It is not — because
    // 401 enforcement is delegated to the API Gateway authorizer.
    event.headers = {
      ...event.headers,
      Authorization: 'Bearer not-a-real-jwt',
    };

    const result = await handler(event);

    expect(result.statusCode).toBe(201);
    expect(createSpy).toHaveBeenCalledTimes(1);
  });

  it('does not read or decode the Authorization header even when it is absent', async () => {
    // Same contract from the other direction: a request with no auth header
    // at all is processed normally. In production API Gateway would have
    // already rejected this with 401; here in unit tests we exercise the
    // Lambda's own (lack of) auth handling.
    const created = projectFixture({ id: 'no-auth-header' });
    const repo = makeRepoStub({
      createProject: async () => created,
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('POST /api/projects', {
        body: {
          title: 't',
          description: 'd',
          techStack: ['ts'],
          githubUrl: 'https://github.com/example/repo',
        },
      }),
    );

    expect(result.statusCode).toBe(201);
    expect(JSON.parse(result.body!)).toEqual(created);
  });

  it('source: WriteHandler does not import any JWT or Cognito library', async () => {
    // A code-level check guarding against future drift. If somebody adds a
    // JWT-decoding dependency to the handler, this test will fail and force
    // a deliberate decision about where the auth boundary should live.
    // We use a regex over the source rather than the compiled output so the
    // assertion is stable across bundling configurations.
    const fs = await import('node:fs/promises');
    const path = await import('node:path');
    const handlerSrc = await fs.readFile(
      path.resolve(__dirname, '../handlers/write.ts'),
      'utf8',
    );
    expect(handlerSrc).not.toMatch(/from ['"](jsonwebtoken|jose|aws-jwt-verify)['"]/);
    expect(handlerSrc).not.toMatch(/jwt\.verify\(/);
  });
});

// ---------------------------------------------------------------------------
// 404 on update / delete of non-existent resources for every entity type
// (Requirements 10.5–10.7, 9.10)
//
// Posts are exhaustively covered above. The tests in this section confirm
// that publications, talks, and skill groups also surface 404 when the
// repository raises NotFoundError for a missing id.
// ---------------------------------------------------------------------------

describe('WriteHandler — 404 propagation for publications / talks / skills', () => {
  it('returns 404 on PUT /api/publications/{id} when repository raises NotFoundError', async () => {
    const repo = makeRepoStub({
      updatePublication: async () => {
        throw new NotFoundError('Publication missing not found');
      },
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('PUT /api/publications/{id}', {
        body: { title: 'x' },
        pathParameters: { id: 'missing' },
      }),
    );

    expect(result.statusCode).toBe(404);
    const body = JSON.parse(result.body!);
    expect(body.error.code).toBe('NOT_FOUND');
  });

  it('returns 404 on DELETE /api/publications/{id} when repository raises NotFoundError', async () => {
    const repo = makeRepoStub({
      deletePublication: async () => {
        throw new NotFoundError('Publication missing not found');
      },
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('DELETE /api/publications/{id}', {
        pathParameters: { id: 'missing' },
      }),
    );

    expect(result.statusCode).toBe(404);
  });

  it('returns 404 on PUT /api/talks/{id} when repository raises NotFoundError', async () => {
    const repo = makeRepoStub({
      updateTalk: async () => {
        throw new NotFoundError('Talk missing not found');
      },
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('PUT /api/talks/{id}', {
        body: { year: 2025 },
        pathParameters: { id: 'missing' },
      }),
    );

    expect(result.statusCode).toBe(404);
    const body = JSON.parse(result.body!);
    expect(body.error.code).toBe('NOT_FOUND');
  });

  it('returns 404 on DELETE /api/talks/{id} when repository raises NotFoundError', async () => {
    const repo = makeRepoStub({
      deleteTalk: async () => {
        throw new NotFoundError('Talk missing not found');
      },
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('DELETE /api/talks/{id}', {
        pathParameters: { id: 'missing' },
      }),
    );

    expect(result.statusCode).toBe(404);
  });

  it('returns 404 on DELETE /api/projects/{id} when repository raises NotFoundError', async () => {
    const repo = makeRepoStub({
      deleteProject: async () => {
        throw new NotFoundError('Project missing not found');
      },
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('DELETE /api/projects/{id}', {
        pathParameters: { id: 'missing' },
      }),
    );

    expect(result.statusCode).toBe(404);
  });

  it('returns 404 on PUT /api/skills/{id} when upsertSkillGroup raises NotFoundError', async () => {
    // upsertSkillGroup is the same code path used by both create and update
    // for skill groups; the repository raises NotFoundError when an `id`
    // is supplied that does not match an existing group. The handler
    // forwards the path id into the body unconditionally on PUT, so an
    // unknown id always reaches that error branch.
    const repo = makeRepoStub({
      upsertSkillGroup: async () => {
        throw new NotFoundError('SkillGroup missing not found');
      },
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('PUT /api/skills/{id}', {
        body: { groupName: 'Cloud', skills: ['AWS'], sortOrder: 1 },
        pathParameters: { id: 'missing' },
      }),
    );

    expect(result.statusCode).toBe(404);
    const body = JSON.parse(result.body!);
    expect(body.error.code).toBe('NOT_FOUND');
  });

  it('returns 404 on DELETE /api/skills/{id} when repository raises NotFoundError', async () => {
    const repo = makeRepoStub({
      deleteSkillGroup: async () => {
        throw new NotFoundError('SkillGroup missing not found');
      },
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('DELETE /api/skills/{id}', {
        pathParameters: { id: 'missing' },
      }),
    );

    expect(result.statusCode).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Excerpt propagation on Post create and update (Requirement 8.2)
//
// The repository is responsible for computing the excerpt as the first 200
// characters of the body (see src/lib/excerpt.ts). The handler's job is to
// faithfully surface the repository's result to the caller without
// rewriting or stripping it. These tests stub the repository to compute the
// excerpt the same way the production repository does and verify the
// response body the handler emits matches.
// ---------------------------------------------------------------------------

describe('WriteHandler — excerpt propagation', () => {
  it('propagates the computed excerpt on POST /api/posts (short body)', async () => {
    const body = 'Short body that fits well under the 200-char limit.';
    const expectedExcerpt = computeExcerpt(body);

    const created = postFixture({
      id: 'short',
      slug: 'short',
      body,
      excerpt: expectedExcerpt,
    });
    const repo = makeRepoStub({
      createPost: async (input) => {
        // Sanity check: handler must forward the body verbatim. The
        // repository (in production) is what computes the excerpt — we
        // mirror that here so the assertion below is meaningful.
        expect(input.body).toBe(body);
        return { ...created, excerpt: computeExcerpt(input.body) };
      },
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('POST /api/posts', {
        body: {
          title: 'Short',
          body,
          category: 'Cloud',
          status: 'draft',
        },
      }),
    );

    expect(result.statusCode).toBe(201);
    const responseBody = JSON.parse(result.body!);
    expect(responseBody.excerpt).toBe(expectedExcerpt);
    expect(responseBody.excerpt).toBe(body);
  });

  it('propagates a truncated excerpt on POST /api/posts (long body)', async () => {
    // A body longer than EXCERPT_MAX_LENGTH (200) — confirm the handler
    // surfaces exactly the first 200 chars in the response. We construct
    // the body so the 200th and 201st characters are visibly different,
    // making truncation easy to assert.
    const longBody = 'A'.repeat(EXCERPT_MAX_LENGTH) + 'B'.repeat(50);
    const expectedExcerpt = computeExcerpt(longBody);

    const created = postFixture({
      id: 'long',
      slug: 'long',
      body: longBody,
      excerpt: expectedExcerpt,
    });
    const repo = makeRepoStub({
      createPost: async (input) => ({
        ...created,
        body: input.body,
        excerpt: computeExcerpt(input.body),
      }),
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('POST /api/posts', {
        body: {
          title: 'Long',
          body: longBody,
          category: 'Cloud',
          status: 'draft',
        },
      }),
    );

    expect(result.statusCode).toBe(201);
    const responseBody = JSON.parse(result.body!);
    expect(responseBody.excerpt).toBe(expectedExcerpt);
    expect(responseBody.excerpt.length).toBe(EXCERPT_MAX_LENGTH);
    // First 200 chars are 'A' (the body prefix); the 'B' suffix must not
    // appear in the excerpt.
    expect(responseBody.excerpt).not.toContain('B');
  });

  it('propagates a recomputed excerpt on PUT /api/posts/{id} when the body changes', async () => {
    const previousBody = 'Original body text.';
    const nextBody = 'Updated body text — different and longer than before.';

    const previous = postFixture({
      status: 'draft',
      body: previousBody,
      excerpt: computeExcerpt(previousBody),
    });
    const next = postFixture({
      status: 'draft',
      body: nextBody,
      excerpt: computeExcerpt(nextBody),
    });

    const repo = makeRepoStub({
      getPostById: async () => previous,
      updatePost: async (_id, input) => {
        // The handler must forward the new body verbatim to the repository.
        expect(input.body).toBe(nextBody);
        return { ...next, excerpt: computeExcerpt(input.body!) };
      },
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const result = await handler(
      buildEvent('PUT /api/posts/{id}', {
        body: { body: nextBody },
        pathParameters: { id: 'abc' },
      }),
    );

    expect(result.statusCode).toBe(200);
    const responseBody = JSON.parse(result.body!);
    expect(responseBody.excerpt).toBe(computeExcerpt(nextBody));
    expect(responseBody.excerpt).not.toBe(computeExcerpt(previousBody));
  });
});

// ---------------------------------------------------------------------------
// Request body size guard (audit Fix 2 — High DoS via parseJsonBody)
//
// API Gateway HTTP API forwards bodies up to 10 MB. Without a guard, an
// authenticated caller could force the Lambda to allocate ~30+ MB on each
// request via the JSON.parse pipeline. parseJsonBody (in src/handlers/write.ts)
// rejects bodies > 1 MiB before parsing, with two layers of defense:
//
//   1. A pre-decode check on the `content-length` header (fast-path
//      rejection — no string allocation).
//   2. A post-decode check on `Buffer.byteLength(raw)` so a missing /
//      under-reported content-length cannot bypass the limit.
//
// These tests cover the four cases called out in the audit findings:
//   - 1 MiB exact                     → OK
//   - 1 MiB + 1 byte                  → rejected
//   - missing content-length, small   → OK
//   - content-length lies about size  → caught post-decode
// ---------------------------------------------------------------------------

describe('WriteHandler — request body size guard (audit Fix 2)', () => {
  const MAX_BYTES = 1_048_576;

  // Helper: produce a JSON body whose serialized UTF-8 length is exactly
  // `targetBytes` bytes. We do this by padding a single-field object's
  // string value until the wire length matches.
  function buildBodyOfBytes(targetBytes: number): {
    body: string;
    object: Record<string, string>;
  } {
    // Smallest valid JSON wrapper: `{"p":""}` is 8 bytes — leaves headroom
    // for at least targetBytes - 8 chars in the value.
    const wrapperBytes = Buffer.byteLength('{"p":""}', 'utf8');
    const padLength = targetBytes - wrapperBytes;
    if (padLength < 0) {
      throw new Error(`targetBytes=${targetBytes} is too small`);
    }
    const value = 'a'.repeat(padLength);
    const object = { p: value };
    const body = JSON.stringify(object);
    if (Buffer.byteLength(body, 'utf8') !== targetBytes) {
      throw new Error('failed to construct body of exact size');
    }
    return { body, object };
  }

  it('accepts a body exactly at the 1 MiB limit', async () => {
    const created = projectFixture({ id: 'limit-ok' });
    const createSpy = vi.fn(async () => created);
    const repo = makeRepoStub({
      createProject: createSpy as unknown as Repository['createProject'],
    });

    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    const { body } = buildBodyOfBytes(MAX_BYTES);
    const event = buildEvent('POST /api/projects', { rawBody: body });
    event.headers = {
      ...event.headers,
      'content-length': String(MAX_BYTES),
    };

    const result = await handler(event);

    // The body is gibberish from the validator's perspective, but the size
    // guard MUST not have rejected it — we expect either a 201 (if the
    // stubbed repo accepts it, as we configured here) or a downstream
    // validation error mentioning fields, but never the body-size message.
    expect(result.statusCode).toBe(201);
    expect(createSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects a body 1 byte over the 1 MiB limit (content-length declared)', async () => {
    const handler = createHandler({
      getRepository: () => makeRepoStub(),
      getInvalidator: () => makeInvalidatorStub(),
    });

    const { body } = buildBodyOfBytes(MAX_BYTES + 1);
    const event = buildEvent('POST /api/projects', { rawBody: body });
    event.headers = {
      ...event.headers,
      'content-length': String(MAX_BYTES + 1),
    };

    const result = await handler(event);

    expect(result.statusCode).toBe(400);
    const responseBody = JSON.parse(result.body!);
    expect(responseBody.error.code).toBe('VALIDATION_ERROR');
    expect(responseBody.error.message).toMatch(/1\s*MiB|1\s*MB|exceed/i);
  });

  it('accepts a small body when content-length is missing', async () => {
    const created = projectFixture({ id: 'no-cl' });
    const repo = makeRepoStub({
      createProject: async () => created,
    });
    const handler = createHandler({
      getRepository: () => repo,
      getInvalidator: () => makeInvalidatorStub(),
    });

    // No content-length header — emulating an HTTP/1.0-style call or a
    // chunked-encoded body. The guard should fall through to the
    // post-decode check, which sees a small body and lets it through.
    const result = await handler(
      buildEvent('POST /api/projects', {
        body: {
          title: 't',
          description: 'd',
          techStack: ['ts'],
          githubUrl: 'https://github.com/example/repo',
        },
      }),
    );

    expect(result.statusCode).toBe(201);
  });

  it('catches an oversized body when content-length lies about the size (post-decode check)', async () => {
    const handler = createHandler({
      getRepository: () => makeRepoStub(),
      getInvalidator: () => makeInvalidatorStub(),
    });

    // Construct a body of MAX_BYTES + 1024 bytes but advertise it as 100
    // bytes via content-length. The pre-decode check passes, the
    // post-decode check must catch it.
    const { body } = buildBodyOfBytes(MAX_BYTES + 1024);
    const event = buildEvent('POST /api/projects', { rawBody: body });
    event.headers = {
      ...event.headers,
      'content-length': '100',
    };

    const result = await handler(event);

    expect(result.statusCode).toBe(400);
    const responseBody = JSON.parse(result.body!);
    expect(responseBody.error.code).toBe('VALIDATION_ERROR');
    expect(responseBody.error.message).toMatch(/1\s*MiB|1\s*MB|exceed/i);
  });

  it('catches an oversized base64-encoded body via the post-decode check', async () => {
    // base64 inflates payload size by ~33%, so a 1 MiB decoded body is
    // ~1.4 MB on the wire. The content-length on the encoded form is
    // larger than MAX_BYTES, but the pre-decode check would only catch
    // bodies whose declared content-length exceeds the limit. To exercise
    // the post-decode path specifically, we omit content-length and rely
    // on Buffer.byteLength of the decoded UTF-8 string to trigger the
    // rejection.
    const handler = createHandler({
      getRepository: () => makeRepoStub(),
      getInvalidator: () => makeInvalidatorStub(),
    });

    const { body } = buildBodyOfBytes(MAX_BYTES + 1024);
    const encoded = Buffer.from(body, 'utf8').toString('base64');

    const result = await handler(
      buildEvent('POST /api/projects', {
        rawBody: encoded,
        isBase64Encoded: true,
      }),
    );

    expect(result.statusCode).toBe(400);
    const responseBody = JSON.parse(result.body!);
    expect(responseBody.error.code).toBe('VALIDATION_ERROR');
    expect(responseBody.error.message).toMatch(/1\s*MiB|1\s*MB|exceed/i);
  });
});
