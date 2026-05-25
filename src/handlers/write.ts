/**
 * WriteHandler — handles all mutating requests for the Content API.
 *
 * Routes incoming API Gateway v2 events by `routeKey` to the appropriate
 * validation + repository function. The Cognito JWT authorizer attached to
 * each write route at API Gateway guarantees this code only runs for
 * authenticated callers, so we do not re-validate the token here.
 *
 * Responses
 * ---------
 *   - 201 Created on POST routes (returns the new entity body)
 *   - 200 OK on PUT routes (returns the updated entity body)
 *   - 204 No Content on DELETE routes (no body)
 *
 * Errors
 * ------
 * All thrown errors are routed through {@link handleError}:
 *   - {@link ValidationError}      → 400 (with optional `fieldErrors`)
 *   - {@link NotFoundError}        → 404
 *   - {@link SlugConflictError}    → 409
 *   - everything else              → 500 (logged server-side, opaque message)
 *
 * Cache invalidation
 * ------------------
 * On Post mutations, we issue a CloudFront invalidation (`/blog/<slug>`,
 * `/blog`, `/feed.xml`) for:
 *
 *   - publish transitions  : status was not 'published' AND becomes 'published'
 *   - unpublish transitions: status was 'published'     AND becomes 'unpublished'
 *   - delete of a published post
 *
 * Drafts that are deleted, drafts that are edited, and posts whose body is
 * updated without a status change all skip the invalidation — there is no
 * cached surface that would otherwise be stale. The invalidator itself
 * swallows CloudFront errors (see `lib/invalidation.ts`), so a transient
 * CloudFront outage cannot fail an otherwise successful DynamoDB write.
 *
 * Requirements: 9.6–9.14, 10.1–10.8, 11.7, 15.5
 */

import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from 'aws-lambda';

import { NotFoundError, ValidationError } from '../lib/errors';
import { handleError, jsonResponse } from '../lib/handle-error';
import {
  getDefaultInvalidator,
  type Invalidator,
} from '../lib/invalidation';
import {
  getDefaultRepository,
  type Repository,
} from '../lib/repository';
import { triggerRebuild } from '../lib/rebuild-trigger';
import type {
  CreatePostInput,
  CreateProjectInput,
  CreatePublicationInput,
  CreateSeriesInput,
  CreateTalkInput,
  PostStatus,
  PresignUploadInput,
  ResumeInput,
  SiteProfileInput,
  SkillGroupInput,
  UpdatePostInput,
  UpdateProjectInput,
  UpdatePublicationInput,
  UpdateSeriesInput,
  UpdateTalkInput,
} from '../types/index';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * 204 responses MUST NOT include a body per RFC 7230. We omit the `body`
 * field entirely (rather than setting it to an empty string) so the response
 * shape conforms to API Gateway v2's contract for content-less responses.
 */
const NO_CONTENT: APIGatewayProxyStructuredResultV2 = {
  statusCode: 204,
  headers: {},
};

// ---------------------------------------------------------------------------
// Request parsing helpers
// ---------------------------------------------------------------------------

/**
 * Maximum accepted request body size in bytes. API Gateway HTTP API will
 * accept up to 10 MB by default; without a guard, an authenticated caller
 * can force the Lambda to allocate ~30+ MB of heap on every parse, opening
 * a low-cost denial-of-service path against the WriteHandler.
 *
 * 1 MiB is well above any realistic post body (Joe's longest historical
 * post is < 30 KiB) but small enough that even 100 concurrent malicious
 * requests stay within the function's memory budget.
 *
 * Audit: Fix 2 — High DoS via unbounded `parseJsonBody`.
 */
const MAX_REQUEST_BODY_BYTES = 1_048_576;

/**
 * Parses the JSON request body, transparently handling
 * `event.isBase64Encoded` payloads (which API Gateway sets for non-text
 * Content-Types and, occasionally, for binary-mediated proxies).
 *
 * Size guard
 * ----------
 * Bodies larger than {@link MAX_REQUEST_BODY_BYTES} are rejected with a
 * `ValidationError` (→ 400) before `JSON.parse` runs. Two checks are
 * performed:
 *
 *   1. The `content-length` header (when present) is consulted up-front
 *      to short-circuit the worst case before allocating any string.
 *   2. After base64-decoding (or for plain-text bodies, directly), the
 *      decoded UTF-8 byte length is re-checked. This catches a hostile
 *      caller who under-reports `content-length` or omits it entirely.
 *
 * Throws {@link ValidationError} for missing, empty, oversized,
 * undecodable, or non-JSON bodies. The thrown error is mapped to a 400 by
 * `handleError` so the Admin UI receives a clear field-level message
 * rather than a generic 500.
 *
 * Audit: Fix 2 — High DoS via unbounded `parseJsonBody`.
 */
function parseJsonBody(event: APIGatewayProxyEventV2): unknown {
  if (event.body === undefined || event.body === null || event.body === '') {
    throw new ValidationError('request body is required', '_root');
  }

  // ----- 1. Pre-decode size guard via content-length header ----------------
  // Header names from API Gateway v2 are lower-cased, but defensively check
  // both casings in case the source was a custom integration.
  const headers = event.headers ?? {};
  const contentLengthHeader =
    headers['content-length'] ?? headers['Content-Length'];
  if (contentLengthHeader !== undefined && contentLengthHeader !== '') {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > MAX_REQUEST_BODY_BYTES) {
      throw new ValidationError(
        'request body exceeds 1 MiB limit',
        '_root',
      );
    }
  }

  // ----- 1a. Pre-decode RAW BODY length guard (audit B-15) -----------------
  // `event.body` is a string at this point — either UTF-8 text or a base64
  // representation of binary bytes.  In both cases the string length is a
  // hard upper bound on the eventual decoded byte length:
  //   - For plain UTF-8 strings, decoded bytes == event.body.length.
  //   - For base64-encoded bodies, decoded bytes ≤ event.body.length * 3/4.
  //
  // Reject before allocating any decode buffer so a hostile 100 MiB body
  // cannot force the Lambda to copy itself into a giant Buffer purely to
  // discover it's oversized.  The 4/3 cushion (1.34) absorbs base64
  // expansion without false-rejecting borderline-legitimate bodies.
  if (event.body.length > Math.ceil(MAX_REQUEST_BODY_BYTES * 1.34)) {
    throw new ValidationError(
      'request body exceeds 1 MiB limit',
      '_root',
    );
  }

  let raw: string;
  if (event.isBase64Encoded) {
    try {
      raw = Buffer.from(event.body, 'base64').toString('utf8');
    } catch {
      throw new ValidationError('request body could not be decoded', '_root');
    }
  } else {
    raw = event.body;
  }

  // ----- 2. Post-decode size guard ----------------------------------------
  // Recheck the decoded byte length so a missing/lying `content-length`
  // header cannot bypass the limit. `Buffer.byteLength` measures the UTF-8
  // octet count which is what the API Gateway integration would have
  // counted for `content-length` had the caller been honest.
  if (Buffer.byteLength(raw, 'utf8') > MAX_REQUEST_BODY_BYTES) {
    throw new ValidationError(
      'request body exceeds 1 MiB limit',
      '_root',
    );
  }

  if (raw.length === 0) {
    throw new ValidationError('request body is required', '_root');
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw new ValidationError('request body must be valid JSON', '_root');
  }
}

/**
 * Reads `event.pathParameters.id`. Throws `ValidationError` (→ 400) when
 * absent — this should not happen if API Gateway routing is correct, but we
 * defend against direct-invoke bypasses.
 */
function requireIdParam(event: APIGatewayProxyEventV2): string {
  const id = event.pathParameters?.id;
  if (id === undefined || id === null || id.length === 0) {
    throw new ValidationError('id path parameter is required', 'id');
  }
  return id;
}

// ---------------------------------------------------------------------------
// Post invalidation policy
// ---------------------------------------------------------------------------

/**
 * Returns true when transitioning from `previous` to `next` status warrants a
 * CloudFront invalidation of the post-related paths. Encodes the policy
 * documented at the top of this module — splitting it out keeps the route
 * handlers terse and gives the unit tests a single seam to assert against.
 */
function isPublishOrUnpublishTransition(
  previous: PostStatus,
  next: PostStatus,
): boolean {
  const wasPublished = previous === 'published';
  const becamePublished = !wasPublished && next === 'published';
  const becameUnpublished = wasPublished && next === 'unpublished';
  return becamePublished || becameUnpublished;
}

// ---------------------------------------------------------------------------
// Post route handlers
// ---------------------------------------------------------------------------

async function handleCreatePost(
  event: APIGatewayProxyEventV2,
  repo: Repository,
  invalidator: Invalidator,
): Promise<APIGatewayProxyStructuredResultV2> {
  const body = parseJsonBody(event) as CreatePostInput;
  const created = await repo.createPost(body);
  // A post can be born "published" if Joe skips the draft step — treat that
  // as a publish transition so the feed/RSS surfaces flush immediately.
  if (created.status === 'published') {
    await invalidator.invalidatePostPaths(created.slug, created.id);
  }
  return jsonResponse(201, created);
}

async function handleUpdatePost(
  event: APIGatewayProxyEventV2,
  repo: Repository,
  invalidator: Invalidator,
): Promise<APIGatewayProxyStructuredResultV2> {
  const id = requireIdParam(event);
  const body = parseJsonBody(event) as UpdatePostInput;

  // Snapshot the previous state up-front so we can detect publish/unpublish
  // transitions after the write. The repository's updatePost performs its
  // own existence check; reading first here costs an extra GetItem but
  // simplifies the transition logic considerably (no need to thread a
  // "before" object out of the repository).
  const previous = await repo.getPostById(id);
  if (!previous) {
    throw new NotFoundError(`Post ${id} not found`);
  }

  const next = await repo.updatePost(id, body);

  if (isPublishOrUnpublishTransition(previous.status, next.status)) {
    await invalidator.invalidatePostPaths(next.slug, next.id);
  }
  return jsonResponse(200, next);
}

async function handleDeletePost(
  event: APIGatewayProxyEventV2,
  repo: Repository,
  invalidator: Invalidator,
): Promise<APIGatewayProxyStructuredResultV2> {
  const id = requireIdParam(event);

  // Same rationale as updatePost: read first so we know the slug and the
  // pre-delete status. Without this we'd have nothing to pass to the
  // invalidator and no way to skip invalidation for draft deletes.
  const existing = await repo.getPostById(id);
  if (!existing) {
    throw new NotFoundError(`Post ${id} not found`);
  }

  await repo.deletePost(id);

  if (existing.status === 'published') {
    await invalidator.invalidatePostPaths(existing.slug, id);
  }
  return NO_CONTENT;
}

// ---------------------------------------------------------------------------
// Project route handlers
// ---------------------------------------------------------------------------

async function handleCreateProject(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const body = parseJsonBody(event) as CreateProjectInput;
  const created = await repo.createProject(body);
  return jsonResponse(201, created);
}

async function handleUpdateProject(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const id = requireIdParam(event);
  const body = parseJsonBody(event) as UpdateProjectInput;
  const next = await repo.updateProject(id, body);
  return jsonResponse(200, next);
}

async function handleDeleteProject(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const id = requireIdParam(event);
  await repo.deleteProject(id);
  return NO_CONTENT;
}

// ---------------------------------------------------------------------------
// Publication route handlers
// ---------------------------------------------------------------------------

async function handleCreatePublication(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const body = parseJsonBody(event) as CreatePublicationInput;
  const created = await repo.createPublication(body);
  return jsonResponse(201, created);
}

async function handleUpdatePublication(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const id = requireIdParam(event);
  const body = parseJsonBody(event) as UpdatePublicationInput;
  const next = await repo.updatePublication(id, body);
  return jsonResponse(200, next);
}

async function handleDeletePublication(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const id = requireIdParam(event);
  await repo.deletePublication(id);
  return NO_CONTENT;
}

// ---------------------------------------------------------------------------
// Talk route handlers
// ---------------------------------------------------------------------------

async function handleCreateTalk(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const body = parseJsonBody(event) as CreateTalkInput;
  const created = await repo.createTalk(body);
  return jsonResponse(201, created);
}

async function handleUpdateTalk(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const id = requireIdParam(event);
  const body = parseJsonBody(event) as UpdateTalkInput;
  const next = await repo.updateTalk(id, body);
  return jsonResponse(200, next);
}

async function handleDeleteTalk(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const id = requireIdParam(event);
  await repo.deleteTalk(id);
  return NO_CONTENT;
}

// ---------------------------------------------------------------------------
// Skill group route handlers
//
// Skills are stored as upsert-style "skill groups" (see Requirement 7.4 /
// 10.4). The route map is:
//
//   POST   /api/skills       → upsert
//                              - body without `id`  → create → 201
//                              - body with `id`     → update → 200
//   PUT    /api/skills/{id}  → update (id taken from path; overrides body) → 200
//   DELETE /api/skills/{id}  → delete → 204
//
// `upsertSkillGroup` raises `NotFoundError` when an `id` is supplied that
// does not match an existing group, so PUT against an unknown id correctly
// surfaces a 404.
// ---------------------------------------------------------------------------

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  );
}

async function handleCreateOrUpsertSkill(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const body = parseJsonBody(event);
  if (!isPlainObject(body)) {
    // The validator will reject this too, but raising here gives us a nicer
    // error message and keeps the upsert/update branch decision below typed.
    throw new ValidationError('request body must be an object', '_root');
  }
  const isUpdate = typeof body.id === 'string' && body.id.length > 0;
  const result = await repo.upsertSkillGroup(body as unknown as SkillGroupInput);
  return jsonResponse(isUpdate ? 200 : 201, result);
}

async function handleUpdateSkill(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const id = requireIdParam(event);
  const body = parseJsonBody(event);
  if (!isPlainObject(body)) {
    throw new ValidationError('request body must be an object', '_root');
  }
  // Path id is authoritative — overwrite any id the caller put in the body.
  // This makes `PUT /api/skills/{id}` an update unambiguously, even when the
  // request body forgets or contradicts the id.
  const input = { ...body, id } as unknown as SkillGroupInput;
  const result = await repo.upsertSkillGroup(input);
  return jsonResponse(200, result);
}

async function handleDeleteSkill(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const id = requireIdParam(event);
  await repo.deleteSkillGroup(id);
  return NO_CONTENT;
}

// ---------------------------------------------------------------------------
// Series route handlers
// ---------------------------------------------------------------------------

async function handleCreateSeries(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const body = parseJsonBody(event) as CreateSeriesInput;
  const created = await repo.createSeries(body);
  return jsonResponse(201, created);
}

async function handleUpdateSeries(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const id = requireIdParam(event);
  const body = parseJsonBody(event) as UpdateSeriesInput;
  const next = await repo.updateSeries(id, body);
  return jsonResponse(200, next);
}

async function handleDeleteSeries(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const id = requireIdParam(event);
  await repo.deleteSeries(id);
  return NO_CONTENT;
}

// ---------------------------------------------------------------------------
// SiteProfile / Resume / Uploads
// ---------------------------------------------------------------------------

async function handleUpsertSiteProfile(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const body = parseJsonBody(event) as SiteProfileInput;
  const updated = await repo.upsertSiteProfile(body);
  return jsonResponse(200, updated);
}

async function handleUpsertResume(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const body = parseJsonBody(event) as ResumeInput;
  const updated = await repo.upsertResume(body);
  return jsonResponse(200, updated);
}

async function handlePresignUpload(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const body = parseJsonBody(event) as PresignUploadInput;
  const result = await repo.createPresignedUpload(body);
  return jsonResponse(200, result);
}

// ---------------------------------------------------------------------------
// Handler entry point
// ---------------------------------------------------------------------------

/**
 * Lambda handler entry point. Repository and CloudFront invalidator are
 * resolved lazily so unit tests can stub them out via {@link createHandler}
 * without setting `TABLE_NAME` or `CLOUDFRONT_DISTRIBUTION_ID`.
 */
export const handler = async (
  event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyStructuredResultV2> => {
  return createHandler({
    getRepository: getDefaultRepository,
    getInvalidator: getDefaultInvalidator,
  })(event);
};

/**
 * Test seam — creates a handler that resolves its dependencies from the
 * supplied factories. Production code uses the default `handler` export
 * above; tests inject stub Repository and Invalidator implementations.
 */
export function createHandler(deps: {
  getRepository: () => Repository;
  getInvalidator: () => Invalidator;
}): (
  event: APIGatewayProxyEventV2,
) => Promise<APIGatewayProxyStructuredResultV2> {
  return async (event) => {
    try {
      const repo = deps.getRepository();
      const invalidator = deps.getInvalidator();

      let response: APIGatewayProxyStructuredResultV2;

      switch (event.routeKey) {
        // Posts
        case 'POST /api/posts':
          response = await handleCreatePost(event, repo, invalidator);
          break;
        case 'PUT /api/posts/{id}':
          response = await handleUpdatePost(event, repo, invalidator);
          break;
        case 'DELETE /api/posts/{id}':
          response = await handleDeletePost(event, repo, invalidator);
          break;

        // Projects
        case 'POST /api/projects':
          response = await handleCreateProject(event, repo);
          break;
        case 'PUT /api/projects/{id}':
          response = await handleUpdateProject(event, repo);
          break;
        case 'DELETE /api/projects/{id}':
          response = await handleDeleteProject(event, repo);
          break;

        // Publications
        case 'POST /api/publications':
          response = await handleCreatePublication(event, repo);
          break;
        case 'PUT /api/publications/{id}':
          response = await handleUpdatePublication(event, repo);
          break;
        case 'DELETE /api/publications/{id}':
          response = await handleDeletePublication(event, repo);
          break;

        // Talks
        case 'POST /api/talks':
          response = await handleCreateTalk(event, repo);
          break;
        case 'PUT /api/talks/{id}':
          response = await handleUpdateTalk(event, repo);
          break;
        case 'DELETE /api/talks/{id}':
          response = await handleDeleteTalk(event, repo);
          break;

        // Skills
        case 'POST /api/skills':
          response = await handleCreateOrUpsertSkill(event, repo);
          break;
        case 'PUT /api/skills/{id}':
          response = await handleUpdateSkill(event, repo);
          break;
        case 'DELETE /api/skills/{id}':
          response = await handleDeleteSkill(event, repo);
          break;

        // Series
        case 'POST /api/series':
          response = await handleCreateSeries(event, repo);
          break;
        case 'PUT /api/series/{id}':
          response = await handleUpdateSeries(event, repo);
          break;
        case 'DELETE /api/series/{id}':
          response = await handleDeleteSeries(event, repo);
          break;

        // SiteProfile + Resume singletons (admin upsert)
        case 'PUT /api/admin/profile':
          response = await handleUpsertSiteProfile(event, repo);
          break;
        case 'PUT /api/admin/resume':
          response = await handleUpsertResume(event, repo);
          break;

        // Presigned uploads — pure helper, doesn't change any
        // SSG-bound content.  Return without firing a rebuild.
        case 'POST /api/admin/uploads/presign':
          return await handlePresignUpload(event, repo);

        default:
          throw new NotFoundError('Route not found');
      }

      // Successful content mutation → kick off a static rebuild so
      // SSG-emitted pages (blog posts, series, homepage section data
      // baked into the static export) catch up to the API state.
      // `triggerRebuild` is best-effort and never throws; the
      // response is returned regardless.
      const status = response.statusCode ?? 200;
      if (status >= 200 && status < 400) {
        await triggerRebuild();
      }
      return response;
    } catch (err) {
      return handleError(err);
    }
  };
}
