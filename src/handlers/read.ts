/**
 * ReadHandler — handles all public GET requests for the Content API.
 *
 * Routes incoming API Gateway v2 events by `routeKey` to the appropriate
 * repository function. No authentication required at this layer (the
 * `/api/admin/posts` route is gated by the Cognito JWT authorizer in
 * API Gateway).
 *
 * Requirements: 8.1, 8.2, 11.8, 15.5
 */

import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from 'aws-lambda';

import { NotFoundError, ValidationError } from '../lib/errors';
import { handleError, jsonResponse } from '../lib/handle-error';
import {
  getDefaultRepository,
  type Repository,
} from '../lib/repository';
import type { PostCategory } from '../types/index';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const ALLOWED_CATEGORIES: ReadonlySet<PostCategory> = new Set<PostCategory>([
  'AI',
  'Cloud',
  'Projects',
  'General',
]);

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 100;

/**
 * Maximum permitted value for the `page` query parameter. Audit 1.9 — without
 * this cap, callers can request arbitrarily large page numbers, forcing the
 * repository to walk the GSI forward `page - 1` times before returning the
 * (clamped) last page. The portfolio is unlikely to ever have 1,000 pages
 * of any single entity, so capping here is a cheap DoS mitigation.
 */
const MAX_PAGE = 1000;

// ---------------------------------------------------------------------------
// Query parameter parsing
// ---------------------------------------------------------------------------

/**
 * Parses a query parameter string into a positive integer. Throws
 * {@link ValidationError} when the value is non-empty and cannot be parsed,
 * is non-integer, is non-positive, or (when `max` is supplied) exceeds
 * `max`.
 *
 * Returns `undefined` when the value is missing or an empty string so that
 * callers can apply a default.
 */
function parsePositiveInt(
  raw: string | undefined,
  field: string,
  max?: number,
): number | undefined {
  if (raw === undefined || raw === '') return undefined;
  // Reject anything that is not a base-10 integer literal — `Number.parseInt`
  // happily accepts trailing garbage like "10abc", which we don't want.
  if (!/^[0-9]+$/.test(raw)) {
    throw new ValidationError(`${field} must be a positive integer`, field);
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) {
    throw new ValidationError(`${field} must be a positive integer`, field);
  }
  if (max !== undefined && value > max) {
    throw new ValidationError(
      `${field} must be ${max} or fewer`,
      field,
    );
  }
  return value;
}

function parseCategory(raw: string | undefined): PostCategory | undefined {
  if (raw === undefined || raw === '') return undefined;
  if (!ALLOWED_CATEGORIES.has(raw as PostCategory)) {
    throw new ValidationError(
      `category must be one of: ${[...ALLOWED_CATEGORIES].join(', ')}`,
      'category',
    );
  }
  return raw as PostCategory;
}

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

async function handleListPosts(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const qs = event.queryStringParameters ?? {};

  const category = parseCategory(qs.category);
  const page = parsePositiveInt(qs.page, 'page', MAX_PAGE) ?? DEFAULT_PAGE;
  const rawLimit = parsePositiveInt(qs.limit, 'limit') ?? DEFAULT_LIMIT;
  const limit = Math.min(rawLimit, MAX_LIMIT);

  const result = category
    ? await repo.listPublishedPostsByCategory({ category, page, limit })
    : await repo.listPublishedPosts({ page, limit });

  return jsonResponse(200, result);
}

/**
 * Pattern validating the public slug shape: lowercase alphanumerics and
 * single hyphens only, max 200 chars. Audit reference: previously the
 * handler forwarded the raw path parameter to DynamoDB, which silently
 * miss-resolved on values like `..`, `Hello%2FWorld`, or strings longer
 * than the slug column allows. Validating here returns a 400 quickly and
 * never reaches the data layer.
 */
const SLUG_PATTERN = /^[a-z0-9-]+$/;
const SLUG_MAX_LENGTH = 200;

async function handleGetPostBySlug(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const slug = event.pathParameters?.slug;
  if (!slug) {
    throw new ValidationError('slug path parameter is required', 'slug');
  }
  if (slug.length > SLUG_MAX_LENGTH || !SLUG_PATTERN.test(slug)) {
    throw new ValidationError(
      'slug must contain only lowercase letters, numbers, and hyphens',
      'slug',
    );
  }

  const post = await repo.getPostBySlug(slug);
  if (!post || post.status !== 'published') {
    throw new NotFoundError('Post not found');
  }

  return jsonResponse(200, post);
}

async function handleListProjects(
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const items = await repo.listProjects();
  return jsonResponse(200, items);
}

async function handleListPublications(
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const items = await repo.listPublications();
  return jsonResponse(200, items);
}

async function handleListTalks(
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const items = await repo.listTalks();
  return jsonResponse(200, items);
}

async function handleListSkills(
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const items = await repo.listSkillGroups();
  return jsonResponse(200, items);
}

async function handleListAllPostsAdmin(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const qs = event.queryStringParameters ?? {};
  const page = parsePositiveInt(qs.page, 'page', MAX_PAGE) ?? DEFAULT_PAGE;
  const rawLimit = parsePositiveInt(qs.limit, 'limit') ?? DEFAULT_LIMIT;
  const limit = Math.min(rawLimit, MAX_LIMIT);

  const result = await repo.listAllPostsAdmin({ page, limit });
  return jsonResponse(200, result);
}

async function handleListSeries(
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const items = await repo.listSeries();
  return jsonResponse(200, items);
}

const SERIES_SLUG_PATTERN = /^[a-z0-9-]+$/;
const SERIES_SLUG_MAX_LENGTH = 200;

async function handleGetSeriesBySlug(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const slug = event.pathParameters?.slug;
  if (!slug) throw new ValidationError('slug path parameter is required', 'slug');
  if (slug.length > SERIES_SLUG_MAX_LENGTH || !SERIES_SLUG_PATTERN.test(slug)) {
    throw new ValidationError(
      'slug must contain only lowercase letters, numbers, and hyphens',
      'slug',
    );
  }
  const result = await repo.getSeriesBySlug(slug);
  if (!result) throw new NotFoundError('Series not found');
  return jsonResponse(200, result);
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function handleListSeriesPostsAdmin(
  event: APIGatewayProxyEventV2,
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const id = event.pathParameters?.id;
  if (!id) throw new ValidationError('id path parameter is required', 'id');
  if (!UUID_PATTERN.test(id)) {
    throw new ValidationError('id must be a valid UUID', 'id');
  }
  const posts = await repo.listSeriesPostsAdmin(id);
  return jsonResponse(200, posts);
}

/**
 * Singleton getters return 200 with `null` body when no record exists
 * rather than 404.  CloudFront's distribution-level errorResponses
 * mapping (`403/404 → /404.html`) would otherwise swap the JSON 404
 * for the static HTML 404 page and the api-client would never see the
 * real "missing" signal.  The client surface re-raises it as
 * ApiNotFoundError so callers keep the same pattern.
 */
async function handleGetSiteProfile(
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const profile = await repo.getSiteProfile();
  return jsonResponse(200, profile);
}

async function handleGetResume(
  repo: Repository,
): Promise<APIGatewayProxyStructuredResultV2> {
  const resume = await repo.getResume();
  return jsonResponse(200, resume);
}

// ---------------------------------------------------------------------------
// Handler entry point
// ---------------------------------------------------------------------------

/**
 * Lambda handler entry point. The repository is resolved lazily via
 * `getDefaultRepository()` so unit tests can construct a handler with an
 * injected repository through {@link createHandler} without touching DynamoDB
 * or the `TABLE_NAME` env var.
 */
export const handler = async (
  event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyStructuredResultV2> => {
  return createHandler({ getRepository: getDefaultRepository })(event);
};

/**
 * Test seam — creates a handler that resolves its repository from the supplied
 * factory. Production code uses the default `handler` export above.
 */
export function createHandler(deps: {
  getRepository: () => Repository;
}): (
  event: APIGatewayProxyEventV2,
) => Promise<APIGatewayProxyStructuredResultV2> {
  return async (event) => {
    try {
      const repo = deps.getRepository();

      switch (event.routeKey) {
        case 'GET /api/posts':
          return await handleListPosts(event, repo);
        case 'GET /api/posts/{slug}':
          return await handleGetPostBySlug(event, repo);
        case 'GET /api/projects':
          return await handleListProjects(repo);
        case 'GET /api/publications':
          return await handleListPublications(repo);
        case 'GET /api/talks':
          return await handleListTalks(repo);
        case 'GET /api/skills':
          return await handleListSkills(repo);
        case 'GET /api/admin/posts':
          return await handleListAllPostsAdmin(event, repo);
        case 'GET /api/series':
          return await handleListSeries(repo);
        case 'GET /api/series/{slug}':
          return await handleGetSeriesBySlug(event, repo);
        case 'GET /api/admin/series/{id}/posts':
          return await handleListSeriesPostsAdmin(event, repo);
        case 'GET /api/profile':
          return await handleGetSiteProfile(repo);
        case 'GET /api/resume':
          return await handleGetResume(repo);
        default:
          throw new NotFoundError('Route not found');
      }
    } catch (err) {
      return handleError(err);
    }
  };
}
