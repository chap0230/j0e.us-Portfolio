/**
 * Input validation layer for the Content API write handler.
 *
 * Each `validate*` function inspects an incoming `Create*Input` or
 * `Update*Input` payload and enforces the field constraints declared in the
 * data models (see design.md / requirements.md sections 9, 10, 6.9). On
 * failure, a single {@link ValidationError} is thrown carrying a
 * `fieldErrors` map of field → human-readable message; this gives the Admin
 * UI everything it needs to render field-level error indicators in one round
 * trip.
 *
 * Design notes:
 *   - These validators are pure, synchronous, and free of I/O. They do NOT
 *     check uniqueness or existence; those checks live in the repository
 *     layer (slug uniqueness via DynamoDB conditional writes).
 *   - For Update inputs, individual fields are optional; a missing field is
 *     treated as "no change" and is not validated. A field that is present
 *     but invalid is rejected.
 *   - URL fields use the WHATWG `URL` parser and additionally require an
 *     `https:` scheme — http://, file://, javascript:, etc. are rejected.
 *
 * Requirements: 9.5, 9.14, 10.2, 10.3, 10.4, 6.9
 */

import { ValidationError } from './errors';
import type {
  CreatePostInput,
  CreateProjectInput,
  CreatePublicationInput,
  CreateSeriesInput,
  CreateTalkInput,
  LayoutId,
  PostCategory,
  PostStatus,
  PresignUploadInput,
  ResumeCertification,
  ResumeEducation,
  ResumeInput,
  ResumeJob,
  ResumeSkillGroupBlock,
  SeriesStatus,
  SiteProfileInput,
  SkillGroupInput,
  UpdatePostInput,
  UpdateProjectInput,
  UpdatePublicationInput,
  UpdateSeriesInput,
  UpdateTalkInput,
} from '../types/index';

const ALLOWED_LAYOUT_IDS: ReadonlySet<LayoutId> = new Set<LayoutId>([
  'modern',
  'minimal',
  'mono',
  'magazine',
  'brutalist',
  'soft',
  'cyber',
  'notebook',
  'grid',
  'letter',
]);

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const TITLE_MAX = 200;
const BODY_MAX = 100_000;
const SLUG_MAX = 200;
const PROJECT_DESCRIPTION_MAX = 500;
const PUBLICATION_VENUE_MAX = 100;
const PUBLICATION_DESCRIPTION_MAX = 2000;
const TALK_DESCRIPTION_MAX = 300;
const TALK_SESSION_ID_MAX = 50;
const TALK_SESSION_TYPE_MAX = 80;
const TALK_CSAT_MIN = 0;
const TALK_CSAT_MAX = 5;
const SKILL_GROUP_NAME_MAX = 100;
const SKILL_NAME_MAX = 50;
const TECH_STACK_TAG_MAX = 50;
const TECH_STACK_MIN_ITEMS = 1;
const TECH_STACK_MAX_ITEMS = 8;
const SKILLS_MIN_ITEMS = 1;
const SKILLS_MAX_ITEMS = 50;
const TALK_YEAR_MIN = 2000;
const TALK_YEAR_MAX = 2099;

const SERIES_DESCRIPTION_MAX = 1000;

const ALLOWED_POST_CATEGORIES: ReadonlySet<PostCategory> = new Set<PostCategory>([
  'AI',
  'Cloud',
  'Projects',
  'General',
]);

const ALLOWED_POST_STATUSES: ReadonlySet<PostStatus> = new Set<PostStatus>([
  'draft',
  'published',
  'unpublished',
  'scheduled',
]);

const ALLOWED_SERIES_STATUSES: ReadonlySet<SeriesStatus> = new Set<SeriesStatus>([
  'active',
  'complete',
]);

const SLUG_PATTERN = /^[a-z0-9-]+$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// ---------------------------------------------------------------------------
// Generic field-level checks
// ---------------------------------------------------------------------------

type Errors = Record<string, string>;

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function checkRequiredString(
  errors: Errors,
  field: string,
  value: unknown,
  maxLength: number,
): void {
  if (!isString(value) || value.length === 0) {
    errors[field] = `${field} is required`;
    return;
  }
  if (value.length > maxLength) {
    errors[field] = `${field} must be ${maxLength} characters or fewer`;
  }
}

function checkOptionalString(
  errors: Errors,
  field: string,
  value: unknown,
  maxLength: number,
): void {
  if (value === undefined || value === null) return;
  if (!isString(value)) {
    errors[field] = `${field} must be a string`;
    return;
  }
  if (value.length > maxLength) {
    errors[field] = `${field} must be ${maxLength} characters or fewer`;
  }
}

/**
 * Description fields that are required by the domain (e.g. Project, Talk)
 * but may legitimately be the empty string. Only the upper bound is enforced.
 */
function checkBoundedString(
  errors: Errors,
  field: string,
  value: unknown,
  maxLength: number,
): void {
  if (!isString(value)) {
    errors[field] = `${field} must be a string`;
    return;
  }
  if (value.length > maxLength) {
    errors[field] = `${field} must be ${maxLength} characters or fewer`;
  }
}

function checkHttpsUrl(errors: Errors, field: string, value: unknown): void {
  if (!isString(value) || value.length === 0) {
    errors[field] = `${field} is required`;
    return;
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    errors[field] = `${field} must be a valid URL`;
    return;
  }
  if (parsed.protocol !== 'https:') {
    errors[field] = `${field} must use the https:// scheme`;
  }
}

function checkOptionalHttpsUrl(
  errors: Errors,
  field: string,
  value: unknown,
): void {
  if (value === undefined || value === null || value === '') return;
  if (!isString(value)) {
    errors[field] = `${field} must be a string`;
    return;
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    errors[field] = `${field} must be a valid URL`;
    return;
  }
  if (parsed.protocol !== 'https:') {
    errors[field] = `${field} must use the https:// scheme`;
  }
}

function checkPostCategory(
  errors: Errors,
  field: string,
  value: unknown,
): void {
  if (!isString(value) || !ALLOWED_POST_CATEGORIES.has(value as PostCategory)) {
    errors[field] = `${field} must be one of: ${[...ALLOWED_POST_CATEGORIES].join(', ')}`;
  }
}

function checkPostStatus(errors: Errors, field: string, value: unknown): void {
  if (!isString(value) || !ALLOWED_POST_STATUSES.has(value as PostStatus)) {
    errors[field] = `${field} must be one of: ${[...ALLOWED_POST_STATUSES].join(', ')}`;
  }
}

function checkSlug(errors: Errors, field: string, value: unknown): void {
  if (value === undefined || value === null || value === '') return;
  if (!isString(value)) {
    errors[field] = `${field} must be a string`;
    return;
  }
  if (value.length > SLUG_MAX) {
    errors[field] = `${field} must be ${SLUG_MAX} characters or fewer`;
    return;
  }
  if (!SLUG_PATTERN.test(value)) {
    errors[field] = `${field} must contain only lowercase letters, numbers, and hyphens`;
  }
}

function checkTechStack(errors: Errors, field: string, value: unknown): void {
  if (!Array.isArray(value)) {
    errors[field] = `${field} must be an array`;
    return;
  }
  if (
    value.length < TECH_STACK_MIN_ITEMS ||
    value.length > TECH_STACK_MAX_ITEMS
  ) {
    errors[field] = `${field} must contain between ${TECH_STACK_MIN_ITEMS} and ${TECH_STACK_MAX_ITEMS} items`;
    return;
  }
  for (let i = 0; i < value.length; i++) {
    const tag = value[i];
    if (!isString(tag) || tag.length === 0) {
      errors[`${field}[${i}]`] = `${field}[${i}] must be a non-empty string`;
      continue;
    }
    if (tag.length > TECH_STACK_TAG_MAX) {
      errors[`${field}[${i}]`] =
        `${field}[${i}] must be ${TECH_STACK_TAG_MAX} characters or fewer`;
    }
  }
}

function checkSkills(errors: Errors, field: string, value: unknown): void {
  if (!Array.isArray(value)) {
    errors[field] = `${field} must be an array`;
    return;
  }
  if (value.length < SKILLS_MIN_ITEMS || value.length > SKILLS_MAX_ITEMS) {
    errors[field] = `${field} must contain between ${SKILLS_MIN_ITEMS} and ${SKILLS_MAX_ITEMS} items`;
    return;
  }
  for (let i = 0; i < value.length; i++) {
    const skill = value[i];
    if (!isString(skill) || skill.length === 0) {
      errors[`${field}[${i}]`] = `${field}[${i}] must be a non-empty string`;
      continue;
    }
    if (skill.length > SKILL_NAME_MAX) {
      errors[`${field}[${i}]`] =
        `${field}[${i}] must be ${SKILL_NAME_MAX} characters or fewer`;
    }
  }
}

function checkTalkYear(errors: Errors, field: string, value: unknown): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    errors[field] = `${field} must be a number`;
    return;
  }
  if (!Number.isInteger(value)) {
    errors[field] = `${field} must be an integer`;
    return;
  }
  if (value < TALK_YEAR_MIN || value > TALK_YEAR_MAX) {
    errors[field] = `${field} must be between ${TALK_YEAR_MIN} and ${TALK_YEAR_MAX}`;
  }
}

function checkScheduledPublishAt(
  errors: Errors,
  field: string,
  value: unknown,
  status: unknown,
): void {
  if (status !== 'scheduled') {
    // Not scheduling — field must be absent or null.
    return;
  }
  if (value === undefined || value === null || value === '') {
    errors[field] = `${field} is required when status is 'scheduled'`;
    return;
  }
  if (typeof value !== 'string') {
    errors[field] = `${field} must be an ISO 8601 datetime string`;
    return;
  }
  const ts = Date.parse(value);
  if (Number.isNaN(ts)) {
    errors[field] = `${field} must be a valid ISO 8601 datetime`;
    return;
  }
  if (ts <= Date.now()) {
    errors[field] = `${field} must be in the future`;
  }
}

function checkSeriesStatus(errors: Errors, field: string, value: unknown): void {
  if (!isString(value) || !ALLOWED_SERIES_STATUSES.has(value as SeriesStatus)) {
    errors[field] = `${field} must be one of: ${[...ALLOWED_SERIES_STATUSES].join(', ')}`;
  }
}

const SERIES_ORDER_MAX = 10_000;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function checkSeriesOrder(errors: Errors, field: string, value: unknown): void {
  if (value === undefined || value === null) return;
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > SERIES_ORDER_MAX
  ) {
    errors[field] = `${field} must be a positive integer no greater than ${SERIES_ORDER_MAX}`;
  }
}

function checkSeriesId(errors: Errors, field: string, value: unknown): void {
  if (value === undefined || value === null) return;
  if (!isString(value) || !UUID_PATTERN.test(value)) {
    errors[field] = `${field} must be a valid UUID`;
  }
}

function checkIsoDate(errors: Errors, field: string, value: unknown): void {
  if (!isString(value) || value.length === 0) {
    errors[field] = `${field} is required`;
    return;
  }
  if (!ISO_DATE_PATTERN.test(value)) {
    errors[field] = `${field} must be an ISO date in YYYY-MM-DD format`;
    return;
  }
  // Verify the date components describe a real calendar date.
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number.parseInt(yearStr, 10);
  const month = Number.parseInt(monthStr, 10);
  const day = Number.parseInt(dayStr, 10);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    errors[field] = `${field} must be a valid calendar date`;
  }
}

function checkInteger(errors: Errors, field: string, value: unknown): void {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    errors[field] = `${field} must be an integer`;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function throwIfErrors(errors: Errors): void {
  if (Object.keys(errors).length === 0) return;
  throw new ValidationError('Validation failed', errors);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value)
  );
}

function ensureObject(input: unknown): Record<string, unknown> {
  if (!isPlainObject(input)) {
    throw new ValidationError('Validation failed', {
      _root: 'request body must be an object',
    });
  }
  return input;
}

// ---------------------------------------------------------------------------
// Post
// ---------------------------------------------------------------------------

/**
 * Validates a Post create or update payload.
 *
 * On a `CreatePostInput`, `title`, `body`, `category`, and `status` are
 * required. On an `UpdatePostInput`, every field is optional; `slug` is
 * accepted at the top level for parity with the create path even though the
 * declared `UpdatePostInput` type omits it (slug is immutable post-publish —
 * that policy is enforced in the repository, not here).
 *
 * Requirements: 9.5, 9.14
 */
export function validatePost(input: CreatePostInput | UpdatePostInput): void {
  const obj = ensureObject(input);
  const errors: Errors = {};

  const isCreate = 'title' in obj && 'body' in obj && 'category' in obj && 'status' in obj;

  if (isCreate || obj.title !== undefined) {
    checkRequiredString(errors, 'title', obj.title, TITLE_MAX);
  }
  if (isCreate || obj.body !== undefined) {
    checkRequiredString(errors, 'body', obj.body, BODY_MAX);
  }
  if (isCreate || obj.category !== undefined) {
    checkPostCategory(errors, 'category', obj.category);
  }
  if (isCreate || obj.status !== undefined) {
    checkPostStatus(errors, 'status', obj.status);
  }

  // Slug is optional in CreatePostInput; UpdatePostInput omits it but defend
  // against extra fields by validating if present.
  checkSlug(errors, 'slug', (obj as { slug?: unknown }).slug);

  // featuredImageUrl is optional and nullable; if present and non-null it
  // must be a valid HTTPS URL.
  if (
    obj.featuredImageUrl !== undefined &&
    obj.featuredImageUrl !== null
  ) {
    checkOptionalHttpsUrl(
      errors,
      'featuredImageUrl',
      obj.featuredImageUrl,
    );
  }

  // scheduledPublishAt is required when status === 'scheduled'.
  checkScheduledPublishAt(
    errors,
    'scheduledPublishAt',
    obj.scheduledPublishAt,
    obj.status,
  );

  // seriesId — optional UUID v4 or null.
  checkSeriesId(errors, 'seriesId', (obj as { seriesId?: unknown }).seriesId);

  // seriesOrder — optional positive integer or null.
  checkSeriesOrder(errors, 'seriesOrder', (obj as { seriesOrder?: unknown }).seriesOrder);

  // ssgEnabled — optional boolean or null.  Anything else is rejected
  // so a stray string ("true", "yes") doesn't silently get coerced.
  const rawSsgEnabled = (obj as { ssgEnabled?: unknown }).ssgEnabled;
  if (
    rawSsgEnabled !== undefined &&
    rawSsgEnabled !== null &&
    typeof rawSsgEnabled !== 'boolean'
  ) {
    errors.ssgEnabled = 'ssgEnabled must be a boolean or null';
  }

  throwIfErrors(errors);
}

// ---------------------------------------------------------------------------
// Project
// ---------------------------------------------------------------------------

/**
 * Validates a Project create or update payload.
 *
 * Requirements: 10.2
 */
export function validateProject(
  input: CreateProjectInput | UpdateProjectInput,
): void {
  const obj = ensureObject(input);
  const errors: Errors = {};

  const hasAnyRequired =
    'title' in obj ||
    'description' in obj ||
    'techStack' in obj ||
    'githubUrl' in obj;
  const isCreate =
    hasAnyRequired &&
    'title' in obj &&
    'description' in obj &&
    'techStack' in obj &&
    'githubUrl' in obj;

  if (isCreate || obj.title !== undefined) {
    checkRequiredString(errors, 'title', obj.title, TITLE_MAX);
  }
  if (isCreate || obj.description !== undefined) {
    checkBoundedString(
      errors,
      'description',
      obj.description,
      PROJECT_DESCRIPTION_MAX,
    );
  }
  if (isCreate || obj.techStack !== undefined) {
    checkTechStack(errors, 'techStack', obj.techStack);
  }
  if (isCreate || obj.githubUrl !== undefined) {
    checkHttpsUrl(errors, 'githubUrl', obj.githubUrl);
  }
  if (obj.liveDemoUrl !== undefined && obj.liveDemoUrl !== null) {
    checkOptionalHttpsUrl(errors, 'liveDemoUrl', obj.liveDemoUrl);
  }

  throwIfErrors(errors);
}

// ---------------------------------------------------------------------------
// Publication
// ---------------------------------------------------------------------------

/**
 * Validates a Publication create or update payload.
 *
 * Requirements: 10.3
 */
export function validatePublication(
  input: CreatePublicationInput | UpdatePublicationInput,
): void {
  const obj = ensureObject(input);
  const errors: Errors = {};

  const isCreate =
    'title' in obj &&
    'venue' in obj &&
    'publishedDate' in obj &&
    'externalUrl' in obj;

  if (isCreate || obj.title !== undefined) {
    checkRequiredString(errors, 'title', obj.title, TITLE_MAX);
  }
  if (isCreate || obj.venue !== undefined) {
    checkRequiredString(errors, 'venue', obj.venue, PUBLICATION_VENUE_MAX);
  }
  if (isCreate || obj.publishedDate !== undefined) {
    checkIsoDate(errors, 'publishedDate', obj.publishedDate);
  }
  if (isCreate || obj.externalUrl !== undefined) {
    checkHttpsUrl(errors, 'externalUrl', obj.externalUrl);
  }
  if (obj.description !== undefined && obj.description !== null) {
    checkBoundedString(
      errors,
      'description',
      obj.description,
      PUBLICATION_DESCRIPTION_MAX,
    );
  }

  throwIfErrors(errors);
}

// ---------------------------------------------------------------------------
// Talk
// ---------------------------------------------------------------------------

/**
 * Validates a Talk create or update payload.
 *
 * Requirements: 10.4, 6.9
 */
export function validateTalk(input: CreateTalkInput | UpdateTalkInput): void {
  const obj = ensureObject(input);
  const errors: Errors = {};

  // `description` was made optional in 2026-05 when the seeded talk
  // archive added ~30 historical entries that have no abstract.  Only
  // the three identity fields (event, session title, year) are still
  // required on create.
  const isCreate =
    'eventName' in obj && 'sessionTitle' in obj && 'year' in obj;

  if (isCreate || obj.eventName !== undefined) {
    checkRequiredString(errors, 'eventName', obj.eventName, TITLE_MAX);
  }
  if (isCreate || obj.sessionTitle !== undefined) {
    checkRequiredString(errors, 'sessionTitle', obj.sessionTitle, TITLE_MAX);
  }
  if (isCreate || obj.year !== undefined) {
    checkTalkYear(errors, 'year', obj.year);
  }
  if (obj.description !== undefined && obj.description !== null) {
    checkBoundedString(
      errors,
      'description',
      obj.description,
      TALK_DESCRIPTION_MAX,
    );
  }
  if (obj.recordingUrl !== undefined && obj.recordingUrl !== null) {
    checkOptionalHttpsUrl(errors, 'recordingUrl', obj.recordingUrl);
  }
  if (obj.sessionPageUrl !== undefined && obj.sessionPageUrl !== null) {
    checkOptionalHttpsUrl(errors, 'sessionPageUrl', obj.sessionPageUrl);
  }
  if (obj.sessionId !== undefined && obj.sessionId !== null) {
    checkBoundedString(errors, 'sessionId', obj.sessionId, TALK_SESSION_ID_MAX);
  }
  if (obj.sessionType !== undefined && obj.sessionType !== null) {
    checkBoundedString(
      errors,
      'sessionType',
      obj.sessionType,
      TALK_SESSION_TYPE_MAX,
    );
  }
  if (obj.contentCsat !== undefined && obj.contentCsat !== null) {
    checkCsatScore(errors, 'contentCsat', obj.contentCsat);
  }
  if (obj.speakerCsat !== undefined && obj.speakerCsat !== null) {
    checkCsatScore(errors, 'speakerCsat', obj.speakerCsat);
  }

  throwIfErrors(errors);
}

function checkCsatScore(errors: Errors, field: string, value: unknown): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    errors[field] = `${field} must be a number between ${TALK_CSAT_MIN} and ${TALK_CSAT_MAX}`;
    return;
  }
  if (value < TALK_CSAT_MIN || value > TALK_CSAT_MAX) {
    errors[field] = `${field} must be between ${TALK_CSAT_MIN} and ${TALK_CSAT_MAX}`;
  }
}

// ---------------------------------------------------------------------------
// SkillGroup
// ---------------------------------------------------------------------------

/**
 * Validates a SkillGroup upsert payload.
 *
 * Requirements: 10.4, 7.4
 */
export function validateSkillGroup(input: SkillGroupInput): void {
  const obj = ensureObject(input);
  const errors: Errors = {};

  checkRequiredString(errors, 'groupName', obj.groupName, SKILL_GROUP_NAME_MAX);
  checkSkills(errors, 'skills', obj.skills);
  checkInteger(errors, 'sortOrder', obj.sortOrder);
  checkOptionalString(errors, 'id', obj.id, 200);

  throwIfErrors(errors);
}

// ---------------------------------------------------------------------------
// Series
// ---------------------------------------------------------------------------

export function validateSeries(
  input: CreateSeriesInput | UpdateSeriesInput,
): void {
  const obj = ensureObject(input);
  const errors: Errors = {};

  const isCreate = 'title' in obj && 'description' in obj && 'status' in obj;

  if (isCreate || obj.title !== undefined) {
    checkRequiredString(errors, 'title', obj.title, TITLE_MAX);
  }
  if (isCreate || obj.description !== undefined) {
    checkRequiredString(errors, 'description', obj.description, SERIES_DESCRIPTION_MAX);
  }
  if (isCreate || obj.status !== undefined) {
    checkSeriesStatus(errors, 'status', obj.status);
  }

  // slug is validated on create only (immutable after create, not in UpdateSeriesInput)
  checkSlug(errors, 'slug', (obj as { slug?: unknown }).slug);

  if (obj.coverImageUrl !== undefined && obj.coverImageUrl !== null) {
    // Accept either an https:// URL or a site-relative /assets/... path
    // (produced by the presigned-upload flow), same as the profile photo.
    checkPhotoUrl(errors, 'coverImageUrl', obj.coverImageUrl);
  }

  throwIfErrors(errors);
}

// ---------------------------------------------------------------------------
// SiteProfile
// ---------------------------------------------------------------------------

const PROFILE_NAME_MAX = 100;
const PROFILE_TAGLINE_MAX = 200;
const PROFILE_ROLE_MAX = 200;
const PROFILE_HERO_SUMMARY_MAX = 1000;
const PROFILE_ABOUT_BODY_MAX = 5000;
const RESUME_SUMMARY_MAX = 2000;
const RESUME_TEXT_MAX = 200;
const RESUME_BULLET_MAX = 500;
const RESUME_NOTES_MAX = 1000;
const RESUME_DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const RESUME_MAX_JOBS = 50;
const RESUME_MAX_EDUCATION = 20;
const RESUME_MAX_SKILL_GROUPS = 20;
const RESUME_MAX_CERTS = 50;
const RESUME_MAX_BULLETS = 20;
const RESUME_MAX_SKILL_ITEMS = 30;
// Resume "Core Competencies" / skill phrases are longer than the homepage's
// short skill tags — bump the per-item character cap so descriptive
// phrases ("Distributed Systems & Global-Scale Architectures") fit.
const RESUME_SKILL_ITEM_MAX = 200;

/**
 * Photo URL field — accepts either a fully-qualified HTTPS URL or a
 * site-relative `/assets/...` path produced by the upload flow.
 *
 * The presign endpoint hands the admin a `publicUrl` of the form
 * `/assets/profile/<filename>`, which the browser stores into the profile
 * directly; rejecting site-relative paths here would break the upload
 * round-trip.
 */
function checkPhotoUrl(errors: Errors, field: string, value: unknown): void {
  if (value === undefined || value === null || value === '') return;
  if (!isString(value)) {
    errors[field] = `${field} must be a string`;
    return;
  }
  if (value.startsWith('/assets/')) {
    if (value.length > 500) {
      errors[field] = `${field} must be 500 characters or fewer`;
    }
    return;
  }
  checkOptionalHttpsUrl(errors, field, value);
}

export function validateSiteProfile(input: SiteProfileInput): void {
  const obj = ensureObject(input);
  const errors: Errors = {};

  checkRequiredString(errors, 'name', obj.name, PROFILE_NAME_MAX);
  checkRequiredString(errors, 'tagline', obj.tagline, PROFILE_TAGLINE_MAX);
  checkRequiredString(errors, 'role', obj.role, PROFILE_ROLE_MAX);
  checkRequiredString(errors, 'heroSummary', obj.heroSummary, PROFILE_HERO_SUMMARY_MAX);
  checkRequiredString(errors, 'aboutBody', obj.aboutBody, PROFILE_ABOUT_BODY_MAX);
  checkHttpsUrl(errors, 'githubUrl', obj.githubUrl);
  checkHttpsUrl(errors, 'linkedinUrl', obj.linkedinUrl);
  checkPhotoUrl(errors, 'photoUrl', obj.photoUrl);
  if (
    typeof obj.layoutId !== 'string' ||
    !ALLOWED_LAYOUT_IDS.has(obj.layoutId as LayoutId)
  ) {
    errors.layoutId = `layoutId must be one of: ${[...ALLOWED_LAYOUT_IDS].join(', ')}`;
  }

  throwIfErrors(errors);
}

// ---------------------------------------------------------------------------
// Resume
// ---------------------------------------------------------------------------

function checkResumeMonthDate(
  errors: Errors,
  field: string,
  value: unknown,
  required: boolean,
): void {
  if (value === null || value === undefined || value === '') {
    if (required) errors[field] = `${field} is required`;
    return;
  }
  if (!isString(value) || !RESUME_DATE_PATTERN.test(value)) {
    errors[field] = `${field} must be in YYYY-MM format`;
  }
}

function checkResumeJob(errors: Errors, prefix: string, raw: unknown): void {
  if (!isPlainObject(raw)) {
    errors[prefix] = `${prefix} must be an object`;
    return;
  }
  const job = raw as Partial<ResumeJob>;
  checkRequiredString(errors, `${prefix}.title`, job.title, RESUME_TEXT_MAX);
  checkRequiredString(errors, `${prefix}.company`, job.company, RESUME_TEXT_MAX);
  checkOptionalString(errors, `${prefix}.location`, job.location, RESUME_TEXT_MAX);
  checkResumeMonthDate(errors, `${prefix}.startDate`, job.startDate, true);
  checkResumeMonthDate(errors, `${prefix}.endDate`, job.endDate, false);
  if (!Array.isArray(job.bullets)) {
    errors[`${prefix}.bullets`] = `${prefix}.bullets must be an array`;
  } else if (job.bullets.length > RESUME_MAX_BULLETS) {
    errors[`${prefix}.bullets`] =
      `${prefix}.bullets must contain ${RESUME_MAX_BULLETS} items or fewer`;
  } else {
    for (let i = 0; i < job.bullets.length; i++) {
      const bullet = job.bullets[i];
      if (!isString(bullet) || bullet.length === 0) {
        errors[`${prefix}.bullets[${i}]`] =
          `${prefix}.bullets[${i}] must be a non-empty string`;
      } else if (bullet.length > RESUME_BULLET_MAX) {
        errors[`${prefix}.bullets[${i}]`] =
          `${prefix}.bullets[${i}] must be ${RESUME_BULLET_MAX} characters or fewer`;
      }
    }
  }
}

function checkResumeEducation(errors: Errors, prefix: string, raw: unknown): void {
  if (!isPlainObject(raw)) {
    errors[prefix] = `${prefix} must be an object`;
    return;
  }
  const edu = raw as Partial<ResumeEducation>;
  checkRequiredString(errors, `${prefix}.degree`, edu.degree, RESUME_TEXT_MAX);
  checkRequiredString(errors, `${prefix}.school`, edu.school, RESUME_TEXT_MAX);
  checkOptionalString(errors, `${prefix}.location`, edu.location, RESUME_TEXT_MAX);
  // Both education dates optional — a resume may list a degree without
  // exact attendance dates (common for short programs, study-abroad,
  // mid-career degrees, etc.).
  checkResumeMonthDate(errors, `${prefix}.startDate`, edu.startDate, false);
  checkResumeMonthDate(errors, `${prefix}.endDate`, edu.endDate, false);
  checkOptionalString(errors, `${prefix}.notes`, edu.notes, RESUME_NOTES_MAX);
}

function checkResumeSkillGroupBlock(
  errors: Errors,
  prefix: string,
  raw: unknown,
): void {
  if (!isPlainObject(raw)) {
    errors[prefix] = `${prefix} must be an object`;
    return;
  }
  const group = raw as Partial<ResumeSkillGroupBlock>;
  checkRequiredString(errors, `${prefix}.category`, group.category, RESUME_TEXT_MAX);
  if (!Array.isArray(group.items)) {
    errors[`${prefix}.items`] = `${prefix}.items must be an array`;
  } else if (group.items.length === 0 || group.items.length > RESUME_MAX_SKILL_ITEMS) {
    errors[`${prefix}.items`] =
      `${prefix}.items must contain between 1 and ${RESUME_MAX_SKILL_ITEMS} items`;
  } else {
    for (let i = 0; i < group.items.length; i++) {
      const item = group.items[i];
      if (!isString(item) || item.length === 0) {
        errors[`${prefix}.items[${i}]`] =
          `${prefix}.items[${i}] must be a non-empty string`;
      } else if (item.length > RESUME_SKILL_ITEM_MAX) {
        errors[`${prefix}.items[${i}]`] =
          `${prefix}.items[${i}] must be ${RESUME_SKILL_ITEM_MAX} characters or fewer`;
      }
    }
  }
}

function checkResumeCertification(
  errors: Errors,
  prefix: string,
  raw: unknown,
): void {
  if (!isPlainObject(raw)) {
    errors[prefix] = `${prefix} must be an object`;
    return;
  }
  const cert = raw as Partial<ResumeCertification>;
  checkRequiredString(errors, `${prefix}.name`, cert.name, RESUME_TEXT_MAX);
  checkRequiredString(errors, `${prefix}.issuer`, cert.issuer, RESUME_TEXT_MAX);
  // Certification date is optional — many resumes list certs without a
  // specific issue month, or as "expired" without a date.
  checkResumeMonthDate(errors, `${prefix}.date`, cert.date, false);
  if (cert.url !== undefined && cert.url !== null && cert.url !== '') {
    checkOptionalHttpsUrl(errors, `${prefix}.url`, cert.url);
  }
}

export function validateResume(input: ResumeInput): void {
  const obj = ensureObject(input);
  const errors: Errors = {};

  if (!isString(obj.summary)) {
    errors.summary = 'summary must be a string';
  } else if (obj.summary.length > RESUME_SUMMARY_MAX) {
    errors.summary = `summary must be ${RESUME_SUMMARY_MAX} characters or fewer`;
  }

  if (!Array.isArray(obj.jobs)) {
    errors.jobs = 'jobs must be an array';
  } else if (obj.jobs.length > RESUME_MAX_JOBS) {
    errors.jobs = `jobs must contain ${RESUME_MAX_JOBS} items or fewer`;
  } else {
    obj.jobs.forEach((job, i) =>
      checkResumeJob(errors, `jobs[${i}]`, job),
    );
  }

  if (!Array.isArray(obj.education)) {
    errors.education = 'education must be an array';
  } else if (obj.education.length > RESUME_MAX_EDUCATION) {
    errors.education = `education must contain ${RESUME_MAX_EDUCATION} items or fewer`;
  } else {
    obj.education.forEach((edu, i) =>
      checkResumeEducation(errors, `education[${i}]`, edu),
    );
  }

  if (!Array.isArray(obj.skillGroups)) {
    errors.skillGroups = 'skillGroups must be an array';
  } else if (obj.skillGroups.length > RESUME_MAX_SKILL_GROUPS) {
    errors.skillGroups =
      `skillGroups must contain ${RESUME_MAX_SKILL_GROUPS} items or fewer`;
  } else {
    obj.skillGroups.forEach((group, i) =>
      checkResumeSkillGroupBlock(errors, `skillGroups[${i}]`, group),
    );
  }

  if (!Array.isArray(obj.certifications)) {
    errors.certifications = 'certifications must be an array';
  } else if (obj.certifications.length > RESUME_MAX_CERTS) {
    errors.certifications = `certifications must contain ${RESUME_MAX_CERTS} items or fewer`;
  } else {
    obj.certifications.forEach((cert, i) =>
      checkResumeCertification(errors, `certifications[${i}]`, cert),
    );
  }

  throwIfErrors(errors);
}

// ---------------------------------------------------------------------------
// Presigned upload
// ---------------------------------------------------------------------------

const ALLOWED_PHOTO_TYPES: ReadonlySet<string> = new Set<string>([
  'image/jpeg',
  'image/png',
  'image/webp',
]);
const MAX_UPLOAD_BYTES = 2_000_000; // 2 MB cap
const ALLOWED_UPLOAD_KINDS: ReadonlySet<PresignUploadInput['kind']> = new Set<
  PresignUploadInput['kind']
>(['profile-photo', 'series-cover']);

export function validatePresignUpload(input: PresignUploadInput): void {
  const obj = ensureObject(input);
  const errors: Errors = {};

  if (
    typeof obj.kind !== 'string' ||
    !ALLOWED_UPLOAD_KINDS.has(obj.kind as PresignUploadInput['kind'])
  ) {
    errors.kind = `kind must be one of: ${[...ALLOWED_UPLOAD_KINDS].join(', ')}`;
  }
  if (!isString(obj.contentType) || !ALLOWED_PHOTO_TYPES.has(obj.contentType)) {
    errors.contentType =
      `contentType must be one of: ${[...ALLOWED_PHOTO_TYPES].join(', ')}`;
  }
  if (
    typeof obj.contentLength !== 'number' ||
    !Number.isInteger(obj.contentLength) ||
    obj.contentLength <= 0 ||
    obj.contentLength > MAX_UPLOAD_BYTES
  ) {
    errors.contentLength =
      `contentLength must be a positive integer no greater than ${MAX_UPLOAD_BYTES}`;
  }

  throwIfErrors(errors);
}
