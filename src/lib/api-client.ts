/**
 * Typed API client for the site's Content API.
 *
 * Implements the `ApiClient` interface defined in the design document.
 *
 *  - Public read methods (`getPosts`, `getPost`, `getProjects`,
 *    `getPublications`, `getTalks`, `getSkills`) issue plain `fetch` calls
 *    with no `Authorization` header.
 *  - Admin write methods (create/update/delete + `upsertSkillGroup`) read a
 *    Cognito ID token from `sessionStorage` and attach it as
 *    `Authorization: Bearer <token>`. If the token is missing, the call
 *    short-circuits with an `ApiUnauthorizedError` and never touches the
 *    network.
 *  - All error paths surface typed `ApiError` subclasses derived from the
 *    standard `{ error: { code, message } }` response shape. Raw `fetch`
 *    failures (network errors, JSON parse errors) are wrapped in a generic
 *    `ApiError` with code `NETWORK_ERROR` so the UI never sees a raw
 *    `TypeError` or stack trace.
 *  - `sessionStorage` access is SSR-safe: when `sessionStorage` is not
 *    available (Node, server-side Next.js render) `getStoredToken` returns
 *    `null`.
 *
 * Requirements: 9.1, 11.7, 11.8, 15.5
 */

import type {
  ApiError as ApiErrorResponseShape,
  CreatePostInput,
  CreateProjectInput,
  CreatePublicationInput,
  CreateSeriesInput,
  CreateTalkInput,
  PaginatedResponse,
  PresignUploadInput,
  PresignUploadResult,
  Post,
  Project,
  Publication,
  Resume,
  ResumeInput,
  Series,
  SeriesWithPosts,
  SiteProfile,
  SiteProfileInput,
  SkillGroup,
  SkillGroupInput,
  Talk,
  UpdatePostInput,
  UpdateProjectInput,
  UpdatePublicationInput,
  UpdateSeriesInput,
  UpdateTalkInput,
} from '../types/index';

// ---------------------------------------------------------------------------
// Error types
// ---------------------------------------------------------------------------

/**
 * Codes surfaced on `ApiError` instances. Matches the union in the shared
 * `ApiError` response shape, plus a `NETWORK_ERROR` value used for wrapped
 * fetch failures that never reached the API.
 */
export type ApiErrorCode =
  | 'SLUG_CONFLICT'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'INTERNAL_ERROR'
  | 'NETWORK_ERROR';

/**
 * Base error class thrown by the API client. The `status` field is `0` for
 * wrapped network errors that never received a response.
 */
export class ApiError extends Error {
  public readonly code: ApiErrorCode;
  public readonly status: number;

  constructor(code: ApiErrorCode, message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

/** 401 — missing or invalid Cognito token. */
export class ApiUnauthorizedError extends ApiError {
  constructor(message: string = 'Authentication required') {
    super('UNAUTHORIZED', message, 401);
    this.name = 'ApiUnauthorizedError';
  }
}

/** 404 — resource not found. */
export class ApiNotFoundError extends ApiError {
  constructor(message: string = 'Not found') {
    super('NOT_FOUND', message, 404);
    this.name = 'ApiNotFoundError';
  }
}

/** 409 — slug already in use by another post. */
export class ApiSlugConflictError extends ApiError {
  constructor(message: string = 'Slug already in use') {
    super('SLUG_CONFLICT', message, 409);
    this.name = 'ApiSlugConflictError';
  }
}

/** 400 — request body or parameters failed validation. */
export class ApiValidationError extends ApiError {
  constructor(message: string = 'Validation error') {
    super('VALIDATION_ERROR', message, 400);
    this.name = 'ApiValidationError';
  }
}

// ---------------------------------------------------------------------------
// Public client interface
// ---------------------------------------------------------------------------

/**
 * Typed client surface for the Content API. The shape mirrors the interface
 * in `design.md` so that consumers can depend on this contract.
 */
export interface ApiClient {
  // Public reads (no auth)
  getPosts(params?: {
    category?: string;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResponse<Post>>;
  getPost(slug: string): Promise<Post>;
  getProjects(): Promise<Project[]>;
  getPublications(): Promise<Publication[]>;
  getTalks(): Promise<Talk[]>;
  getSkills(): Promise<SkillGroup[]>;

  /**
   * Admin-only list of every post regardless of status (drafts, published,
   * unpublished). Hits `GET /api/admin/posts`, which is gated by the
   * Cognito JWT authorizer at API Gateway. Pagination params mirror
   * {@link ApiClient.getPosts}.
   */
  getAdminPosts(params?: {
    page?: number;
    limit?: number;
  }): Promise<PaginatedResponse<Post>>;

  // Admin writes (require JWT)
  createPost(data: CreatePostInput): Promise<Post>;
  updatePost(id: string, data: UpdatePostInput): Promise<Post>;
  deletePost(id: string): Promise<void>;
  createProject(data: CreateProjectInput): Promise<Project>;
  updateProject(id: string, data: UpdateProjectInput): Promise<Project>;
  deleteProject(id: string): Promise<void>;
  createPublication(data: CreatePublicationInput): Promise<Publication>;
  updatePublication(
    id: string,
    data: UpdatePublicationInput,
  ): Promise<Publication>;
  deletePublication(id: string): Promise<void>;
  createTalk(data: CreateTalkInput): Promise<Talk>;
  updateTalk(id: string, data: UpdateTalkInput): Promise<Talk>;
  deleteTalk(id: string): Promise<void>;
  upsertSkillGroup(data: SkillGroupInput): Promise<SkillGroup>;
  deleteSkillGroup(id: string): Promise<void>;

  // Series (public reads + admin writes)
  getSeries(): Promise<Series[]>;
  getSeriesBySlug(slug: string): Promise<SeriesWithPosts>;
  getAdminSeriesPosts(seriesId: string): Promise<Post[]>;
  createSeries(data: CreateSeriesInput): Promise<Series>;
  updateSeries(id: string, data: UpdateSeriesInput): Promise<Series>;
  deleteSeries(id: string): Promise<void>;

  // SiteProfile + Resume singletons
  getSiteProfile(): Promise<SiteProfile>;
  upsertSiteProfile(data: SiteProfileInput): Promise<SiteProfile>;
  getResume(): Promise<Resume>;
  upsertResume(data: ResumeInput): Promise<Resume>;

  // Presigned uploads
  createPresignedUpload(data: PresignUploadInput): Promise<PresignUploadResult>;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Storage key used for the Cognito ID token in `sessionStorage`. Mirrors the
 * key written by the auth module (Task 12.1) so reads here stay in sync.
 */
const TOKEN_STORAGE_KEY = 'idToken';

/**
 * Hard cap on the length of raw error-body text included in error messages.
 * Avoids dumping multi-MB upstream payloads (e.g. an HTML 502 from a
 * misbehaving gateway) into the user-facing error surface while still
 * leaving enough context for ops debugging.
 */
const ERROR_TEXT_PREVIEW_LIMIT = 200;

/**
 * SSR-safe accessor for the ID token. Returns `null` when `sessionStorage`
 * is not available (server-side render, Lambda runtime, or missing browser
 * storage permission).
 */
function getStoredToken(): string | null {
  const g = globalThis as {
    sessionStorage?: { getItem(key: string): string | null };
  };
  if (!g.sessionStorage) return null;
  try {
    return g.sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Build a `?key=value&...` query string, omitting entries whose value is
 * `undefined`, `null`, or empty string. Returns `''` when no entries remain.
 */
function buildQueryString(
  params: Record<string, string | number | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    search.set(k, String(v));
  }
  const s = search.toString();
  return s === '' ? '' : `?${s}`;
}

/**
 * Type guard for the standard `{ error: { code, message } }` response body.
 */
function isErrorResponseShape(value: unknown): value is ApiErrorResponseShape {
  if (typeof value !== 'object' || value === null) return false;
  const outer = value as { error?: unknown };
  if (typeof outer.error !== 'object' || outer.error === null) return false;
  const inner = outer.error as { code?: unknown; message?: unknown };
  return (
    typeof inner.code === 'string' && typeof inner.message === 'string'
  );
}

/**
 * Heuristic: a response body that begins with `{` or `[` (after leading
 * whitespace) is *probably* JSON. We rely on this in addition to the
 * `Content-Type` header so that misbehaving gateways or origin services
 * that return a JSON error body without a `application/json` content type
 * still surface the structured `{ error: { code, message } }` shape.
 */
function looksLikeJson(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') continue;
    return ch === '{' || ch === '[';
  }
  return false;
}

/**
 * Truncate a raw response body for safe inclusion in an error message.
 * Strips control characters that would mangle log output and caps the
 * length at {@link ERROR_TEXT_PREVIEW_LIMIT} characters.
 */
function summarizeBodyText(text: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = text.replace(/[\u0000-\u001F\u007F]+/g, ' ').trim();
  if (cleaned.length <= ERROR_TEXT_PREVIEW_LIMIT) return cleaned;
  return `${cleaned.slice(0, ERROR_TEXT_PREVIEW_LIMIT)}…`;
}

/**
 * Map an HTTP error response to the most specific `ApiError` subclass.
 * Falls back to a generic `ApiError` for unknown status codes.
 *
 * `body` is the parsed JSON payload when the response was JSON-shaped, or
 * `null` otherwise. `rawText` is the raw response body text used as a
 * last-resort message source for non-JSON 4xx/5xx responses (rate-limit
 * plain-text, gateway HTML, etc.). Internal stack traces are never
 * exposed — only the response body the upstream chose to return.
 */
function errorFromResponse(
  status: number,
  body: unknown,
  rawText: string,
): ApiError {
  let code: ApiErrorCode = 'INTERNAL_ERROR';
  let message = 'Request failed';
  if (isErrorResponseShape(body)) {
    code = body.error.code;
    message = body.error.message;
  } else {
    const preview = summarizeBodyText(rawText);
    if (preview) {
      message = `Request failed: ${preview}`;
    }
  }

  switch (status) {
    case 400:
      return new ApiValidationError(message);
    case 401:
      return new ApiUnauthorizedError(message);
    case 404:
      return new ApiNotFoundError(message);
    case 409:
      return new ApiSlugConflictError(message);
    default:
      return new ApiError(code, message, status);
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  auth?: boolean;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Optional dependency: a function that refreshes the stored Cognito tokens.
 * Invoked exactly once per admin request that comes back with a 401 on the
 * first attempt. When omitted, the client falls back to the previous
 * behavior of immediately surfacing the 401 to the caller.
 */
export type RefreshTokenFn = () => Promise<void>;

/**
 * Create a typed `ApiClient` against the given base URL. The base URL is
 * trimmed of any trailing slashes so concatenated paths like `/posts` join
 * cleanly regardless of how the caller specified the base.
 *
 * 401 retry policy (admin requests only):
 *   - When `refreshToken` is provided AND a request marked `auth: true`
 *     responds with HTTP 401 on the first attempt, the client calls
 *     `refreshToken()` once, re-reads the (now-rotated) token from
 *     `sessionStorage`, and retries the request a single time.
 *   - If `refreshToken()` itself rejects, the original 401 is surfaced
 *     unchanged — refresh failures must not leak as a different error
 *     class.
 *   - If the retry also returns 401, the retry's `ApiUnauthorizedError`
 *     is thrown — there's no further fallback.
 *   - Public reads (`auth: false`) never retry.
 *
 * The retry exists because there is an inherent race between the auth
 * module's pre-flight `refreshToken()` call (driven by the JWT exp claim)
 * and API Gateway's own JWT verification. A token that passes the local
 * exp check by a few seconds can still be rejected by the authorizer if
 * the request crosses the boundary mid-flight; without a retry every such
 * race manifests as a hard sign-out.
 */
export function createApiClient({
  baseUrl,
  refreshToken,
}: {
  baseUrl: string;
  refreshToken?: RefreshTokenFn;
}): ApiClient {
  const trimmedBase = baseUrl.replace(/\/+$/, '');

  /**
   * Issue a single network request. Centralizes header construction, body
   * serialization, error mapping, and (when invoked from `request`) the
   * 401-retry pre-flight check.
   */
  async function attempt(
    path: string,
    opts: RequestOptions,
  ): Promise<{ ok: true; payload: unknown } | { ok: false; error: ApiError }> {
    const { method = 'GET', body, auth = false } = opts;
    const headers: Record<string, string> = {};

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    if (auth) {
      const token = getStoredToken();
      if (!token) {
        return {
          ok: false,
          error: new ApiUnauthorizedError('Missing authentication token'),
        };
      }
      headers['Authorization'] = `Bearer ${token}`;
    }

    const init: RequestInit = { method, headers };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
    }

    let response: Response;
    try {
      response = await globalThis.fetch(`${trimmedBase}${path}`, init);
    } catch {
      // Wrap any network-level failure in a typed ApiError so callers never
      // see raw fetch errors (per Requirement 15.5).
      return {
        ok: false,
        error: new ApiError('NETWORK_ERROR', 'Network request failed', 0),
      };
    }

    // 204 No Content — nothing to parse, return undefined.
    if (response.status === 204) {
      return { ok: true, payload: undefined };
    }

    // Read the body as text first so we can both parse JSON when present
    // AND keep a copy of the raw bytes for the error preview path. This
    // is what makes ops-friendly error messages possible for non-JSON
    // 4xx/5xx responses (rate-limit plain-text, gateway HTML, etc.).
    let rawText = '';
    try {
      rawText = await response.text();
    } catch {
      rawText = '';
    }

    const contentType = response.headers.get('content-type') ?? '';
    const declaresJson = contentType.includes('application/json');
    const inferredJson = looksLikeJson(rawText);

    let payload: unknown = null;
    if (rawText && (declaresJson || inferredJson)) {
      try {
        payload = JSON.parse(rawText);
      } catch {
        // Malformed JSON body — fall through to status-based error mapping
        // so the caller still receives a typed error with the raw text
        // preview.
        payload = null;
      }
    }

    if (!response.ok) {
      return {
        ok: false,
        error: errorFromResponse(response.status, payload, rawText),
      };
    }

    return { ok: true, payload };
  }

  async function request<T>(
    path: string,
    opts: RequestOptions = {},
  ): Promise<T> {
    const result = await attempt(path, opts);
    if (result.ok) {
      return result.payload as T;
    }

    // 401 retry policy — see the createApiClient header comment for the
    // full rationale. Only fires for admin requests, only when a refresh
    // hook is wired, and only retries once.
    const isAuthRetryable =
      opts.auth === true &&
      result.error instanceof ApiUnauthorizedError &&
      result.error.status === 401 &&
      typeof refreshToken === 'function';

    if (!isAuthRetryable) {
      throw result.error;
    }

    try {
      await refreshToken();
    } catch {
      // Refresh failed — surface the original 401 unchanged so callers
      // don't have to distinguish "token expired" from "refresh broken".
      throw result.error;
    }

    const retry = await attempt(path, opts);
    if (retry.ok) {
      return retry.payload as T;
    }
    // Retry also failed. If the retry itself returned 401, throw that
    // (newer) error so the message reflects the latest server response.
    // Any other failure mode (network, 5xx) is also surfaced from the
    // retry — by the time we get here the refresh itself succeeded, so
    // the retry's outcome is the most accurate signal of what's wrong.
    throw retry.error;
  }

  return {
    getPosts(params = {}) {
      const qs = buildQueryString({
        category: params.category,
        page: params.page,
        limit: params.limit,
      });
      return request<PaginatedResponse<Post>>(`/posts${qs}`);
    },
    getPost(slug) {
      return request<Post>(`/posts/${encodeURIComponent(slug)}`);
    },
    getProjects() {
      return request<Project[]>('/projects');
    },
    getPublications() {
      return request<Publication[]>('/publications');
    },
    getTalks() {
      return request<Talk[]>('/talks');
    },
    getSkills() {
      return request<SkillGroup[]>('/skills');
    },

    getAdminPosts(params = {}) {
      const qs = buildQueryString({
        page: params.page,
        limit: params.limit,
      });
      // Hits the JWT-gated admin route so the response includes drafts and
      // unpublished posts alongside published ones (Requirement 9.11).
      return request<PaginatedResponse<Post>>(`/admin/posts${qs}`, {
        auth: true,
      });
    },

    createPost(data) {
      return request<Post>('/posts', {
        method: 'POST',
        body: data,
        auth: true,
      });
    },
    updatePost(id, data) {
      return request<Post>(`/posts/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: data,
        auth: true,
      });
    },
    deletePost(id) {
      return request<void>(`/posts/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        auth: true,
      });
    },

    createProject(data) {
      return request<Project>('/projects', {
        method: 'POST',
        body: data,
        auth: true,
      });
    },
    updateProject(id, data) {
      return request<Project>(`/projects/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: data,
        auth: true,
      });
    },
    deleteProject(id) {
      return request<void>(`/projects/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        auth: true,
      });
    },

    createPublication(data) {
      return request<Publication>('/publications', {
        method: 'POST',
        body: data,
        auth: true,
      });
    },
    updatePublication(id, data) {
      return request<Publication>(`/publications/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: data,
        auth: true,
      });
    },
    deletePublication(id) {
      return request<void>(`/publications/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        auth: true,
      });
    },

    createTalk(data) {
      return request<Talk>('/talks', {
        method: 'POST',
        body: data,
        auth: true,
      });
    },
    updateTalk(id, data) {
      return request<Talk>(`/talks/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: data,
        auth: true,
      });
    },
    deleteTalk(id) {
      return request<void>(`/talks/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        auth: true,
      });
    },

    upsertSkillGroup(data) {
      // Upsert: PUT to /skills/{id} when an id is supplied, otherwise POST
      // to /skills. Mirrors the design's POST/PUT split per Requirement 10.4.
      if (data.id) {
        return request<SkillGroup>(`/skills/${encodeURIComponent(data.id)}`, {
          method: 'PUT',
          body: data,
          auth: true,
        });
      }
      return request<SkillGroup>('/skills', {
        method: 'POST',
        body: data,
        auth: true,
      });
    },
    deleteSkillGroup(id) {
      return request<void>(`/skills/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        auth: true,
      });
    },

    getSeries() {
      return request<Series[]>('/series');
    },
    getSeriesBySlug(slug) {
      return request<SeriesWithPosts>(`/series/${encodeURIComponent(slug)}`);
    },
    getAdminSeriesPosts(seriesId) {
      return request<Post[]>(`/admin/series/${encodeURIComponent(seriesId)}/posts`, {
        auth: true,
      });
    },
    createSeries(data) {
      return request<Series>('/series', { method: 'POST', body: data, auth: true });
    },
    updateSeries(id, data) {
      return request<Series>(`/series/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: data,
        auth: true,
      });
    },
    deleteSeries(id) {
      return request<void>(`/series/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        auth: true,
      });
    },

    async getSiteProfile() {
      // API returns `200 + null` when no profile exists (CloudFront's
      // global errorResponses would otherwise swap a 404 for /404.html).
      // Re-raise as ApiNotFoundError so callers keep the typed pattern.
      const result = await request<SiteProfile | null>('/profile');
      if (result === null) throw new ApiNotFoundError('Profile not found');
      return result;
    },
    upsertSiteProfile(data) {
      return request<SiteProfile>('/admin/profile', {
        method: 'PUT',
        body: data,
        auth: true,
      });
    },
    async getResume() {
      const result = await request<Resume | null>('/resume');
      if (result === null) throw new ApiNotFoundError('Resume not found');
      return result;
    },
    upsertResume(data) {
      return request<Resume>('/admin/resume', {
        method: 'PUT',
        body: data,
        auth: true,
      });
    },
    createPresignedUpload(data) {
      return request<PresignUploadResult>('/admin/uploads/presign', {
        method: 'POST',
        body: data,
        auth: true,
      });
    },
  };
}

// ---------------------------------------------------------------------------
// Default singleton
// ---------------------------------------------------------------------------

import * as authModule from './auth';

/**
 * Default API client wired against `NEXT_PUBLIC_API_BASE_URL` (set at build
 * time by Next.js) and falling back to `/api` for same-origin proxying via
 * CloudFront's `/api/*` behavior.
 *
 * The `refreshToken` hook is wired against the auth module's named export
 * so admin requests that hit a 401 mid-flight (typical race between the
 * auth module's pre-flight refresh and API Gateway's JWT verification)
 * get a single transparent retry. Public reads never reach this code path
 * because they pass `auth: false`.
 */
export const apiClient: ApiClient = createApiClient({
  baseUrl: process.env['NEXT_PUBLIC_API_BASE_URL'] ?? '/api',
  refreshToken: () => authModule.refreshToken(),
});
