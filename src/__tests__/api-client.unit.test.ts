import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ApiError,
  ApiNotFoundError,
  ApiSlugConflictError,
  ApiUnauthorizedError,
  ApiValidationError,
  createApiClient,
} from '../lib/api-client';
import type {
  CreatePostInput,
  CreateProjectInput,
  CreatePublicationInput,
  CreateTalkInput,
} from '../types/index';

/**
 * Unit tests for the typed API client.
 *
 * Validates Requirements: 9.1, 11.7, 11.8, 15.5
 *
 * Coverage:
 *  - Read methods do not include `Authorization` headers, even when a token
 *    is present in `sessionStorage`.
 *  - Write methods attach `Authorization: Bearer <token>` from
 *    `sessionStorage`, and short-circuit with `ApiUnauthorizedError` when no
 *    token is stored.
 *  - 4xx responses with `{ error: { code, message } }` bodies map to the
 *    appropriate typed error subclass (`ApiValidationError`,
 *    `ApiUnauthorizedError`, `ApiNotFoundError`, `ApiSlugConflictError`).
 *  - Network failures (e.g. `fetch` throwing `TypeError`) are wrapped in a
 *    generic `ApiError` with code `NETWORK_ERROR` so the UI never sees a
 *    raw fetch error.
 */

const BASE_URL = 'https://api.example.test';

interface FetchCall {
  url: string;
  init: RequestInit;
}

function buildJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function buildEmptyResponse(status: number): Response {
  return new Response(null, { status });
}

function setupFetchStub(handler: (call: FetchCall) => Response | Promise<Response>) {
  const calls: FetchCall[] = [];
  const stub = vi.fn(async (url: string | URL, init: RequestInit = {}) => {
    const call: FetchCall = { url: String(url), init };
    calls.push(call);
    return handler(call);
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.fetch = stub as unknown as typeof globalThis.fetch;
  return { calls, stub };
}

interface StubStorage {
  store: Record<string, string>;
}

function setupSessionStorage(initial: Record<string, string> = {}): StubStorage {
  const stub: StubStorage = { store: { ...initial } };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (globalThis as any).sessionStorage = {
    getItem: (key: string) =>
      Object.prototype.hasOwnProperty.call(stub.store, key)
        ? stub.store[key]
        : null,
    setItem: (key: string, value: string) => {
      stub.store[key] = value;
    },
    removeItem: (key: string) => {
      delete stub.store[key];
    },
    clear: () => {
      stub.store = {};
    },
  };
  return stub;
}

function clearSessionStorage(): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (globalThis as any).sessionStorage;
}

beforeEach(() => {
  vi.restoreAllMocks();
  clearSessionStorage();
});

afterEach(() => {
  vi.restoreAllMocks();
  clearSessionStorage();
});

// ---------------------------------------------------------------------------
// Read methods — no auth header
// ---------------------------------------------------------------------------

describe('ApiClient — read methods (no auth)', () => {
  it('getPosts does not include Authorization even when a token is present', async () => {
    setupSessionStorage({ idToken: 'should-not-be-sent' });
    const { calls } = setupFetchStub(() =>
      buildJsonResponse(200, {
        items: [],
        pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
      }),
    );
    const client = createApiClient({ baseUrl: BASE_URL });

    await client.getPosts();

    expect(calls.length).toBe(1);
    expect(calls[0]!.url).toBe(`${BASE_URL}/posts`);
    const headers = (calls[0]!.init.headers ?? {}) as Record<string, string>;
    expect(headers['Authorization']).toBeUndefined();
  });

  it('getPosts forwards category, page, and limit as query params', async () => {
    const { calls } = setupFetchStub(() =>
      buildJsonResponse(200, {
        items: [],
        pagination: { page: 2, limit: 5, total: 0, totalPages: 0 },
      }),
    );
    const client = createApiClient({ baseUrl: BASE_URL });

    await client.getPosts({ category: 'AI', page: 2, limit: 5 });

    expect(calls.length).toBe(1);
    expect(calls[0]!.url).toBe(
      `${BASE_URL}/posts?category=AI&page=2&limit=5`,
    );
  });

  it('getPost, getProjects, getPublications, getTalks, getSkills omit Authorization', async () => {
    setupSessionStorage({ idToken: 'present-but-unused' });
    const { calls } = setupFetchStub((call) => {
      if (call.url.endsWith('/posts/hello')) {
        return buildJsonResponse(200, { id: 'p1', slug: 'hello' });
      }
      return buildJsonResponse(200, []);
    });
    const client = createApiClient({ baseUrl: BASE_URL });

    await client.getPost('hello');
    await client.getProjects();
    await client.getPublications();
    await client.getTalks();
    await client.getSkills();

    expect(calls.length).toBe(5);
    for (const call of calls) {
      const headers = (call.init.headers ?? {}) as Record<string, string>;
      expect(headers['Authorization']).toBeUndefined();
    }
  });

  it('trailing slash on baseUrl is normalised', async () => {
    const { calls } = setupFetchStub(() => buildJsonResponse(200, []));
    const client = createApiClient({ baseUrl: `${BASE_URL}/` });

    await client.getProjects();
    expect(calls[0]!.url).toBe(`${BASE_URL}/projects`);
  });
});

// ---------------------------------------------------------------------------
// Write methods — Authorization header
// ---------------------------------------------------------------------------

describe('ApiClient — write methods (auth required)', () => {
  it('createPost attaches Authorization: Bearer <token> from sessionStorage', async () => {
    setupSessionStorage({ idToken: 'jwt-from-cognito' });
    const { calls } = setupFetchStub(() =>
      buildJsonResponse(201, {
        id: 'new-id',
        slug: 'new-post',
        title: 'New Post',
      }),
    );
    const client = createApiClient({ baseUrl: BASE_URL });
    const input: CreatePostInput = {
      title: 'New Post',
      body: 'body',
      category: 'AI',
      status: 'draft',
    };

    await client.createPost(input);

    expect(calls.length).toBe(1);
    expect(calls[0]!.init.method).toBe('POST');
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer jwt-from-cognito');
    expect(headers['Content-Type']).toBe('application/json');
    expect(calls[0]!.init.body).toBe(JSON.stringify(input));
  });

  it('updatePost, deletePost, createProject, etc. all attach Bearer token', async () => {
    setupSessionStorage({ idToken: 'token-xyz' });
    const { calls } = setupFetchStub((call) => {
      if (call.init.method === 'DELETE') return buildEmptyResponse(204);
      return buildJsonResponse(200, { id: '1' });
    });
    const client = createApiClient({ baseUrl: BASE_URL });

    await client.updatePost('p1', { title: 'updated' });
    await client.deletePost('p1');
    await client.createProject({
      title: 't',
      description: 'd',
      techStack: ['a'],
      githubUrl: 'https://github.com/x/y',
    } satisfies CreateProjectInput);
    await client.updateProject('proj1', { title: 'new' });
    await client.deleteProject('proj1');
    await client.createPublication({
      title: 't',
      venue: 'v',
      publishedDate: '2024-01-01',
      externalUrl: 'https://x',
    } satisfies CreatePublicationInput);
    await client.updatePublication('pub1', { title: 'new' });
    await client.deletePublication('pub1');
    await client.createTalk({
      eventName: 'e',
      sessionTitle: 's',
      year: 2024,
      description: 'd',
    } satisfies CreateTalkInput);
    await client.updateTalk('t1', { description: 'new' });
    await client.deleteTalk('t1');
    await client.upsertSkillGroup({
      groupName: 'Cloud',
      skills: ['AWS'],
      sortOrder: 1,
    });
    await client.upsertSkillGroup({
      id: 'sg1',
      groupName: 'Cloud',
      skills: ['AWS'],
      sortOrder: 1,
    });
    await client.deleteSkillGroup('sg1');

    expect(calls.length).toBe(14);
    for (const call of calls) {
      const headers = (call.init.headers ?? {}) as Record<string, string>;
      expect(headers['Authorization']).toBe('Bearer token-xyz');
    }
  });

  it('upsertSkillGroup uses POST when no id is supplied, PUT when id is supplied', async () => {
    setupSessionStorage({ idToken: 'token' });
    const { calls } = setupFetchStub(() =>
      buildJsonResponse(200, { id: 'sg1' }),
    );
    const client = createApiClient({ baseUrl: BASE_URL });

    await client.upsertSkillGroup({
      groupName: 'Cloud',
      skills: ['AWS'],
      sortOrder: 1,
    });
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.url).toBe(`${BASE_URL}/skills`);

    await client.upsertSkillGroup({
      id: 'sg1',
      groupName: 'Cloud',
      skills: ['AWS'],
      sortOrder: 1,
    });
    expect(calls[1]!.init.method).toBe('PUT');
    expect(calls[1]!.url).toBe(`${BASE_URL}/skills/sg1`);
  });

  it('throws ApiUnauthorizedError before fetching when no token is stored', async () => {
    // No session storage set up at all (SSR-safe path).
    const { stub } = setupFetchStub(() => buildJsonResponse(200, {}));
    const client = createApiClient({ baseUrl: BASE_URL });

    await expect(
      client.createPost({
        title: 't',
        body: 'b',
        category: 'AI',
        status: 'draft',
      }),
    ).rejects.toBeInstanceOf(ApiUnauthorizedError);
    expect(stub).not.toHaveBeenCalled();
  });

  it('throws ApiUnauthorizedError when token key exists but is null', async () => {
    setupSessionStorage(); // empty store
    const { stub } = setupFetchStub(() => buildJsonResponse(200, {}));
    const client = createApiClient({ baseUrl: BASE_URL });

    await expect(client.deletePost('any')).rejects.toBeInstanceOf(
      ApiUnauthorizedError,
    );
    expect(stub).not.toHaveBeenCalled();
  });

  it('returns undefined for 204 No Content responses', async () => {
    setupSessionStorage({ idToken: 'token' });
    setupFetchStub(() => buildEmptyResponse(204));
    const client = createApiClient({ baseUrl: BASE_URL });

    const result = await client.deletePost('post-id');
    expect(result).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Typed error mapping from API error response shape
// ---------------------------------------------------------------------------

describe('ApiClient — typed error mapping', () => {
  it('maps 400 + VALIDATION_ERROR to ApiValidationError', async () => {
    setupSessionStorage({ idToken: 'token' });
    setupFetchStub(() =>
      buildJsonResponse(400, {
        error: { code: 'VALIDATION_ERROR', message: 'title is required' },
      }),
    );
    const client = createApiClient({ baseUrl: BASE_URL });

    await expect(
      client.createPost({
        title: '',
        body: '',
        category: 'AI',
        status: 'draft',
      }),
    ).rejects.toMatchObject({
      name: 'ApiValidationError',
      code: 'VALIDATION_ERROR',
      status: 400,
      message: 'title is required',
    });

    await expect(
      client.createPost({
        title: '',
        body: '',
        category: 'AI',
        status: 'draft',
      }),
    ).rejects.toBeInstanceOf(ApiValidationError);
  });

  it('maps 401 to ApiUnauthorizedError', async () => {
    setupSessionStorage({ idToken: 'token' });
    setupFetchStub(() =>
      buildJsonResponse(401, {
        error: { code: 'UNAUTHORIZED', message: 'token expired' },
      }),
    );
    const client = createApiClient({ baseUrl: BASE_URL });

    await expect(
      client.updatePost('id', { title: 'x' }),
    ).rejects.toBeInstanceOf(ApiUnauthorizedError);
  });

  it('maps 404 to ApiNotFoundError', async () => {
    setupFetchStub(() =>
      buildJsonResponse(404, {
        error: { code: 'NOT_FOUND', message: 'no such slug' },
      }),
    );
    const client = createApiClient({ baseUrl: BASE_URL });

    await expect(client.getPost('missing')).rejects.toBeInstanceOf(
      ApiNotFoundError,
    );
  });

  it('maps 409 to ApiSlugConflictError', async () => {
    setupSessionStorage({ idToken: 'token' });
    setupFetchStub(() =>
      buildJsonResponse(409, {
        error: { code: 'SLUG_CONFLICT', message: 'slug in use' },
      }),
    );
    const client = createApiClient({ baseUrl: BASE_URL });

    await expect(
      client.createPost({
        title: 'taken',
        body: 'b',
        category: 'AI',
        status: 'published',
      }),
    ).rejects.toBeInstanceOf(ApiSlugConflictError);
  });

  it('maps unexpected 500 status to a generic ApiError carrying the body code', async () => {
    setupFetchStub(() =>
      buildJsonResponse(500, {
        error: { code: 'INTERNAL_ERROR', message: 'oops' },
      }),
    );
    const client = createApiClient({ baseUrl: BASE_URL });

    const promise = client.getProjects();
    await expect(promise).rejects.toBeInstanceOf(ApiError);
    await expect(promise).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      status: 500,
      message: 'oops',
    });
  });

  it('handles malformed error bodies without leaking raw fetch details', async () => {
    setupFetchStub(() =>
      buildJsonResponse(500, { unexpected: 'shape' }),
    );
    const client = createApiClient({ baseUrl: BASE_URL });

    const promise = client.getProjects();
    await expect(promise).rejects.toBeInstanceOf(ApiError);
    await expect(promise).rejects.toMatchObject({
      status: 500,
      // Falls back to a body-preview message because the JSON body is not
      // the standard `{ error: { code, message } }` shape. The raw text is
      // included so ops can see what the server actually returned.
      message: expect.stringContaining('Request failed:'),
    });
  });

  it('parses JSON error bodies even when Content-Type is missing', async () => {
    // Some misbehaving gateways return JSON without the application/json
    // header. The client falls back on a `{` / `[` shape sniff so the
    // structured error is still surfaced.
    const stub = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          error: { code: 'NOT_FOUND', message: 'no such slug' },
        }),
        {
          status: 404,
          headers: { 'Content-Type': 'text/plain' },
        },
      );
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    globalThis.fetch = stub as unknown as typeof globalThis.fetch;
    const client = createApiClient({ baseUrl: BASE_URL });

    await expect(client.getPost('missing')).rejects.toMatchObject({
      name: 'ApiNotFoundError',
      code: 'NOT_FOUND',
      status: 404,
      message: 'no such slug',
    });
  });

  it('includes raw text body preview for non-JSON 5xx responses', async () => {
    const stub = vi.fn(async () => {
      return new Response('Service Unavailable: rate limit exceeded', {
        status: 503,
        headers: { 'Content-Type': 'text/plain' },
      });
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    globalThis.fetch = stub as unknown as typeof globalThis.fetch;
    const client = createApiClient({ baseUrl: BASE_URL });

    const promise = client.getProjects();
    await expect(promise).rejects.toBeInstanceOf(ApiError);
    await expect(promise).rejects.toMatchObject({
      status: 503,
      message: expect.stringContaining(
        'Service Unavailable: rate limit exceeded',
      ),
    });
  });

  it('caps non-JSON error body previews at 200 characters', async () => {
    const longText = 'X'.repeat(500);
    const stub = vi.fn(async () => {
      return new Response(longText, {
        status: 502,
        headers: { 'Content-Type': 'text/html' },
      });
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    globalThis.fetch = stub as unknown as typeof globalThis.fetch;
    const client = createApiClient({ baseUrl: BASE_URL });

    const promise = client.getProjects();
    await expect(promise).rejects.toMatchObject({
      status: 502,
    });
    await promise.catch((err: unknown) => {
      const message = (err as Error).message;
      // 200-char cap + ellipsis suffix; total length must be bounded.
      expect(message.length).toBeLessThan(longText.length);
      expect(message).toContain('XXXXX');
    });
  });
});

// ---------------------------------------------------------------------------
// 401 → refresh → retry-once policy (admin requests only)
// ---------------------------------------------------------------------------

describe('ApiClient — 401 refresh + retry policy', () => {
  it('retries an admin request once after a 401 and returns the retry payload on success', async () => {
    setupSessionStorage({ idToken: 'expired-token' });
    let callCount = 0;
    const stub = vi.fn(async (_url, _init: RequestInit = {}) => {
      callCount += 1;
      if (callCount === 1) {
        return buildJsonResponse(401, {
          error: { code: 'UNAUTHORIZED', message: 'token expired' },
        });
      }
      return buildJsonResponse(200, {
        id: 'post-1',
        slug: 'after-refresh',
      });
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    globalThis.fetch = stub as unknown as typeof globalThis.fetch;

    const refreshToken = vi.fn(async () => {
      // Simulate auth.refreshToken rotating the stored token.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (globalThis as any).sessionStorage.setItem('idToken', 'fresh-token');
    });

    const client = createApiClient({ baseUrl: BASE_URL, refreshToken });

    const result = await client.updatePost('post-1', { title: 't' });

    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(callCount).toBe(2);
    expect(result).toMatchObject({ id: 'post-1' });

    // The retry attempt picks up the rotated token from sessionStorage.
    const headers = stub.mock.calls[1]![1]!.headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer fresh-token');
  });

  it('throws the original ApiUnauthorizedError when the retry also returns 401', async () => {
    setupSessionStorage({ idToken: 'expired-token' });
    const stub = vi.fn(async () =>
      buildJsonResponse(401, {
        error: { code: 'UNAUTHORIZED', message: 'still bad' },
      }),
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    globalThis.fetch = stub as unknown as typeof globalThis.fetch;

    const refreshToken = vi.fn(async () => {
      // Refresh succeeds but the new token is also rejected by the API.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (globalThis as any).sessionStorage.setItem('idToken', 'still-bad');
    });

    const client = createApiClient({ baseUrl: BASE_URL, refreshToken });

    await expect(
      client.updatePost('p1', { title: 't' }),
    ).rejects.toBeInstanceOf(ApiUnauthorizedError);
    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(stub).toHaveBeenCalledTimes(2);
  });

  it('surfaces the original 401 when refreshToken itself rejects', async () => {
    setupSessionStorage({ idToken: 'expired-token' });
    const stub = vi.fn(async () =>
      buildJsonResponse(401, {
        error: { code: 'UNAUTHORIZED', message: 'token expired' },
      }),
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    globalThis.fetch = stub as unknown as typeof globalThis.fetch;

    const refreshToken = vi.fn(async () => {
      throw new Error('refresh broken');
    });

    const client = createApiClient({ baseUrl: BASE_URL, refreshToken });

    await expect(
      client.updatePost('p1', { title: 't' }),
    ).rejects.toBeInstanceOf(ApiUnauthorizedError);
    // Network was hit once (initial attempt). No retry after refresh failure.
    expect(stub).toHaveBeenCalledTimes(1);
    expect(refreshToken).toHaveBeenCalledTimes(1);
  });

  it('does not retry public read methods on a 401', async () => {
    const stub = vi.fn(async () =>
      buildJsonResponse(401, {
        error: { code: 'UNAUTHORIZED', message: 'unexpected' },
      }),
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    globalThis.fetch = stub as unknown as typeof globalThis.fetch;
    const refreshToken = vi.fn();

    const client = createApiClient({ baseUrl: BASE_URL, refreshToken });

    await expect(client.getProjects()).rejects.toBeInstanceOf(
      ApiUnauthorizedError,
    );
    expect(refreshToken).not.toHaveBeenCalled();
    expect(stub).toHaveBeenCalledTimes(1);
  });

  it('never retries when no refreshToken hook is configured', async () => {
    setupSessionStorage({ idToken: 'token' });
    const stub = vi.fn(async () =>
      buildJsonResponse(401, {
        error: { code: 'UNAUTHORIZED', message: 'bad' },
      }),
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    globalThis.fetch = stub as unknown as typeof globalThis.fetch;

    const client = createApiClient({ baseUrl: BASE_URL });

    await expect(
      client.updatePost('p1', { title: 't' }),
    ).rejects.toBeInstanceOf(ApiUnauthorizedError);
    expect(stub).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Network failures
// ---------------------------------------------------------------------------

describe('ApiClient — network failures', () => {
  it('wraps a thrown TypeError from fetch into a generic ApiError(NETWORK_ERROR)', async () => {
    // Stub fetch to reject with a TypeError, the typical browser network failure.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof globalThis.fetch;

    const client = createApiClient({ baseUrl: BASE_URL });

    const promise = client.getProjects();
    await expect(promise).rejects.toBeInstanceOf(ApiError);
    await expect(promise).rejects.not.toBeInstanceOf(TypeError);
    await expect(promise).rejects.toMatchObject({
      name: 'ApiError',
      code: 'NETWORK_ERROR',
      status: 0,
      message: 'Network request failed',
    });
  });

  it('wraps fetch failures on write methods too', async () => {
    setupSessionStorage({ idToken: 'token' });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError('socket hang up');
    }) as unknown as typeof globalThis.fetch;

    const client = createApiClient({ baseUrl: BASE_URL });

    const promise = client.deletePost('p1');
    await expect(promise).rejects.toBeInstanceOf(ApiError);
    await expect(promise).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      status: 0,
    });
  });
});
