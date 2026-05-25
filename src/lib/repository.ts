/**
 * DynamoDB repository layer for read-side queries against the
 * `<namePrefix>-content` single-table design.
 *
 * Access patterns (from design.md):
 *   List published posts            → GSI1PK = POST#published, GSI1SK desc
 *   List published posts by category→ GSI1PK = POST#published#<category>, GSI1SK desc
 *   Get post by slug                → SLUG#<slug> lookup, then POST#<id> GetItem
 *   List all posts (admin)          → GSI1PK = POST#all, GSI1SK desc
 *   List projects                   → GSI1PK = PROJECT#all
 *   List publications               → GSI1PK = PUBLICATION#all, GSI1SK desc
 *   List talks                      → GSI1PK = TALK#all, GSI1SK desc
 *   List skill groups               → GSI1PK = SKILL_GROUP#all, GSI1SK asc
 *
 * Pagination strategy
 * -------------------
 * DynamoDB does not support arbitrary page skipping; only forward iteration
 * via LastEvaluatedKey. For portfolio-scale data (tens of posts at most) we
 * implement page-based pagination by walking forward from the start of the
 * GSI1PK partition until we reach the requested page. Each "step" issues a
 * Query with `Limit = limit` and follows `LastEvaluatedKey`. The Nth page is
 * the result of the Nth query.
 *
 * The total count is computed via a separate `Select: 'COUNT'` query (which
 * itself may paginate if the partition is large; we sum counts across all
 * pages).
 *
 * If page exceeds the available pages, the final available page is returned
 * (Requirement 8.6) — callers can detect this by comparing the requested
 * page to `pagination.totalPages` in the response.
 *
 * Requirements: 8.1, 8.5, 11.3
 */

import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';

import type {
  CreatePostInput,
  CreateProjectInput,
  CreatePublicationInput,
  CreateSeriesInput,
  CreateTalkInput,
  PaginatedResponse,
  Post,
  PostCategory,
  PostStatus,
  PresignUploadInput,
  PresignUploadResult,
  Project,
  Publication,
  Resume,
  ResumeInput,
  Series,
  SeriesSlugLookup,
  SeriesWithPosts,
  SiteProfile,
  SiteProfileInput,
  SkillGroup,
  SkillGroupInput,
  SlugLookup,
  Talk,
  UpdatePostInput,
  UpdateProjectInput,
  UpdatePublicationInput,
  UpdateSeriesInput,
  UpdateTalkInput,
} from '../types/index';
import { generateSlug } from './slug';
import { computeExcerpt } from './excerpt';
import {
  MultiConditionalCheckError,
  NotFoundError,
  SlugConflictError,
  ValidationError,
} from './errors';
import {
  validatePost,
  validateProject,
  validatePublication,
  validateResume,
  validateSeries,
  validateSiteProfile,
  validateSkillGroup,
  validateTalk,
  validatePresignUpload,
} from './validation';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const GSI1_INDEX_NAME = 'GSI1';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface RepositoryDeps {
  client: DynamoDBDocumentClient;
  tableName: string;
}

export interface PageParams {
  page?: number;
  limit?: number;
}

export interface PostsByCategoryParams extends PageParams {
  category: PostCategory;
}

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 10;

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface Repository {
  // Reads
  listPublishedPosts(params?: PageParams): Promise<PaginatedResponse<Post>>;
  listPublishedPostsByCategory(
    params: PostsByCategoryParams,
  ): Promise<PaginatedResponse<Post>>;
  getPostBySlug(slug: string): Promise<Post | null>;
  getPostById(id: string): Promise<Post | null>;
  listAllPostsAdmin(params?: PageParams): Promise<PaginatedResponse<Post>>;
  listProjects(): Promise<Project[]>;
  listPublications(): Promise<Publication[]>;
  listTalks(): Promise<Talk[]>;
  listSkillGroups(): Promise<SkillGroup[]>;

  // Writes — Post
  createPost(input: CreatePostInput): Promise<Post>;
  updatePost(id: string, input: UpdatePostInput): Promise<Post>;
  deletePost(id: string): Promise<void>;

  // Writes — Project
  createProject(input: CreateProjectInput): Promise<Project>;
  updateProject(id: string, input: UpdateProjectInput): Promise<Project>;
  deleteProject(id: string): Promise<void>;

  // Writes — Publication
  createPublication(input: CreatePublicationInput): Promise<Publication>;
  updatePublication(
    id: string,
    input: UpdatePublicationInput,
  ): Promise<Publication>;
  deletePublication(id: string): Promise<void>;

  // Writes — Talk
  createTalk(input: CreateTalkInput): Promise<Talk>;
  updateTalk(id: string, input: UpdateTalkInput): Promise<Talk>;
  deleteTalk(id: string): Promise<void>;

  // Writes — SkillGroup
  upsertSkillGroup(input: SkillGroupInput): Promise<SkillGroup>;
  deleteSkillGroup(id: string): Promise<void>;

  // Reads — Series
  listSeries(): Promise<Series[]>;
  getSeriesBySlug(slug: string): Promise<SeriesWithPosts | null>;
  getSeriesById(id: string): Promise<Series | null>;
  listSeriesPostsAdmin(seriesId: string): Promise<Post[]>;

  // Writes — Series
  createSeries(input: CreateSeriesInput): Promise<Series>;
  updateSeries(id: string, input: UpdateSeriesInput): Promise<Series>;
  deleteSeries(id: string): Promise<void>;

  // SiteProfile + Resume (singleton entities)
  getSiteProfile(): Promise<SiteProfile | null>;
  upsertSiteProfile(input: SiteProfileInput): Promise<SiteProfile>;
  getResume(): Promise<Resume | null>;
  upsertResume(input: ResumeInput): Promise<Resume>;

  // Presigned uploads
  createPresignedUpload(input: PresignUploadInput): Promise<PresignUploadResult>;
}

/**
 * Create a Repository bound to the given DocumentClient and table name.
 * Tests inject a mocked client; production code uses {@link getDefaultRepository}.
 */
export function createRepository(deps: RepositoryDeps): Repository {
  const { client, tableName } = deps;

  // -------------------------------------------------------------------------
  // Internal helpers
  // -------------------------------------------------------------------------

  /**
   * Walks GSI1 forward to the requested page and returns the items on that
   * page. If the requested page exceeds the available pages, returns the last
   * available page along with its actual page number.
   */
  async function queryPage<T>(args: {
    gsi1pk: string;
    page: number;
    limit: number;
    scanIndexForward: boolean;
  }): Promise<{ items: T[]; actualPage: number }> {
    const { gsi1pk, page, limit, scanIndexForward } = args;

    let lastEvaluatedKey: Record<string, unknown> | undefined;
    let currentPage = 0;
    let lastNonEmptyItems: T[] = [];
    let lastNonEmptyPage = 0;

    while (currentPage < page) {
      const result = await client.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: GSI1_INDEX_NAME,
          KeyConditionExpression: '#pk = :pk',
          ExpressionAttributeNames: { '#pk': 'GSI1PK' },
          ExpressionAttributeValues: { ':pk': gsi1pk },
          ScanIndexForward: scanIndexForward,
          Limit: limit,
          ExclusiveStartKey: lastEvaluatedKey,
        }),
      );

      currentPage += 1;
      const items = (result.Items ?? []) as T[];

      if (items.length > 0) {
        lastNonEmptyItems = items;
        lastNonEmptyPage = currentPage;
      }

      // Reached the page the caller asked for — return it.
      if (currentPage === page) {
        return { items, actualPage: currentPage };
      }

      // No more pages available before reaching the requested page.
      if (!result.LastEvaluatedKey) {
        return {
          items: lastNonEmptyItems,
          actualPage: lastNonEmptyPage > 0 ? lastNonEmptyPage : 1,
        };
      }

      lastEvaluatedKey = result.LastEvaluatedKey;
    }

    // Unreachable; loop always returns above.
    return { items: [], actualPage: page };
  }

  /**
   * Counts the total number of items in a GSI1 partition. Uses
   * `Select: 'COUNT'` and sums across pagination if the result is large.
   */
  async function countPartition(gsi1pk: string): Promise<number> {
    let total = 0;
    let lastEvaluatedKey: Record<string, unknown> | undefined;

    do {
      const result = await client.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: GSI1_INDEX_NAME,
          KeyConditionExpression: '#pk = :pk',
          ExpressionAttributeNames: { '#pk': 'GSI1PK' },
          ExpressionAttributeValues: { ':pk': gsi1pk },
          Select: 'COUNT',
          ExclusiveStartKey: lastEvaluatedKey,
        }),
      );

      total += result.Count ?? 0;
      lastEvaluatedKey = result.LastEvaluatedKey as
        | Record<string, unknown>
        | undefined;
    } while (lastEvaluatedKey);

    return total;
  }

  /**
   * Returns every item in a GSI1 partition (paginating internally). Use only
   * for entities expected to be small-collection (projects, publications,
   * talks, skill groups).
   */
  async function queryAll<T>(args: {
    gsi1pk: string;
    scanIndexForward: boolean;
  }): Promise<T[]> {
    const { gsi1pk, scanIndexForward } = args;
    const items: T[] = [];
    let lastEvaluatedKey: Record<string, unknown> | undefined;

    do {
      const result = await client.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: GSI1_INDEX_NAME,
          KeyConditionExpression: '#pk = :pk',
          ExpressionAttributeNames: { '#pk': 'GSI1PK' },
          ExpressionAttributeValues: { ':pk': gsi1pk },
          ScanIndexForward: scanIndexForward,
          ExclusiveStartKey: lastEvaluatedKey,
        }),
      );

      for (const item of result.Items ?? []) {
        items.push(item as T);
      }

      lastEvaluatedKey = result.LastEvaluatedKey as
        | Record<string, unknown>
        | undefined;
    } while (lastEvaluatedKey);

    return items;
  }

  /**
   * Build a paginated response from a queried page and the partition count.
   */
  async function buildPaginatedResponse<T>(args: {
    gsi1pk: string;
    page: number;
    limit: number;
    scanIndexForward: boolean;
  }): Promise<PaginatedResponse<T>> {
    const [pageResult, total] = await Promise.all([
      queryPage<T>(args),
      countPartition(args.gsi1pk),
    ]);

    const totalPages = total === 0 ? 0 : Math.ceil(total / args.limit);

    // Pagination convention for empty partitions — audit 1.6.
    //
    // When the partition is empty (total === 0) we surface
    // pagination.page === 0 alongside totalPages === 0 so a client can
    // detect "nothing here" by checking either value (whereas the legacy
    // implementation returned `actualPage: 1, totalPages: 0` which read
    // inconsistently — page 1 of 0 pages). Non-empty partitions still
    // clamp to the last available page when the requested page is past
    // the end (Requirement 8.6).
    const reportedPage = total === 0 ? 0 : pageResult.actualPage;

    return {
      items: pageResult.items,
      pagination: {
        page: reportedPage,
        limit: args.limit,
        total,
        totalPages,
      },
    };
  }

  /**
   * Drops any posts in `result.items` whose `publishedAt` is in the future.
   * Audit reference: Requirement 8.1 — defense in depth in case future-
   * dated posts ever land in the public-feed GSI partition (today the
   * write path forbids them, but a future scheduled-publish feature or a
   * direct DynamoDB write could introduce one). Pagination metadata is
   * left untouched: dropping items here is a thin filter on top of the
   * page; the underlying GSI partition's count is what `total` reflects.
   */
  function filterFuturePostsFromPage(
    result: PaginatedResponse<Post>,
  ): PaginatedResponse<Post> {
    const nowIso = new Date().toISOString();
    const filtered = result.items.filter(
      (post) => post.publishedAt === null || post.publishedAt <= nowIso,
    );
    if (filtered.length === result.items.length) return result;
    return { ...result, items: filtered };
  }

  // -------------------------------------------------------------------------
  // Repository methods
  // -------------------------------------------------------------------------

  async function listPublishedPosts(
    params: PageParams = {},
  ): Promise<PaginatedResponse<Post>> {
    const page = params.page ?? DEFAULT_PAGE;
    const limit = params.limit ?? DEFAULT_LIMIT;
    const result = await buildPaginatedResponse<Post>({
      gsi1pk: 'POST#published',
      page,
      limit,
      scanIndexForward: false,
    });
    return filterFuturePostsFromPage(result);
  }

  async function listPublishedPostsByCategory(
    params: PostsByCategoryParams,
  ): Promise<PaginatedResponse<Post>> {
    const page = params.page ?? DEFAULT_PAGE;
    const limit = params.limit ?? DEFAULT_LIMIT;
    const result = await buildPaginatedResponse<Post>({
      gsi1pk: `POST#published#${params.category}`,
      page,
      limit,
      scanIndexForward: false,
    });
    return filterFuturePostsFromPage(result);
  }

  async function listAllPostsAdmin(
    params: PageParams = {},
  ): Promise<PaginatedResponse<Post>> {
    const page = params.page ?? DEFAULT_PAGE;
    const limit = params.limit ?? DEFAULT_LIMIT;
    return buildPaginatedResponse<Post>({
      gsi1pk: 'POST#all',
      page,
      limit,
      scanIndexForward: false,
    });
  }

  async function getPostBySlug(slug: string): Promise<Post | null> {
    // 1. Look up the SLUG#<slug> item to find the owning post id.
    const lookupResult = await client.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: `SLUG#${slug}`, SK: `SLUG#${slug}` },
      }),
    );
    const lookup = lookupResult.Item as SlugLookup | undefined;
    if (!lookup) return null;

    // 2. Fetch the post item by id.
    const postResult = await client.send(
      new GetCommand({
        TableName: tableName,
        Key: {
          PK: `POST#${lookup.postId}`,
          SK: `POST#${lookup.postId}`,
        },
      }),
    );
    const post = postResult.Item as Post | undefined;
    return post ?? null;
  }

  async function getPostById(id: string): Promise<Post | null> {
    const result = await client.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: `POST#${id}`, SK: `POST#${id}` },
      }),
    );
    return (result.Item as Post | undefined) ?? null;
  }

  async function listProjects(): Promise<Project[]> {
    return queryAll<Project>({
      gsi1pk: 'PROJECT#all',
      scanIndexForward: false,
    });
  }

  async function listPublications(): Promise<Publication[]> {
    return queryAll<Publication>({
      gsi1pk: 'PUBLICATION#all',
      scanIndexForward: false,
    });
  }

  async function listTalks(): Promise<Talk[]> {
    return queryAll<Talk>({
      gsi1pk: 'TALK#all',
      scanIndexForward: false,
    });
  }

  async function listSkillGroups(): Promise<SkillGroup[]> {
    return queryAll<SkillGroup>({
      gsi1pk: 'SKILL_GROUP#all',
      scanIndexForward: true,
    });
  }

  // -------------------------------------------------------------------------
  // Write helpers
  // -------------------------------------------------------------------------

  /**
   * Builds the canonical post item (GSI1PK = POST#all). This is the source
   * of truth for the post — duplicate index rows are denormalized copies.
   */
  function buildPostItem(post: Post): Record<string, unknown> {
    return { ...post };
  }

  /**
   * Builds a series-member duplicate row at SK=SERIES_MEMBER#<seriesId>#<postId>.
   * GSI1PK=SERIES_MEMBER#<seriesId> so we can query all posts in a series.
   * Carries a full denormalized copy of all post fields.
   */
  function buildSeriesMemberItem(post: Post): Record<string, unknown> {
    if (!post.seriesId) throw new Error('buildSeriesMemberItem called on post without seriesId');
    return {
      ...post,
      SK: `SERIES_MEMBER#${post.seriesId}#${post.id}`,
      GSI1PK: `SERIES_MEMBER#${post.seriesId}`,
      GSI1SK: post.publishedAt ?? post.createdAt,
    };
  }

  /**
   * Builds the published-feed duplicate row keyed at SK=`PUB#<id>` with
   * GSI1PK=POST#published. Carries a full denormalized copy of post fields
   * so a GSI1 query can return Post objects directly.
   */
  function buildPublishedDuplicateItem(post: Post): Record<string, unknown> {
    return {
      ...post,
      SK: `PUB#${post.id}`,
      GSI1PK: 'POST#published',
      GSI1SK: post.publishedAt ?? post.createdAt,
    };
  }

  /**
   * Builds the published-by-category duplicate row keyed at
   * SK=`PUBCAT#<category>#<id>` with GSI1PK=POST#published#<category>.
   */
  function buildPublishedCategoryDuplicateItem(
    post: Post,
  ): Record<string, unknown> {
    return {
      ...post,
      SK: `PUBCAT#${post.category}#${post.id}`,
      GSI1PK: `POST#published#${post.category}`,
      GSI1SK: post.publishedAt ?? post.createdAt,
    };
  }

  /**
   * Builds the SLUG#<slug> lookup item used to resolve a slug → post id
   * and to enforce slug uniqueness via a conditional `attribute_not_exists(PK)`
   * write.
   */
  function buildSlugLookupItem(slug: string, postId: string): SlugLookup {
    return {
      PK: `SLUG#${slug}`,
      SK: `SLUG#${slug}`,
      postId,
      entityType: 'SLUG_LOOKUP',
    };
  }

  /**
   * True when a TransactWriteItems failure was caused by a conditional check
   * failure on the transact item at the given zero-based index. We rely on
   * the `CancellationReasons` field that DynamoDB returns alongside the
   * `TransactionCanceledException` — the Nth reason corresponds to the Nth
   * `TransactItems[]` entry. Identifies failures by class name so it works
   * even if SDK class identity is broken across module reloads.
   */
  function isCondCheckFailedAt(err: unknown, index: number): boolean {
    if (typeof err !== 'object' || err === null) return false;
    const e = err as {
      name?: string;
      CancellationReasons?: Array<{ Code?: string }>;
    };
    if (e.name !== 'TransactionCanceledException') return false;
    const reasons = e.CancellationReasons ?? [];
    return reasons[index]?.Code === 'ConditionalCheckFailed';
  }

  /**
   * Returns the zero-based indices of every transact item whose conditional
   * check failed. Audit reference: 1.12 — the legacy
   * {@link isCondCheckFailedAt} only inspected a single index and would
   * mask concurrent multi-conditional failures (e.g. two slug-uniqueness
   * conflicts in the same transaction). This helper reports every index
   * that tripped its condition so error surfaces can describe what
   * happened more accurately.
   *
   * Exposed via {@link MultiConditionalCheckError} for callers that want
   * to handle the full failure set.
   */
  function failedConditionIndices(err: unknown): number[] {
    if (typeof err !== 'object' || err === null) return [];
    const e = err as {
      name?: string;
      CancellationReasons?: Array<{ Code?: string }>;
    };
    if (e.name !== 'TransactionCanceledException') return [];
    const reasons = e.CancellationReasons ?? [];
    const indices: number[] = [];
    for (let i = 0; i < reasons.length; i += 1) {
      if (reasons[i]?.Code === 'ConditionalCheckFailed') indices.push(i);
    }
    return indices;
  }

  // -------------------------------------------------------------------------
  // Post writes
  //
  // Schema strategy: a single canonical post row at PK=POST#<id>, SK=POST#<id>
  // with GSI1PK=POST#all carries the source of truth. When status ===
  // 'published', two additional duplicate rows are written under the same PK
  // (different SK) projecting all post fields and carrying the GSI1 keys
  // needed by the public feed access patterns. Status transitions and
  // category changes synchronise these duplicates via TransactWriteItems.
  //
  // Slug-uniqueness lifecycle (audit 1.1/1.2): the SLUG#<slug> lookup row is
  // written only when a post first becomes `published`. Drafts and
  // unpublished posts do NOT take the slug — so renaming a draft is free,
  // and a second draft with the same auto-derived slug is allowed. Once a
  // post is published, the slug is taken; toggling that post to
  // `unpublished` keeps the slug reserved (audit 1.5).
  // -------------------------------------------------------------------------
  async function createPost(input: CreatePostInput): Promise<Post> {
    validatePost(input);

    const id = randomUUID();
    const now = new Date().toISOString();
    const slug =
      input.slug && input.slug.length > 0
        ? input.slug
        : generateSlug(input.title);

    if (slug.length === 0) {
      throw new ValidationError('Validation failed', {
        slug: 'slug could not be derived from the title; provide an explicit slug',
      });
    }

    const status: PostStatus = input.status;
    const category: PostCategory = input.category;
    const publishedAt = status === 'published' ? now : null;
    const scheduledPublishAt =
      status === 'scheduled' ? (input.scheduledPublishAt ?? null) : null;
    const body = input.body;

    // Resolve series membership. If seriesId is supplied, look up the series
    // to denormalize the slug onto the post and validate that the series exists.
    const incomingSeriesId = input.seriesId ?? null;
    let resolvedSeriesSlug: string | null = null;
    if (incomingSeriesId) {
      const seriesItem = await getSeriesById(incomingSeriesId);
      if (!seriesItem) {
        throw new ValidationError('Validation failed', {
          seriesId: `series ${incomingSeriesId} not found`,
        });
      }
      resolvedSeriesSlug = seriesItem.slug;
    }

    const post: Post = {
      PK: `POST#${id}`,
      SK: `POST#${id}`,
      GSI1PK: 'POST#all',
      GSI1SK: publishedAt ?? now,
      id,
      entityType: 'POST',
      title: input.title,
      slug,
      body,
      excerpt: computeExcerpt(body),
      category,
      status,
      publishedAt,
      scheduledPublishAt,
      createdAt: now,
      updatedAt: now,
      featuredImageUrl: input.featuredImageUrl ?? null,
      seriesId: incomingSeriesId,
      seriesSlug: resolvedSeriesSlug,
      seriesOrder: input.seriesOrder ?? null,
      ssgEnabled: input.ssgEnabled ?? null,
    };

    const transactItems: NonNullable<
      ConstructorParameters<typeof TransactWriteCommand>[0]['TransactItems']
    > = [
      { Put: { TableName: tableName, Item: buildPostItem(post) } },
    ];

    // Slug-lookup write — audit 1.1/1.2.
    //
    // The SLUG#<slug> row is the uniqueness gate. We only write it when the
    // post becomes publicly visible (status === 'published'). Drafts and
    // posts created in the `unpublished` state do NOT take the slug, so a
    // user can rename a draft freely and a second draft can use the same
    // auto-derived slug as a sibling draft. (When a draft is later
    // promoted to `published`, updatePost writes the slug row at that
    // point — see audit 1.1/1.2 in updatePost below.)
    let slugItemIndex = -1;
    if (status === 'published') {
      slugItemIndex = transactItems.length;
      transactItems.push({
        Put: {
          TableName: tableName,
          Item: buildSlugLookupItem(slug, id),
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      });

      transactItems.push({
        Put: {
          TableName: tableName,
          Item: buildPublishedDuplicateItem(post),
        },
      });
      transactItems.push({
        Put: {
          TableName: tableName,
          Item: buildPublishedCategoryDuplicateItem(post),
        },
      });
    }

    // Series-member duplicate — written for all statuses so the admin
    // series post list can show drafts too.
    if (incomingSeriesId) {
      transactItems.push({
        Put: {
          TableName: tableName,
          Item: buildSeriesMemberItem(post),
        },
      });
    }

    try {
      await client.send(
        new TransactWriteCommand({ TransactItems: transactItems }),
      );
    } catch (err) {
      if (slugItemIndex >= 0 && isCondCheckFailedAt(err, slugItemIndex)) {
        throw new SlugConflictError(
          `slug "${slug}" is already in use`,
          slug,
        );
      }
      // Audit 1.12: if the transaction was cancelled by one or more
      // conditional checks that we don't have a specific mapping for,
      // surface them via MultiConditionalCheckError so the cancellation
      // is observable instead of masquerading as a generic 500. The
      // happy-path slug check is handled above; this falls through for
      // any future conditional writes added to createPost.
      const allFailed = failedConditionIndices(err);
      if (allFailed.length > 0) {
        throw new MultiConditionalCheckError(
          `transaction cancelled: ${allFailed.length} conditional check(s) failed`,
          allFailed,
        );
      }
      throw err;
    }

    return post;
  }

  async function updatePost(
    id: string,
    input: UpdatePostInput,
  ): Promise<Post> {
    const existing = await getPostById(id);
    if (!existing) {
      throw new NotFoundError(`Post ${id} not found`);
    }

    validatePost(input);

    // Capture the prior status as a plain string to prevent TypeScript's
    // control-flow analysis from narrowing the type in subsequent boolean
    // expressions (e.g. `priorStatus === 'published'` would otherwise
    // eliminate 'scheduled' from the type for all later comparisons).
    const priorStatus: string = existing.status;

    // Slug immutability — Requirement 14.4 + audit 1.3.
    //
    // The slug becomes mutable for unpublished/draft posts (so authors can
    // rename a draft) but is permanently locked the first time the post is
    // published. After publish (including while the post is `unpublished`,
    // since a previously-published post still owns its slot) we reject any
    // explicit slug change.
    const incomingSlug = input.slug;
    const slugWasEverPublished =
      priorStatus === 'published' ||
      (existing.publishedAt !== null && priorStatus !== 'scheduled');
    if (
      slugWasEverPublished &&
      incomingSlug !== undefined &&
      incomingSlug !== existing.slug
    ) {
      throw new ValidationError('Validation failed', {
        slug: 'slug cannot be changed after publish',
      });
    }

    const now = new Date().toISOString();
    const nextTitle = input.title ?? existing.title;
    const nextBody = input.body ?? existing.body;
    const nextCategory = input.category ?? existing.category;
    const nextStatus: PostStatus = input.status ?? existing.status;
    const nextSlug =
      slugWasEverPublished
        ? existing.slug
        : (incomingSlug ?? existing.slug);
    const nextFeatured =
      input.featuredImageUrl !== undefined
        ? input.featuredImageUrl
        : existing.featuredImageUrl;

    // publishedAt lifecycle — audit 1.5/1.7.
    //
    //   - Promotion (anything → published, when never published): set to now.
    //   - Republish (unpublished → published, post was previously published
    //     so existing.publishedAt !== null): set to now so the rows reindex
    //     at the republish time, not the original publish time.
    //   - Demote (published → unpublished): set to null so a future republish
    //     gets a fresh timestamp and the canonical row's GSI1SK ordering key
    //     reflects "no longer published".
    //   - Other transitions: preserve existing.publishedAt.
    let nextPublishedAt = existing.publishedAt;
    if (nextStatus === 'published' && priorStatus !== 'published') {
      nextPublishedAt = now;
    } else if (nextStatus === 'unpublished' && priorStatus === 'published') {
      nextPublishedAt = null;
    }

    // scheduledPublishAt lifecycle:
    //   - Set when transitioning to 'scheduled'.
    //   - Cleared when leaving 'scheduled' for any other status.
    //   - Preserved unchanged while staying 'scheduled'.
    let nextScheduledPublishAt = existing.scheduledPublishAt ?? null;
    if (nextStatus === 'scheduled') {
      nextScheduledPublishAt =
        input.scheduledPublishAt !== undefined
          ? (input.scheduledPublishAt ?? null)
          : (existing.scheduledPublishAt ?? null);
    } else if (priorStatus === 'scheduled') {
      // Leaving 'scheduled' — clear the scheduled time.
      nextScheduledPublishAt = null;
    }

    const nextExcerpt = computeExcerpt(nextBody);

    // Series membership lifecycle.
    // seriesId of undefined means "no change"; null means "remove from series".
    const nextSeriesId: string | null =
      'seriesId' in input
        ? (input.seriesId ?? null)
        : (existing.seriesId ?? null);

    let nextSeriesSlug: string | null = existing.seriesSlug ?? null;
    if (nextSeriesId !== (existing.seriesId ?? null)) {
      // Series changed — look up new series for slug denormalization.
      if (nextSeriesId) {
        const newSeries = await getSeriesById(nextSeriesId);
        if (!newSeries) {
          throw new ValidationError('Validation failed', {
            seriesId: `series ${nextSeriesId} not found`,
          });
        }
        nextSeriesSlug = newSeries.slug;
      } else {
        nextSeriesSlug = null;
      }
    }

    const nextSeriesOrder: number | null =
      'seriesOrder' in input
        ? (input.seriesOrder ?? null)
        : (existing.seriesOrder ?? null);

    // `ssgEnabled`: omit from the update payload → preserve existing
    // value; include with `null` → reset to "auto / 24h rule"; include
    // with a boolean → explicit override.
    const nextSsgEnabled: boolean | null =
      'ssgEnabled' in input
        ? (input.ssgEnabled ?? null)
        : (existing.ssgEnabled ?? null);

    const next: Post = {
      PK: `POST#${id}`,
      SK: `POST#${id}`,
      GSI1PK: 'POST#all',
      GSI1SK: nextPublishedAt ?? existing.createdAt,
      id,
      entityType: 'POST',
      title: nextTitle,
      slug: nextSlug,
      body: nextBody,
      excerpt: nextExcerpt,
      category: nextCategory,
      status: nextStatus,
      publishedAt: nextPublishedAt,
      scheduledPublishAt: nextScheduledPublishAt,
      createdAt: existing.createdAt,
      updatedAt: now,
      featuredImageUrl: nextFeatured,
      seriesId: nextSeriesId,
      seriesSlug: nextSeriesSlug,
      seriesOrder: nextSeriesOrder,
      ssgEnabled: nextSsgEnabled,
    };

    const transactItems: NonNullable<
      ConstructorParameters<typeof TransactWriteCommand>[0]['TransactItems']
    > = [
      { Put: { TableName: tableName, Item: buildPostItem(next) } },
    ];

    // Slug-lookup lifecycle — audit 1.1/1.2.
    //
    // The SLUG#<slug> row is the uniqueness gate. It is written when the
    // post first becomes publicly addressable, and we keep it through
    // unpublish (audit 1.5) so the slug stays reserved for that post even
    // while hidden. To handle the republish case (unpublished → published
    // for a post that was previously published) we use an idempotent
    // condition: the Put succeeds when either no SLUG row exists OR an
    // existing SLUG row already points to this same post. It fails (and
    // we surface SlugConflictError) only when a different post owns the
    // slug.
    //
    //   - draft/unpublished slug rename pre-publish — delete old SLUG row
    //     if it somehow exists (defensive — should not in the new
    //     lifecycle, but legacy data may have one), then write the new
    //     one.
    //   - draft → published — write SLUG row with idempotent condition.
    //   - unpublished → published — same. Idempotent so legacy SLUG row
    //     pointing to this post doesn't trip a false conflict.
    //   - published → published (body/title edits) — leave SLUG row alone.
    //   - published → unpublished — leave SLUG row alone (audit 1.5).
    let slugItemIndex = -1;
    const wasPublished = priorStatus === 'published';
    const willBePublished = nextStatus === 'published';
    const slugChanged = nextSlug !== existing.slug;

    if (slugChanged && !slugWasEverPublished) {
      // Pre-publish rename. Defensive Delete keyed on the old slug so
      // legacy SLUG rows from the buggy lifecycle (audit 1.1) are cleaned
      // up. Without an attribute_exists condition this is a safe no-op
      // when no row is present.
      transactItems.push({
        Delete: {
          TableName: tableName,
          Key: {
            PK: `SLUG#${existing.slug}`,
            SK: `SLUG#${existing.slug}`,
          },
        },
      });
    }

    if (willBePublished && !wasPublished) {
      // First publish OR republish. Idempotent conditional write — see
      // block comment above.
      slugItemIndex = transactItems.length;
      transactItems.push({
        Put: {
          TableName: tableName,
          Item: buildSlugLookupItem(nextSlug, id),
          ConditionExpression:
            'attribute_not_exists(PK) OR postId = :pid',
          ExpressionAttributeValues: { ':pid': id },
        },
      });
    } else if (slugChanged) {
      // Pre-publish rename only — write the new SLUG row with strict
      // uniqueness so two drafts can't both rename to the same slug.
      slugItemIndex = transactItems.length;
      transactItems.push({
        Put: {
          TableName: tableName,
          Item: buildSlugLookupItem(nextSlug, id),
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      });
    }

    // Synchronise the published-feed duplicate rows with the next status.
    const oldPubSK = `PUB#${id}`;
    const oldPubCatSK = `PUBCAT#${existing.category}#${id}`;
    const newPubCatSK = `PUBCAT#${nextCategory}#${id}`;

    if (wasPublished && !willBePublished) {
      // Demoted from published. Remove the per-feed duplicate rows; keep
      // the SLUG row (audit 1.5).
      transactItems.push({
        Delete: {
          TableName: tableName,
          Key: { PK: `POST#${id}`, SK: oldPubSK },
        },
      });
      transactItems.push({
        Delete: {
          TableName: tableName,
          Key: { PK: `POST#${id}`, SK: oldPubCatSK },
        },
      });
    } else if (!wasPublished && willBePublished) {
      // Promoted to published. Add duplicates.
      transactItems.push({
        Put: {
          TableName: tableName,
          Item: buildPublishedDuplicateItem(next),
        },
      });
      transactItems.push({
        Put: {
          TableName: tableName,
          Item: buildPublishedCategoryDuplicateItem(next),
        },
      });
    } else if (wasPublished && willBePublished) {
      // Stayed published; rewrite the per-status duplicate to refresh
      // denormalised fields (title/body/excerpt/etc.).
      transactItems.push({
        Put: {
          TableName: tableName,
          Item: buildPublishedDuplicateItem(next),
        },
      });
      if (oldPubCatSK !== newPubCatSK) {
        // Category changed: delete old per-category duplicate before writing
        // the new one so we don't leak orphans.
        transactItems.push({
          Delete: {
            TableName: tableName,
            Key: { PK: `POST#${id}`, SK: oldPubCatSK },
          },
        });
      }
      transactItems.push({
        Put: {
          TableName: tableName,
          Item: buildPublishedCategoryDuplicateItem(next),
        },
      });
    }

    // Series-member duplicate synchronization.
    const prevSeriesId = existing.seriesId ?? null;
    const oldSeriesMemberSK = prevSeriesId ? `SERIES_MEMBER#${prevSeriesId}#${id}` : null;
    const newSeriesMemberSK = nextSeriesId ? `SERIES_MEMBER#${nextSeriesId}#${id}` : null;

    if (prevSeriesId && prevSeriesId !== nextSeriesId) {
      // Removed from old series or moved to a different series — delete old duplicate.
      transactItems.push({
        Delete: {
          TableName: tableName,
          Key: { PK: `POST#${id}`, SK: oldSeriesMemberSK! },
        },
      });
    }
    if (nextSeriesId) {
      // Write (or refresh) the series-member duplicate for the new series.
      transactItems.push({
        Put: {
          TableName: tableName,
          Item: buildSeriesMemberItem(next),
        },
      });
    }
    // suppress unused-var warning for newSeriesMemberSK (used above implicitly via next)
    void newSeriesMemberSK;

    try {
      await client.send(
        new TransactWriteCommand({ TransactItems: transactItems }),
      );
    } catch (err) {
      if (slugItemIndex >= 0 && isCondCheckFailedAt(err, slugItemIndex)) {
        throw new SlugConflictError(
          `slug "${nextSlug}" is already in use`,
          nextSlug,
        );
      }
      // Audit 1.12 — see createPost catch for rationale.
      const allFailed = failedConditionIndices(err);
      if (allFailed.length > 0) {
        throw new MultiConditionalCheckError(
          `transaction cancelled: ${allFailed.length} conditional check(s) failed`,
          allFailed,
        );
      }
      throw err;
    }

    return next;
  }

  async function deletePost(id: string): Promise<void> {
    const existing = await getPostById(id);
    if (!existing) {
      throw new NotFoundError(`Post ${id} not found`);
    }

    const transactItems: NonNullable<
      ConstructorParameters<typeof TransactWriteCommand>[0]['TransactItems']
    > = [
      {
        Delete: {
          TableName: tableName,
          Key: { PK: `POST#${id}`, SK: `POST#${id}` },
        },
      },
      {
        Delete: {
          TableName: tableName,
          Key: {
            PK: `SLUG#${existing.slug}`,
            SK: `SLUG#${existing.slug}`,
          },
        },
      },
    ];

    if (existing.status === 'published') {
      transactItems.push({
        Delete: {
          TableName: tableName,
          Key: { PK: `POST#${id}`, SK: `PUB#${id}` },
        },
      });
      transactItems.push({
        Delete: {
          TableName: tableName,
          Key: {
            PK: `POST#${id}`,
            SK: `PUBCAT#${existing.category}#${id}`,
          },
        },
      });
    }

    if (existing.seriesId) {
      transactItems.push({
        Delete: {
          TableName: tableName,
          Key: {
            PK: `POST#${id}`,
            SK: `SERIES_MEMBER#${existing.seriesId}#${id}`,
          },
        },
      });
    }

    await client.send(
      new TransactWriteCommand({ TransactItems: transactItems }),
    );
  }

  // -------------------------------------------------------------------------
  // Project writes
  // -------------------------------------------------------------------------

  async function createProject(input: CreateProjectInput): Promise<Project> {
    validateProject(input);

    const id = randomUUID();
    const now = new Date().toISOString();
    const project: Project = {
      PK: `PROJECT#${id}`,
      SK: `PROJECT#${id}`,
      GSI1PK: 'PROJECT#all',
      GSI1SK: now,
      id,
      entityType: 'PROJECT',
      title: input.title,
      description: input.description,
      techStack: input.techStack,
      githubUrl: input.githubUrl,
      liveDemoUrl: input.liveDemoUrl ?? null,
      createdAt: now,
      updatedAt: now,
    };

    await client.send(
      new TransactWriteCommand({
        TransactItems: [
          { Put: { TableName: tableName, Item: { ...project } } },
        ],
      }),
    );

    return project;
  }

  async function getProjectById(id: string): Promise<Project | null> {
    const result = await client.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: `PROJECT#${id}`, SK: `PROJECT#${id}` },
      }),
    );
    return (result.Item as Project | undefined) ?? null;
  }

  async function updateProject(
    id: string,
    input: UpdateProjectInput,
  ): Promise<Project> {
    const existing = await getProjectById(id);
    if (!existing) {
      throw new NotFoundError(`Project ${id} not found`);
    }
    validateProject(input);

    const now = new Date().toISOString();
    const next: Project = {
      ...existing,
      title: input.title ?? existing.title,
      description: input.description ?? existing.description,
      techStack: input.techStack ?? existing.techStack,
      githubUrl: input.githubUrl ?? existing.githubUrl,
      liveDemoUrl:
        input.liveDemoUrl !== undefined
          ? input.liveDemoUrl
          : existing.liveDemoUrl,
      updatedAt: now,
    };

    await client.send(
      new TransactWriteCommand({
        TransactItems: [
          { Put: { TableName: tableName, Item: { ...next } } },
        ],
      }),
    );

    return next;
  }

  async function deleteProject(id: string): Promise<void> {
    await client.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Delete: {
              TableName: tableName,
              Key: { PK: `PROJECT#${id}`, SK: `PROJECT#${id}` },
            },
          },
        ],
      }),
    );
  }

  // -------------------------------------------------------------------------
  // Publication writes
  // -------------------------------------------------------------------------

  async function createPublication(
    input: CreatePublicationInput,
  ): Promise<Publication> {
    validatePublication(input);

    const id = randomUUID();
    const now = new Date().toISOString();
    const publication: Publication = {
      PK: `PUBLICATION#${id}`,
      SK: `PUBLICATION#${id}`,
      GSI1PK: 'PUBLICATION#all',
      GSI1SK: input.publishedDate,
      id,
      entityType: 'PUBLICATION',
      title: input.title,
      venue: input.venue,
      publishedDate: input.publishedDate,
      externalUrl: input.externalUrl,
      description: input.description ?? null,
      createdAt: now,
      updatedAt: now,
    };

    await client.send(
      new TransactWriteCommand({
        TransactItems: [
          { Put: { TableName: tableName, Item: { ...publication } } },
        ],
      }),
    );

    return publication;
  }

  async function getPublicationById(id: string): Promise<Publication | null> {
    const result = await client.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: `PUBLICATION#${id}`, SK: `PUBLICATION#${id}` },
      }),
    );
    return (result.Item as Publication | undefined) ?? null;
  }

  async function updatePublication(
    id: string,
    input: UpdatePublicationInput,
  ): Promise<Publication> {
    const existing = await getPublicationById(id);
    if (!existing) {
      throw new NotFoundError(`Publication ${id} not found`);
    }
    validatePublication(input);

    const now = new Date().toISOString();
    const nextPublishedDate = input.publishedDate ?? existing.publishedDate;
    const next: Publication = {
      ...existing,
      title: input.title ?? existing.title,
      venue: input.venue ?? existing.venue,
      publishedDate: nextPublishedDate,
      externalUrl: input.externalUrl ?? existing.externalUrl,
      // `description === undefined` means "leave as-is"; `null` is an explicit
      // clear.  Legacy records that pre-date the field may have `undefined`
      // on `existing.description`, which we normalize to `null`.
      description:
        input.description === undefined
          ? existing.description ?? null
          : input.description,
      GSI1SK: nextPublishedDate,
      updatedAt: now,
    };

    await client.send(
      new TransactWriteCommand({
        TransactItems: [
          { Put: { TableName: tableName, Item: { ...next } } },
        ],
      }),
    );

    return next;
  }

  async function deletePublication(id: string): Promise<void> {
    await client.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Delete: {
              TableName: tableName,
              Key: { PK: `PUBLICATION#${id}`, SK: `PUBLICATION#${id}` },
            },
          },
        ],
      }),
    );
  }

  // -------------------------------------------------------------------------
  // Talk writes
  // -------------------------------------------------------------------------

  function formatYearKey(year: number): string {
    // Zero-pad to 4 digits so lexicographic sort matches numeric sort.
    return year.toString().padStart(4, '0');
  }

  async function createTalk(input: CreateTalkInput): Promise<Talk> {
    validateTalk(input);

    const id = randomUUID();
    const now = new Date().toISOString();
    const talk: Talk = {
      PK: `TALK#${id}`,
      SK: `TALK#${id}`,
      GSI1PK: 'TALK#all',
      GSI1SK: formatYearKey(input.year),
      id,
      entityType: 'TALK',
      eventName: input.eventName,
      sessionTitle: input.sessionTitle,
      year: input.year,
      description: input.description ?? null,
      recordingUrl: input.recordingUrl ?? null,
      sessionPageUrl: input.sessionPageUrl ?? null,
      sessionId: input.sessionId ?? null,
      sessionType: input.sessionType ?? null,
      contentCsat: input.contentCsat ?? null,
      speakerCsat: input.speakerCsat ?? null,
      createdAt: now,
      updatedAt: now,
    };

    await client.send(
      new TransactWriteCommand({
        TransactItems: [
          { Put: { TableName: tableName, Item: { ...talk } } },
        ],
      }),
    );

    return talk;
  }

  async function getTalkById(id: string): Promise<Talk | null> {
    const result = await client.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: `TALK#${id}`, SK: `TALK#${id}` },
      }),
    );
    return (result.Item as Talk | undefined) ?? null;
  }

  async function updateTalk(
    id: string,
    input: UpdateTalkInput,
  ): Promise<Talk> {
    const existing = await getTalkById(id);
    if (!existing) {
      throw new NotFoundError(`Talk ${id} not found`);
    }
    validateTalk(input);

    const now = new Date().toISOString();
    const nextYear = input.year ?? existing.year;
    // For nullable fields we use `'key' in input` so the caller can
    // explicitly clear the value to `null` — `input.foo ?? existing.foo`
    // would treat an explicit `null` the same as "field omitted".
    const next: Talk = {
      ...existing,
      eventName: input.eventName ?? existing.eventName,
      sessionTitle: input.sessionTitle ?? existing.sessionTitle,
      year: nextYear,
      description:
        'description' in input
          ? (input.description ?? null)
          : (existing.description ?? null),
      recordingUrl:
        'recordingUrl' in input
          ? (input.recordingUrl ?? null)
          : existing.recordingUrl,
      sessionPageUrl:
        'sessionPageUrl' in input
          ? (input.sessionPageUrl ?? null)
          : existing.sessionPageUrl,
      sessionId:
        'sessionId' in input
          ? (input.sessionId ?? null)
          : (existing.sessionId ?? null),
      sessionType:
        'sessionType' in input
          ? (input.sessionType ?? null)
          : (existing.sessionType ?? null),
      contentCsat:
        'contentCsat' in input
          ? (input.contentCsat ?? null)
          : (existing.contentCsat ?? null),
      speakerCsat:
        'speakerCsat' in input
          ? (input.speakerCsat ?? null)
          : (existing.speakerCsat ?? null),
      GSI1SK: formatYearKey(nextYear),
      updatedAt: now,
    };

    await client.send(
      new TransactWriteCommand({
        TransactItems: [
          { Put: { TableName: tableName, Item: { ...next } } },
        ],
      }),
    );

    return next;
  }

  async function deleteTalk(id: string): Promise<void> {
    await client.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Delete: {
              TableName: tableName,
              Key: { PK: `TALK#${id}`, SK: `TALK#${id}` },
            },
          },
        ],
      }),
    );
  }

  // -------------------------------------------------------------------------
  // SkillGroup writes
  // -------------------------------------------------------------------------

  function formatSortOrderKey(sortOrder: number): string {
    // Zero-pad to 6 digits to allow ascending lexicographic sort across
    // negative-friendly ranges that the portfolio is unlikely to need.
    const clamped = Math.max(0, Math.trunc(sortOrder));
    return clamped.toString().padStart(6, '0');
  }

  async function getSkillGroupById(id: string): Promise<SkillGroup | null> {
    const result = await client.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: `SKILL_GROUP#${id}`, SK: `SKILL_GROUP#${id}` },
      }),
    );
    return (result.Item as SkillGroup | undefined) ?? null;
  }

  async function upsertSkillGroup(
    input: SkillGroupInput,
  ): Promise<SkillGroup> {
    validateSkillGroup(input);

    const now = new Date().toISOString();

    if (input.id) {
      const existing = await getSkillGroupById(input.id);
      if (!existing) {
        throw new NotFoundError(`SkillGroup ${input.id} not found`);
      }
      const next: SkillGroup = {
        ...existing,
        groupName: input.groupName,
        skills: input.skills,
        sortOrder: input.sortOrder,
        GSI1SK: formatSortOrderKey(input.sortOrder),
        updatedAt: now,
      };
      await client.send(
        new TransactWriteCommand({
          TransactItems: [
            { Put: { TableName: tableName, Item: { ...next } } },
          ],
        }),
      );
      return next;
    }

    const id = randomUUID();
    const created: SkillGroup = {
      PK: `SKILL_GROUP#${id}`,
      SK: `SKILL_GROUP#${id}`,
      GSI1PK: 'SKILL_GROUP#all',
      GSI1SK: formatSortOrderKey(input.sortOrder),
      id,
      entityType: 'SKILL_GROUP',
      groupName: input.groupName,
      skills: input.skills,
      sortOrder: input.sortOrder,
      createdAt: now,
      updatedAt: now,
    };
    await client.send(
      new TransactWriteCommand({
        TransactItems: [
          { Put: { TableName: tableName, Item: { ...created } } },
        ],
      }),
    );
    return created;
  }

  async function deleteSkillGroup(id: string): Promise<void> {
    await client.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Delete: {
              TableName: tableName,
              Key: { PK: `SKILL_GROUP#${id}`, SK: `SKILL_GROUP#${id}` },
            },
          },
        ],
      }),
    );
  }

  // -------------------------------------------------------------------------
  // Series reads
  // -------------------------------------------------------------------------

  async function getSeriesById(id: string): Promise<Series | null> {
    const result = await client.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: `SERIES#${id}`, SK: `SERIES#${id}` },
      }),
    );
    return (result.Item as Series | undefined) ?? null;
  }

  async function listSeries(): Promise<Series[]> {
    return queryAll<Series>({
      gsi1pk: 'SERIES#all',
      scanIndexForward: false,
    });
  }

  async function getSeriesBySlug(slug: string): Promise<SeriesWithPosts | null> {
    const lookupResult = await client.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: `SERIES_SLUG#${slug}`, SK: `SERIES_SLUG#${slug}` },
      }),
    );
    const lookup = lookupResult.Item as SeriesSlugLookup | undefined;
    if (!lookup) return null;

    const series = await getSeriesById(lookup.seriesId);
    if (!series) return null;

    // Fetch all member posts (all statuses) then filter to published only.
    const allPosts = await queryAll<Post>({
      gsi1pk: `SERIES_MEMBER#${series.id}`,
      scanIndexForward: true,
    });
    const nowIso = new Date().toISOString();
    const published = allPosts.filter(
      (p) =>
        p.status === 'published' &&
        p.publishedAt !== null &&
        p.publishedAt <= nowIso,
    );
    published.sort(sortSeriesPosts);

    return { series, posts: published };
  }

  async function listSeriesPostsAdmin(seriesId: string): Promise<Post[]> {
    const posts = await queryAll<Post>({
      gsi1pk: `SERIES_MEMBER#${seriesId}`,
      scanIndexForward: true,
    });
    posts.sort(sortSeriesPosts);
    return posts;
  }

  /**
   * Sort comparator for posts within a series.
   * Posts with an explicit seriesOrder sort numerically ascending first.
   * Posts without seriesOrder sort by publishedAt (or createdAt) ascending.
   */
  function sortSeriesPosts(a: Post, b: Post): number {
    const aHasOrder = a.seriesOrder !== null && a.seriesOrder !== undefined;
    const bHasOrder = b.seriesOrder !== null && b.seriesOrder !== undefined;

    if (aHasOrder && bHasOrder) {
      return (a.seriesOrder as number) - (b.seriesOrder as number);
    }
    if (aHasOrder) return -1;
    if (bHasOrder) return 1;

    // Both null: sort by publishedAt ascending, fall back to createdAt.
    const aTime = a.publishedAt ?? a.createdAt;
    const bTime = b.publishedAt ?? b.createdAt;
    return aTime < bTime ? -1 : aTime > bTime ? 1 : 0;
  }

  // -------------------------------------------------------------------------
  // Series writes
  // -------------------------------------------------------------------------

  async function createSeries(input: CreateSeriesInput): Promise<Series> {
    validateSeries(input);

    const id = randomUUID();
    const now = new Date().toISOString();
    const slug =
      input.slug && input.slug.length > 0
        ? input.slug
        : generateSlug(input.title);

    if (slug.length === 0) {
      throw new ValidationError('Validation failed', {
        slug: 'slug could not be derived from the title; provide an explicit slug',
      });
    }

    const series: Series = {
      PK: `SERIES#${id}`,
      SK: `SERIES#${id}`,
      GSI1PK: 'SERIES#all',
      GSI1SK: now,
      id,
      entityType: 'SERIES',
      title: input.title,
      slug,
      description: input.description,
      coverImageUrl: input.coverImageUrl ?? null,
      status: input.status,
      postCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    const slugLookup: SeriesSlugLookup = {
      PK: `SERIES_SLUG#${slug}`,
      SK: `SERIES_SLUG#${slug}`,
      seriesId: id,
      entityType: 'SERIES_SLUG_LOOKUP',
    };

    try {
      await client.send(
        new TransactWriteCommand({
          TransactItems: [
            { Put: { TableName: tableName, Item: { ...series } } },
            {
              Put: {
                TableName: tableName,
                Item: { ...slugLookup },
                ConditionExpression: 'attribute_not_exists(PK)',
              },
            },
          ],
        }),
      );
    } catch (err) {
      if (isCondCheckFailedAt(err, 1)) {
        throw new SlugConflictError(`series slug "${slug}" is already in use`, slug);
      }
      throw err;
    }

    return series;
  }

  async function updateSeries(id: string, input: UpdateSeriesInput): Promise<Series> {
    const existing = await getSeriesById(id);
    if (!existing) throw new NotFoundError(`Series ${id} not found`);

    validateSeries(input);

    const now = new Date().toISOString();
    const next: Series = {
      ...existing,
      title: input.title ?? existing.title,
      description: input.description ?? existing.description,
      coverImageUrl:
        input.coverImageUrl !== undefined
          ? input.coverImageUrl
          : existing.coverImageUrl,
      status: input.status ?? existing.status,
      updatedAt: now,
    };

    await client.send(
      new TransactWriteCommand({
        TransactItems: [
          { Put: { TableName: tableName, Item: { ...next } } },
        ],
      }),
    );

    return next;
  }

  async function deleteSeries(id: string): Promise<void> {
    const existing = await getSeriesById(id);
    if (!existing) throw new NotFoundError(`Series ${id} not found`);

    await client.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Delete: {
              TableName: tableName,
              Key: { PK: `SERIES#${id}`, SK: `SERIES#${id}` },
            },
          },
          {
            Delete: {
              TableName: tableName,
              Key: {
                PK: `SERIES_SLUG#${existing.slug}`,
                SK: `SERIES_SLUG#${existing.slug}`,
              },
            },
          },
        ],
      }),
    );
  }

  // -------------------------------------------------------------------------
  // SiteProfile (singleton)
  // -------------------------------------------------------------------------

  async function getSiteProfile(): Promise<SiteProfile | null> {
    const result = await client.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: 'PROFILE#singleton', SK: 'PROFILE#singleton' },
      }),
    );
    const item = result.Item as SiteProfile | undefined;
    if (!item) return null;
    // Default `layoutId` for legacy records written before the field
    // existed.  The default matches the original visual design.
    if (!item.layoutId) {
      return { ...item, layoutId: 'modern' };
    }
    return item;
  }

  async function upsertSiteProfile(
    input: SiteProfileInput,
  ): Promise<SiteProfile> {
    validateSiteProfile(input);

    const now = new Date().toISOString();
    const next: SiteProfile = {
      PK: 'PROFILE#singleton',
      SK: 'PROFILE#singleton',
      entityType: 'SITE_PROFILE',
      name: input.name,
      tagline: input.tagline,
      role: input.role,
      heroSummary: input.heroSummary,
      aboutBody: input.aboutBody,
      githubUrl: input.githubUrl,
      linkedinUrl: input.linkedinUrl,
      photoUrl: input.photoUrl ?? null,
      layoutId: input.layoutId,
      updatedAt: now,
    };

    await client.send(
      new TransactWriteCommand({
        TransactItems: [
          { Put: { TableName: tableName, Item: { ...next } } },
        ],
      }),
    );

    return next;
  }

  // -------------------------------------------------------------------------
  // Resume (singleton)
  // -------------------------------------------------------------------------

  async function getResume(): Promise<Resume | null> {
    const result = await client.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: 'RESUME#singleton', SK: 'RESUME#singleton' },
      }),
    );
    return (result.Item as Resume | undefined) ?? null;
  }

  async function upsertResume(input: ResumeInput): Promise<Resume> {
    validateResume(input);

    const now = new Date().toISOString();
    const next: Resume = {
      PK: 'RESUME#singleton',
      SK: 'RESUME#singleton',
      entityType: 'RESUME',
      summary: input.summary,
      jobs: input.jobs,
      education: input.education,
      skillGroups: input.skillGroups,
      certifications: input.certifications,
      updatedAt: now,
    };

    await client.send(
      new TransactWriteCommand({
        TransactItems: [
          { Put: { TableName: tableName, Item: { ...next } } },
        ],
      }),
    );

    return next;
  }

  // -------------------------------------------------------------------------
  // Presigned uploads — profile-photo only (for now).
  //
  // The asset bucket is exposed via CloudFront under `/assets/*`, so the
  // stored `publicUrl` is a site-relative path that resolves through CF.
  // We pin filenames to `profile/photo.<ext>` so each upload overwrites
  // the previous one (no orphans, no cleanup job).
  //
  // SigV4 presigned PUT URLs are short-lived (5 minutes) and embed the
  // `Content-Type` + `Content-Length` so the browser must send them
  // exactly. Mismatch → 403 from S3. The frontend reflects them via
  // the `application/json` request body the admin form sends here.
  // -------------------------------------------------------------------------

  async function createPresignedUpload(
    input: PresignUploadInput,
  ): Promise<PresignUploadResult> {
    validatePresignUpload(input);

    const bucket = process.env.ASSET_BUCKET;
    if (!bucket) {
      throw new Error('ASSET_BUCKET environment variable is not set');
    }

    const extByType: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    };
    const ext = extByType[input.contentType];
    if (!ext) {
      throw new ValidationError('Validation failed', {
        contentType: 'unsupported content type',
      });
    }

    // Per-kind key naming.  Profile is a singleton (one photo per
    // site), so it overwrites in place.  Series covers get a fresh
    // UUID per upload — the previous cover lingers as an orphan but
    // is no longer referenced by any series, which is acceptable for
    // a personal site with a handful of series.
    let key: string;
    if (input.kind === 'profile-photo') {
      key = `assets/profile/photo.${ext}`;
    } else {
      key = `assets/series/${randomUUID()}/cover.${ext}`;
    }

    const expiresInSeconds = 300;
    const s3 = getDefaultS3Client();
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: input.contentType,
      ContentLength: input.contentLength,
    });
    const uploadUrl = await getSignedUrl(s3, command, { expiresIn: expiresInSeconds });

    return {
      uploadUrl,
      publicUrl: `/${key}`,
      expiresInSeconds,
    };
  }

  return {
    listPublishedPosts,
    listPublishedPostsByCategory,
    getPostBySlug,
    getPostById,
    listAllPostsAdmin,
    listProjects,
    listPublications,
    listTalks,
    listSkillGroups,
    createPost,
    updatePost,
    deletePost,
    createProject,
    updateProject,
    deleteProject,
    createPublication,
    updatePublication,
    deletePublication,
    createTalk,
    updateTalk,
    deleteTalk,
    upsertSkillGroup,
    deleteSkillGroup,
    listSeries,
    getSeriesBySlug,
    getSeriesById,
    listSeriesPostsAdmin,
    createSeries,
    updateSeries,
    deleteSeries,
    getSiteProfile,
    upsertSiteProfile,
    getResume,
    upsertResume,
    createPresignedUpload,
  };
}

// ---------------------------------------------------------------------------
// Default repository (lazy, env-driven)
// ---------------------------------------------------------------------------

let cachedDefaultRepository: Repository | null = null;
let cachedDefaultClient: DynamoDBDocumentClient | null = null;
let cachedDefaultS3Client: S3Client | null = null;

/**
 * Returns a singleton S3 client.  Reused across presigned-URL requests
 * so each invocation skips client construction + credential discovery.
 */
function getDefaultS3Client(): S3Client {
  if (!cachedDefaultS3Client) {
    cachedDefaultS3Client = new S3Client({});
  }
  return cachedDefaultS3Client;
}

/**
 * Returns a singleton Repository bound to a default DocumentClient and the
 * table name from `process.env.TABLE_NAME`. Lambda handlers should use this;
 * tests should call {@link createRepository} directly with an injected client.
 */
export function getDefaultRepository(): Repository {
  if (cachedDefaultRepository) return cachedDefaultRepository;

  const tableName = process.env.TABLE_NAME;
  if (!tableName) {
    throw new Error(
      'TABLE_NAME environment variable is not set; cannot construct default repository.',
    );
  }

  if (!cachedDefaultClient) {
    cachedDefaultClient = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
      marshallOptions: {
        removeUndefinedValues: true,
      },
    });
  }

  cachedDefaultRepository = createRepository({
    client: cachedDefaultClient,
    tableName,
  });
  return cachedDefaultRepository;
}

/**
 * Clears the cached default repository (test hook).
 */
export function resetDefaultRepository(): void {
  cachedDefaultRepository = null;
  cachedDefaultClient = null;
}
