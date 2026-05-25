/**
 * Shared TypeScript types for the site
 * Used by both Lambda handlers and the Next.js frontend.
 */

// ---------------------------------------------------------------------------
// Union types
// ---------------------------------------------------------------------------

export type PostCategory = 'AI' | 'Cloud' | 'Projects' | 'General';

export type PostStatus = 'draft' | 'published' | 'unpublished' | 'scheduled';

export type SeriesStatus = 'active' | 'complete';

// ---------------------------------------------------------------------------
// DynamoDB key shape types
// ---------------------------------------------------------------------------

export type PostPK = `POST#${string}`;
export type PostSK = `POST#${string}`;
export type SlugPK = `SLUG#${string}`;
export type SlugSK = `SLUG#${string}`;
export type SeriesPK = `SERIES#${string}`;
export type SeriesSK = `SERIES#${string}`;
export type SeriesSlugPK = `SERIES_SLUG#${string}`;
export type SeriesSlugSK = `SERIES_SLUG#${string}`;
export type ProjectPK = `PROJECT#${string}`;
export type ProjectSK = `PROJECT#${string}`;
export type PublicationPK = `PUBLICATION#${string}`;
export type PublicationSK = `PUBLICATION#${string}`;
export type TalkPK = `TALK#${string}`;
export type TalkSK = `TALK#${string}`;
export type SkillGroupPK = `SKILL_GROUP#${string}`;
export type SkillGroupSK = `SKILL_GROUP#${string}`;
export type SiteProfilePK = 'PROFILE#singleton';
export type SiteProfileSK = 'PROFILE#singleton';
export type ResumePK = 'RESUME#singleton';
export type ResumeSK = 'RESUME#singleton';

// ---------------------------------------------------------------------------
// Entity interfaces
// ---------------------------------------------------------------------------

/**
 * A blog post authored by Joe.
 * Requirements: 8.1, 9.5
 */
export interface Post {
  // DynamoDB keys
  PK: PostPK; // POST#<uuid>
  SK: PostSK; // POST#<uuid>
  GSI1PK: string; // POST#published | POST#published#<category> | POST#all
  GSI1SK: string; // ISO 8601 publication date (for ordering)

  // Domain fields
  id: string; // UUID v4
  entityType: 'POST';
  title: string; // max 200 chars
  slug: string; // URL-safe, max 200 chars
  body: string; // Markdown, max 100,000 chars
  excerpt: string; // first 200 chars of body (computed on write)
  category: PostCategory;
  status: PostStatus;
  publishedAt: string | null; // ISO 8601 or null
  scheduledPublishAt: string | null; // ISO 8601 or null — set when status === 'scheduled'
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
  featuredImageUrl: string | null;
  // Series membership — null when the post does not belong to a series.
  seriesId: string | null;
  seriesSlug: string | null; // denormalized; series slugs are immutable
  seriesOrder: number | null; // explicit part number; null = order by publishedAt
  /**
   * Per-post SSG override.
   *   - `true`            : always emit a static page at build (HTTP 200,
   *                         per-post OG tags) — overrides the 24h rule.
   *   - `false`           : never emit; always serve via the runtime
   *                         /404.html → PostFallback path — overrides the
   *                         24h rule.
   *   - `null`/`undefined`: follow the default rule — SSG once the post
   *                         hasn't been updated in 24h (see
   *                         `src/lib/post-ssg-eligibility.ts`).
   * Optional in the type so legacy DynamoDB records lacking the field
   * still parse without a migration.
   */
  ssgEnabled?: boolean | null;
}

/**
 * Slug lookup record — separate DynamoDB item for O(1) slug → post resolution.
 * Requirements: 9.8, 14.1
 */
export interface SlugLookup {
  PK: SlugPK; // SLUG#<slug>
  SK: SlugSK; // SLUG#<slug>
  postId: string; // UUID of the owning post
  entityType: 'SLUG_LOOKUP';
}

/**
 * A series groups related posts into an ordered, navigable collection.
 */
export interface Series {
  PK: SeriesPK; // SERIES#<uuid>
  SK: SeriesSK; // SERIES#<uuid>
  GSI1PK: 'SERIES#all';
  GSI1SK: string; // createdAt ISO 8601

  id: string;
  entityType: 'SERIES';
  title: string; // max 200 chars
  slug: string; // URL-safe, max 200 chars — immutable once set
  description: string; // max 1000 chars
  coverImageUrl: string | null;
  status: SeriesStatus; // 'active' | 'complete'
  postCount: number; // denormalized count maintained by repository
  createdAt: string;
  updatedAt: string;
}

/**
 * Series slug lookup — O(1) slug → series id resolution.
 */
export interface SeriesSlugLookup {
  PK: SeriesSlugPK; // SERIES_SLUG#<slug>
  SK: SeriesSlugSK; // SERIES_SLUG#<slug>
  seriesId: string;
  entityType: 'SERIES_SLUG_LOOKUP';
}

/**
 * A Series together with its ordered, published posts.
 * Returned by GET /api/series/{slug}.
 */
export interface SeriesWithPosts {
  series: Series;
  posts: Post[];
}

/**
 * A featured project entry.
 * Requirements: 10.2
 */
export interface Project {
  PK: ProjectPK; // PROJECT#<uuid>
  SK: ProjectSK; // PROJECT#<uuid>
  GSI1PK: 'PROJECT#all';
  GSI1SK: string; // createdAt ISO 8601 (for stable ordering)

  id: string;
  entityType: 'PROJECT';
  title: string; // max 200 chars
  description: string; // max 500 chars
  techStack: string[]; // 1–8 tags, each max 50 chars
  githubUrl: string;
  liveDemoUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * An external publication (whitepaper, blog post, etc.).
 * Requirements: 10.3
 */
export interface Publication {
  PK: PublicationPK; // PUBLICATION#<uuid>
  SK: PublicationSK; // PUBLICATION#<uuid>
  GSI1PK: 'PUBLICATION#all';
  GSI1SK: string; // publishedDate ISO 8601 (for date-desc ordering)

  id: string;
  entityType: 'PUBLICATION';
  title: string; // max 200 chars
  venue: string; // max 100 chars
  publishedDate: string; // ISO 8601 date (YYYY-MM-DD)
  externalUrl: string;
  // Free-form abstract.  Optional — many seeded entries were imported
  // without one, and existing DynamoDB records pre-dating this field
  // will deserialize with `description === undefined`, which callers
  // treat the same as `null`.
  description: string | null; // max 2000 chars
  createdAt: string;
  updatedAt: string;
}

/**
 * A public speaking engagement.
 * Requirements: 10.4
 */
export interface Talk {
  PK: TalkPK; // TALK#<uuid>
  SK: TalkSK; // TALK#<uuid>
  GSI1PK: 'TALK#all';
  GSI1SK: string; // zero-padded year string e.g. "2024" (for year-desc ordering)

  id: string;
  entityType: 'TALK';
  eventName: string; // max 200 chars
  sessionTitle: string; // max 200 chars
  year: number; // 2000–2099
  /** Free-form abstract.  Optional — many older talks were seeded without one. */
  description: string | null; // max 300 chars
  recordingUrl: string | null;
  sessionPageUrl: string | null;
  /**
   * Admin-only fields below.  Surfaced in the `/admin/talks` editor for
   * record-keeping but intentionally hidden from the public Speaking
   * section as of 2026-05.
   */
  /** Event/track code such as "ARC304" or "DAT206".  Max 50 chars. */
  sessionId: string | null;
  /** Session format — Breakout / Chalk Talk / Workshop / Builders / etc.  Max 80 chars. */
  sessionType: string | null;
  /** Post-event content rating, 0–5 (one decimal).  `null` when unscored. */
  contentCsat: number | null;
  /** Post-event speaker rating, 0–5 (one decimal).  `null` when unscored. */
  speakerCsat: number | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * A named group of skills/competencies.
 * Requirements: 10.4
 */
export interface SkillGroup {
  PK: SkillGroupPK; // SKILL_GROUP#<uuid>
  SK: SkillGroupSK; // SKILL_GROUP#<uuid>
  GSI1PK: 'SKILL_GROUP#all';
  GSI1SK: string; // sortOrder zero-padded e.g. "001"

  id: string;
  entityType: 'SKILL_GROUP';
  groupName: string; // e.g. "Cloud Architecture"
  skills: string[]; // individual skill names
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * Identifier of the active sitewide layout/theme.  See
 * `components/layouts/registry.tsx` for the rendered counterparts.
 * Persisted on `SiteProfile.layoutId` and read at runtime by the
 * `LayoutThemeProvider` to set the `data-layout` attribute on
 * `<html>` and dispatch the homepage to the correct component.
 */
export type LayoutId =
  | 'modern'
  | 'minimal'
  | 'mono'
  | 'magazine'
  | 'brutalist'
  | 'soft'
  | 'cyber'
  | 'notebook'
  | 'grid'
  | 'letter';

/**
 * Site profile — singleton entity holding admin-editable hero/about content
 * (name, tagline, bio, social links, profile photo) plus the active
 * sitewide layout id.
 *
 * Stored at PK=SK=`PROFILE#singleton`. Public GET /api/profile returns this
 * verbatim; the public site uses it to overlay the build-time defaults from
 * site-config.ts. Missing record → 404, frontend falls back to defaults.
 */
export interface SiteProfile {
  PK: SiteProfilePK;
  SK: SiteProfileSK;

  entityType: 'SITE_PROFILE';
  name: string;
  tagline: string;
  role: string;
  heroSummary: string;
  aboutBody: string;
  githubUrl: string;
  linkedinUrl: string;
  photoUrl: string | null;
  layoutId: LayoutId;
  updatedAt: string;
}

/**
 * Resume — singleton structured resume entity.
 *
 * Stored at PK=SK=`RESUME#singleton`. Public GET /api/resume returns the
 * whole object; admin PUTs the whole object back. Single-item simplicity
 * lets us avoid pagination/listing for the resume.
 */
export interface ResumeJob {
  title: string;
  company: string;
  location: string;
  startDate: string; // YYYY-MM
  endDate: string | null; // YYYY-MM, null = present
  bullets: string[];
}

export interface ResumeEducation {
  degree: string;
  school: string;
  location: string;
  startDate: string | null; // YYYY-MM, null when the date is unknown / omitted
  endDate: string | null; // YYYY-MM, null = present or unknown
  notes: string;
}

export interface ResumeSkillGroupBlock {
  category: string;
  items: string[];
}

export interface ResumeCertification {
  name: string;
  issuer: string;
  date: string | null; // YYYY-MM, null when the cert has no specific date
  url: string | null;
}

export interface Resume {
  PK: ResumePK;
  SK: ResumeSK;

  entityType: 'RESUME';
  summary: string;
  jobs: ResumeJob[];
  education: ResumeEducation[];
  skillGroups: ResumeSkillGroupBlock[];
  certifications: ResumeCertification[];
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Generic response types
// ---------------------------------------------------------------------------

/**
 * Paginated list response shape returned by GET /api/posts.
 * Requirements: 8.5
 */
export interface PaginatedResponse<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

/**
 * Standard API error response shape.
 * Requirements: 15.5
 */
export interface ApiError {
  error: {
    code:
      | 'SLUG_CONFLICT'
      | 'NOT_FOUND'
      | 'VALIDATION_ERROR'
      | 'UNAUTHORIZED'
      | 'INTERNAL_ERROR';
    message: string; // Human-readable; never contains stack traces or internal details
    /**
     * Optional field-level error map for VALIDATION_ERROR responses. Keys are
     * field names (e.g. `title`, `techStack[2]`); values are human-readable
     * messages describing what is wrong with that field. Surfaced by the
     * write handler so the Admin UI can render field-level error indicators
     * without a second round trip.
     */
    fieldErrors?: Record<string, string>;
  };
}

// ---------------------------------------------------------------------------
// Input / update types
// ---------------------------------------------------------------------------

/**
 * Input for creating a new Post.
 * Requirements: 9.5
 */
export interface CreatePostInput {
  title: string; // required, max 200 chars
  body: string; // required, max 100,000 chars
  category: PostCategory;
  status: PostStatus;
  slug?: string; // optional override, max 200 chars
  featuredImageUrl?: string | null;
  scheduledPublishAt?: string | null; // ISO 8601 — required when status === 'scheduled'
  seriesId?: string | null;
  seriesOrder?: number | null;
  /** See `Post.ssgEnabled`. Omit to default to `null` (auto / 24h rule). */
  ssgEnabled?: boolean | null;
}

/**
 * Input for updating an existing Post.
 * Requirements: 9.5, 9.9
 *
 * Audit 1.3: `slug` is now part of the type so unpublished/draft posts can
 * be renamed before they go public. The repository is the canonical guard
 * — it will reject any incoming slug change when the post has ever been
 * published. Callers must only include `slug` when the post is currently
 * a draft or has never been published; the form (components/admin/post-form.tsx)
 * is responsible for omitting it whenever `slugLocked` is true.
 */
export interface UpdatePostInput {
  title?: string; // max 200 chars
  body?: string; // max 100,000 chars
  category?: PostCategory;
  status?: PostStatus;
  /**
   * Optional slug override. Permitted only while the post has never been
   * published (i.e. `publishedAt === null`). Any attempt to change the slug
   * after first publish is rejected by the repository as a validation
   * error. (See audit 1.3 / Requirement 14.4.)
   */
  slug?: string;
  featuredImageUrl?: string | null;
  scheduledPublishAt?: string | null; // ISO 8601 — required when status === 'scheduled'
  seriesId?: string | null;
  seriesOrder?: number | null;
  /** See `Post.ssgEnabled`. Omit to leave the current value unchanged. */
  ssgEnabled?: boolean | null;
}

/**
 * Input for creating a new Project.
 * Requirements: 10.2
 */
export interface CreateProjectInput {
  title: string; // max 200 chars
  description: string; // max 500 chars
  techStack: string[]; // 1–8 tags, each max 50 chars
  githubUrl: string;
  liveDemoUrl?: string | null;
}

/**
 * Input for updating an existing Project.
 * Requirements: 10.2
 */
export interface UpdateProjectInput {
  title?: string;
  description?: string;
  techStack?: string[];
  githubUrl?: string;
  liveDemoUrl?: string | null;
}

/**
 * Input for creating a new Publication.
 * Requirements: 10.3
 */
export interface CreatePublicationInput {
  title: string; // max 200 chars
  venue: string; // max 100 chars
  publishedDate: string; // ISO 8601 date (YYYY-MM-DD)
  externalUrl: string;
  /** Optional abstract; max 2000 chars. */
  description?: string | null;
}

/**
 * Input for updating an existing Publication.
 * Requirements: 10.3
 */
export interface UpdatePublicationInput {
  title?: string;
  venue?: string;
  publishedDate?: string;
  externalUrl?: string;
  description?: string | null;
}

/**
 * Input for creating a new Talk.
 * Requirements: 10.4
 */
export interface CreateTalkInput {
  eventName: string; // max 200 chars
  sessionTitle: string; // max 200 chars
  year: number; // 2000–2099
  /** Optional abstract; max 300 chars. */
  description?: string | null;
  recordingUrl?: string | null;
  sessionPageUrl?: string | null;
  /** Admin-only metadata; see {@link Talk} for field semantics. */
  sessionId?: string | null;
  sessionType?: string | null;
  contentCsat?: number | null;
  speakerCsat?: number | null;
}

/**
 * Input for updating an existing Talk.
 * Requirements: 10.4
 */
export interface UpdateTalkInput {
  eventName?: string;
  sessionTitle?: string;
  year?: number;
  description?: string | null;
  recordingUrl?: string | null;
  sessionPageUrl?: string | null;
  sessionId?: string | null;
  sessionType?: string | null;
  contentCsat?: number | null;
  speakerCsat?: number | null;
}

/**
 * Input for creating or updating a SkillGroup (upsert semantics).
 * Requirements: 10.4
 */
export interface SkillGroupInput {
  id?: string; // omit for create, provide for update
  groupName: string;
  skills: string[];
  sortOrder: number;
}

/**
 * Input for creating a new Series.
 */
export interface CreateSeriesInput {
  title: string; // max 200 chars
  slug?: string; // optional override; auto-derived from title if omitted
  description: string; // max 1000 chars
  coverImageUrl?: string | null;
  status: SeriesStatus;
}

/**
 * Input for updating an existing Series.
 */
export interface UpdateSeriesInput {
  title?: string;
  description?: string;
  coverImageUrl?: string | null;
  status?: SeriesStatus;
  // slug is intentionally absent — series slugs are immutable once set
}

/**
 * Input for upserting the SiteProfile singleton.
 * Every field is required so admin writes are unambiguous (no partial merge).
 */
export interface SiteProfileInput {
  name: string;
  tagline: string;
  role: string;
  heroSummary: string;
  aboutBody: string;
  githubUrl: string;
  linkedinUrl: string;
  photoUrl: string | null;
  layoutId: LayoutId;
}

/**
 * Input for upserting the Resume singleton.
 */
export interface ResumeInput {
  summary: string;
  jobs: ResumeJob[];
  education: ResumeEducation[];
  skillGroups: ResumeSkillGroupBlock[];
  certifications: ResumeCertification[];
}

/**
 * Request body for POST /api/admin/uploads/presign.
 *
 * `kind` constrains where in the asset bucket the upload lands and what
 * filename pattern is allowed; the lambda picks the S3 key.
 *   - `profile-photo`: overwrites `assets/profile/photo.<ext>` (singleton).
 *   - `series-cover`:  writes `assets/series/<uuid>/cover.<ext>` (one
 *                      fresh key per upload — old covers linger in the
 *                      bucket but are no longer referenced by any
 *                      series, which is acceptable for a personal site).
 *
 * `contentType` is reflected back into the presigned URL signature and
 * must be sent verbatim as the PUT request's Content-Type header.
 */
export interface PresignUploadInput {
  kind: 'profile-photo' | 'series-cover';
  contentType: string;
  contentLength: number; // bytes; server caps at 2_000_000
}

/**
 * Response body for POST /api/admin/uploads/presign.
 *
 * `uploadUrl` is a short-lived presigned S3 PUT URL the browser uses to
 * upload directly to the asset bucket. `publicUrl` is the CloudFront URL
 * the admin should store in the profile's photoUrl after the PUT succeeds.
 */
export interface PresignUploadResult {
  uploadUrl: string;
  publicUrl: string;
  expiresInSeconds: number;
}
