'use client';

import { useEffect, useId, useState, type FormEvent } from 'react';

import {
  ApiError,
  ApiSlugConflictError,
  ApiValidationError,
  apiClient,
} from '../../src/lib/api-client';
import { cleanPostBody } from '../../src/lib/post-formatting';
import {
  SSG_AGE_THRESHOLD_HOURS,
  describeSsgStatus,
} from '../../src/lib/post-ssg-eligibility';
import type {
  CreatePostInput,
  Post,
  PostCategory,
  PostStatus,
  Series,
  UpdatePostInput,
} from '../../src/types/index';

import { PostBodyEditor } from './post-body-editor';
import { SlugField } from './slug-field';

/**
 * `PostForm` — shared admin form for creating and editing Posts.
 *
 * Used by both `/admin/posts/new` and `/admin/posts/[id]`. The component
 * is fully self-contained: it owns all form state (title, body, category,
 * status, slug) and exposes a single `onSubmit` callback that the parent
 * page wires to `apiClient.createPost` or `apiClient.updatePost`.
 *
 * ## Client-side validation (Requirement 9.14)
 *
 * Before invoking `onSubmit`, the form rejects:
 *   - empty title (after trim)
 *   - empty body (after trim)
 *   - title longer than {@link TITLE_MAX} characters
 *   - body longer than {@link BODY_MAX} characters
 *
 * Inline field-level errors are rendered next to each invalid input. The
 * Submit button does NOT call the API while client-side errors exist —
 * this is a hard short-circuit so we never produce a network request that
 * we know would 400 server-side.
 *
 * ## Slug behavior (Requirement 9.12)
 *
 * The slug field is delegated to {@link SlugField}, which auto-generates
 * from the title until the user types into it. When `lockedSlug` is `true`
 * (set by the edit page when the post is published) the field renders
 * read-only with a notice.
 *
 * ## Error surfacing (Requirement 9.13)
 *
 * After a failed API call:
 *   - {@link ApiSlugConflictError} (HTTP 409) → field-level slug error
 *   - {@link ApiValidationError} (HTTP 400) → top-level error region with
 *     the server message; field-level errors when the API returns
 *     `fieldErrors`
 *   - any other {@link ApiError} → top-level error region with `err.message`
 *   - any non-`ApiError` → generic "Something went wrong" message
 *
 * Validates: Requirements 9.5, 9.9, 9.12, 9.14
 */

// Mirrors `src/lib/validation.ts` so the client rejects the same lengths
// the server rejects, avoiding a needless 400 round trip.
const TITLE_MAX = 200;
const BODY_MAX = 100_000;

/**
 * Tri-state form choice for the per-post SSG override. Mapped to the
 * persisted `ssgEnabled` boolean | null on submit:
 *   - `'auto'`          → `null`  (follow the 24h rule)
 *   - `'force-ssg'`     → `true`  (always pre-render at build time)
 *   - `'force-dynamic'` → `false` (always client-render via 404 fallback)
 */
type SsgChoice = 'auto' | 'force-ssg' | 'force-dynamic';

const POST_CATEGORIES: readonly PostCategory[] = [
  'AI',
  'Cloud',
  'Projects',
  'General',
];

const POST_STATUSES: readonly PostStatus[] = [
  'draft',
  'published',
  'unpublished',
  'scheduled',
];

export interface PostFormInitialValues {
  title?: string;
  body?: string;
  category?: PostCategory;
  status?: PostStatus;
  slug?: string;
  scheduledPublishAt?: string | null;
  seriesId?: string | null;
  seriesOrder?: number | null;
  /**
   * Per-post SSG override.  `null`/`undefined` = follow the 24h auto
   * rule (default).  `true` = force SSG on next build regardless of
   * age.  `false` = never SSG (always serve dynamically).
   */
  ssgEnabled?: boolean | null;
  /**
   * ISO `updatedAt` of the post being edited — used by the SSG
   * control to display the current effective state (e.g. "Auto ·
   * SSG-eligible now").  Only relevant in edit mode.
   */
  updatedAt?: string;
}

export interface PostFormProps {
  /**
   * Mode of the form. In `'create'` mode the submit button reads "Create
   * post" and the `onSubmit` callback receives a {@link CreatePostInput};
   * in `'edit'` mode the button reads "Save changes" and the callback
   * receives an {@link UpdatePostInput}. Status defaults differ as well —
   * `'draft'` for new posts, the post's current status for edits.
   */
  mode: 'create' | 'edit';

  /** Initial values to seed the form. Used to pre-populate the edit page. */
  initialValues?: PostFormInitialValues;

  /**
   * When `true`, the slug field is rendered read-only. The edit page
   * passes `true` whenever the post being edited is currently published
   * (Requirement 9.12).
   */
  lockedSlug?: boolean;

  /**
   * Submission callback. Receives the fully-validated form payload. The
   * shape is `CreatePostInput` in create mode and `UpdatePostInput` in
   * edit mode (the latter omits `slug`, which is server-immutable after
   * publish — see {@link UpdatePostInput}).
   *
   * Rejecting the returned promise lets the form surface API errors via
   * its own error UI.
   */
  onSubmit:
    | ((data: CreatePostInput) => Promise<Post>)
    | ((data: UpdatePostInput) => Promise<Post>);

  /**
   * Optional slot rendered after the submit/cancel row. Used by the edit
   * page to render its Delete button + ConfirmDialog without forcing the
   * form to know about deletion.
   */
  extraActions?: React.ReactNode;
}

interface FieldErrors {
  title?: string;
  body?: string;
  slug?: string;
  scheduledPublishAt?: string;
  seriesOrder?: string;
}

export function PostForm({
  mode,
  initialValues,
  lockedSlug = false,
  onSubmit,
  extraActions,
}: PostFormProps): JSX.Element {
  const titleId = useId();
  const categoryId = useId();
  const statusId = useId();
  const scheduledAtId = useId();
  const bodyLabelId = useId();
  const formErrorId = useId();
  const seriesId = useId();
  const seriesOrderId = useId();
  const ssgFieldsetId = useId();

  const [title, setTitle] = useState<string>(initialValues?.title ?? '');
  const [body, setBody] = useState<string>(initialValues?.body ?? '');
  const [category, setCategory] = useState<PostCategory>(
    initialValues?.category ?? 'General',
  );
  const [status, setStatus] = useState<PostStatus>(
    initialValues?.status ?? 'draft',
  );
  const [slug, setSlug] = useState<string>(initialValues?.slug ?? '');
  const [scheduledPublishAt, setScheduledPublishAt] = useState<string>(
    initialValues?.scheduledPublishAt ?? '',
  );
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>(
    initialValues?.seriesId ?? '',
  );
  const [seriesOrder, setSeriesOrder] = useState<string>(
    initialValues?.seriesOrder != null ? String(initialValues.seriesOrder) : '',
  );
  const [seriesList, setSeriesList] = useState<Series[]>([]);

  const initialSsgChoice: SsgChoice =
    initialValues?.ssgEnabled === true
      ? 'force-ssg'
      : initialValues?.ssgEnabled === false
        ? 'force-dynamic'
        : 'auto';
  const [ssgChoice, setSsgChoice] = useState<SsgChoice>(initialSsgChoice);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    apiClient.getSeries().then((list) => {
      if (!cancelled) setSeriesList(list);
    }).catch(() => {
      // Non-fatal — picker simply shows no options
    });
    return () => { cancelled = true; };
  }, []);

  function validate(): FieldErrors {
    const errors: FieldErrors = {};
    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();

    if (trimmedTitle.length === 0) {
      errors.title = 'Title is required.';
    } else if (title.length > TITLE_MAX) {
      errors.title = `Title must be ${TITLE_MAX} characters or fewer.`;
    }

    if (trimmedBody.length === 0) {
      errors.body = 'Body is required.';
    } else if (body.length > BODY_MAX) {
      errors.body = `Body must be ${BODY_MAX.toLocaleString()} characters or fewer.`;
    }

    if (status === 'scheduled') {
      if (scheduledPublishAt.trim().length === 0) {
        errors.scheduledPublishAt = 'Scheduled publish time is required.';
      } else if (new Date(scheduledPublishAt).getTime() <= Date.now()) {
        errors.scheduledPublishAt = 'Scheduled publish time must be in the future.';
      }
    }

    if (seriesOrder.trim().length > 0) {
      const n = Number(seriesOrder.trim());
      if (!Number.isInteger(n) || n < 1) {
        errors.seriesOrder = 'Part number must be a positive integer.';
      }
    }

    return errors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting) return;

    setFormError(null);
    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      // Hard stop — Requirement 9.14 says we must not call the API when
      // the title or body is empty client-side.
      return;
    }

    setSubmitting(true);
    try {
      const parsedSeriesOrder =
        seriesOrder.trim().length > 0 ? Number(seriesOrder.trim()) : null;
      const ssgEnabledValue: boolean | null =
        ssgChoice === 'force-ssg'
          ? true
          : ssgChoice === 'force-dynamic'
            ? false
            : null;

      if (mode === 'create') {
        const payload: CreatePostInput = {
          title,
          body,
          category,
          status,
        };
        if (slug.trim().length > 0) {
          payload.slug = slug;
        }
        if (status === 'scheduled' && scheduledPublishAt.trim().length > 0) {
          payload.scheduledPublishAt = scheduledPublishAt;
        }
        payload.seriesId = selectedSeriesId.length > 0 ? selectedSeriesId : null;
        payload.seriesOrder = parsedSeriesOrder;
        payload.ssgEnabled = ssgEnabledValue;
        await (onSubmit as (data: CreatePostInput) => Promise<Post>)(payload);
      } else {
        const payload: UpdatePostInput = {
          title,
          body,
          category,
          status,
        };
        if (!lockedSlug && slug.trim().length > 0) {
          payload.slug = slug;
        }
        if (status === 'scheduled' && scheduledPublishAt.trim().length > 0) {
          payload.scheduledPublishAt = scheduledPublishAt;
        } else if (status !== 'scheduled') {
          payload.scheduledPublishAt = null;
        }
        payload.seriesId = selectedSeriesId.length > 0 ? selectedSeriesId : null;
        payload.seriesOrder = parsedSeriesOrder;
        payload.ssgEnabled = ssgEnabledValue;
        await (onSubmit as (data: UpdatePostInput) => Promise<Post>)(payload);
      }
    } catch (err) {
      handleApiError(err);
    } finally {
      // Always reset so the button doesn't stay stuck on "Saving…"
      // after a successful submit.
      setSubmitting(false);
    }
  }

  function handleApiError(err: unknown): void {
    if (err instanceof ApiSlugConflictError) {
      setFieldErrors((prev) => ({ ...prev, slug: err.message }));
      setFormError('Slug already in use. Please choose another.');
      return;
    }
    if (err instanceof ApiValidationError) {
      setFormError(err.message);
      return;
    }
    if (err instanceof ApiError) {
      setFormError(err.message);
      return;
    }
    setFormError('Something went wrong. Please try again.');
  }

  const submitLabel =
    mode === 'create'
      ? submitting
        ? 'Creating…'
        : 'Create post'
      : submitting
        ? 'Saving…'
        : 'Save changes';

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      aria-describedby={formError ? formErrorId : undefined}
      className="flex flex-col gap-6"
    >
      <div className="flex flex-col gap-1">
        <label
          htmlFor={titleId}
          className="text-sm font-medium text-slate-700 dark:text-slate-200"
        >
          Title
        </label>
        <input
          id={titleId}
          name="title"
          type="text"
          maxLength={TITLE_MAX}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            if (fieldErrors.title) {
              setFieldErrors((prev) => ({ ...prev, title: undefined }));
            }
          }}
          aria-invalid={fieldErrors.title ? 'true' : undefined}
          aria-describedby={
            fieldErrors.title ? `${titleId}-error` : undefined
          }
          required
          className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50"
        />
        {fieldErrors.title ? (
          <p
            id={`${titleId}-error`}
            role="alert"
            className="text-sm text-red-600 dark:text-red-400"
          >
            {fieldErrors.title}
          </p>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label
            htmlFor={categoryId}
            className="text-sm font-medium text-slate-700 dark:text-slate-200"
          >
            Category
          </label>
          <select
            id={categoryId}
            name="category"
            value={category}
            onChange={(e) => setCategory(e.target.value as PostCategory)}
            className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50"
          >
            {POST_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor={statusId}
            className="text-sm font-medium text-slate-700 dark:text-slate-200"
          >
            Status
          </label>
          <select
            id={statusId}
            name="status"
            value={status}
            onChange={(e) => setStatus(e.target.value as PostStatus)}
            className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50"
          >
            {POST_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {status === 'scheduled' ? (
        <div className="flex flex-col gap-1">
          <label
            htmlFor={scheduledAtId}
            className="text-sm font-medium text-slate-700 dark:text-slate-200"
          >
            Scheduled publish time
          </label>
          <input
            id={scheduledAtId}
            name="scheduledPublishAt"
            type="datetime-local"
            value={scheduledPublishAt}
            onChange={(e) => {
              setScheduledPublishAt(e.target.value);
              if (fieldErrors.scheduledPublishAt) {
                setFieldErrors((prev) => ({ ...prev, scheduledPublishAt: undefined }));
              }
            }}
            aria-invalid={fieldErrors.scheduledPublishAt ? 'true' : undefined}
            aria-describedby={
              fieldErrors.scheduledPublishAt ? `${scheduledAtId}-error` : undefined
            }
            className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50"
          />
          {fieldErrors.scheduledPublishAt ? (
            <p
              id={`${scheduledAtId}-error`}
              role="alert"
              className="text-sm text-red-600 dark:text-red-400"
            >
              {fieldErrors.scheduledPublishAt}
            </p>
          ) : null}
        </div>
      ) : null}

      <SlugField
        title={title}
        value={slug}
        onChange={setSlug}
        locked={lockedSlug}
      />
      {fieldErrors.slug ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {fieldErrors.slug}
        </p>
      ) : null}

      {/* Series picker */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label
            htmlFor={seriesId}
            className="text-sm font-medium text-slate-700 dark:text-slate-200"
          >
            Series <span className="font-normal text-slate-500">(optional)</span>
          </label>
          <select
            id={seriesId}
            name="seriesId"
            value={selectedSeriesId}
            onChange={(e) => setSelectedSeriesId(e.target.value)}
            className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50"
          >
            <option value="">— None —</option>
            {seriesList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor={seriesOrderId}
            className="text-sm font-medium text-slate-700 dark:text-slate-200"
          >
            Part # <span className="font-normal text-slate-500">(optional)</span>
          </label>
          <input
            id={seriesOrderId}
            name="seriesOrder"
            type="number"
            min={1}
            step={1}
            value={seriesOrder}
            onChange={(e) => {
              setSeriesOrder(e.target.value);
              if (fieldErrors.seriesOrder) {
                setFieldErrors((prev) => ({ ...prev, seriesOrder: undefined }));
              }
            }}
            aria-invalid={fieldErrors.seriesOrder ? 'true' : undefined}
            disabled={selectedSeriesId.length === 0}
            placeholder="auto"
            className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50"
          />
          {fieldErrors.seriesOrder ? (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {fieldErrors.seriesOrder}
            </p>
          ) : null}
        </div>
      </div>

      <SsgChoiceFieldset
        fieldsetId={ssgFieldsetId}
        ssgChoice={ssgChoice}
        onChange={setSsgChoice}
        currentStatus={status}
        updatedAt={initialValues?.updatedAt}
      />

      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-3">
          <span
            id={bodyLabelId}
            className="text-sm font-medium text-slate-700 dark:text-slate-200"
          >
            Body
          </span>
          <button
            type="button"
            onClick={() => setBody(cleanPostBody(body))}
            disabled={cleanPostBody(body) === body}
            title="Strip the editor's unnecessary backslash escapes (\~, \_, \=, \.) and normalise *** thematic breaks to ---"
            className="inline-flex h-7 items-center rounded-full border border-slate-300 px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Clean formatting
          </button>
        </div>
        <PostBodyEditor
          value={body}
          onChange={setBody}
          ariaLabelledBy={bodyLabelId}
        />
        {fieldErrors.body ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {fieldErrors.body}
          </p>
        ) : null}
      </div>

      {/* Top-level error region. Always present in the DOM so AT users
          encounter the same landmark; populated only when an API or
          validation error is active. */}
      <div
        id={formErrorId}
        role="alert"
        aria-live="polite"
        className="min-h-[1.25rem] text-sm text-red-600 dark:text-red-400"
      >
        {formError}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center justify-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-50 dark:text-slate-900 dark:hover:bg-slate-200"
        >
          {submitLabel}
        </button>
        {extraActions}
      </div>
    </form>
  );
}

export default PostForm;

/**
 * Tri-state radio group for the per-post SSG override, plus an inline
 * "Currently: …" status line summarising the effective rendering mode.
 *
 * The status line only renders for posts being edited (i.e. when
 * `updatedAt` is supplied), since for a brand-new post the relevant
 * clock starts ticking after the first save.
 */
function SsgChoiceFieldset({
  fieldsetId,
  ssgChoice,
  onChange,
  currentStatus,
  updatedAt,
}: {
  fieldsetId: string;
  ssgChoice: SsgChoice;
  onChange: (next: SsgChoice) => void;
  currentStatus: PostStatus;
  updatedAt: string | undefined;
}): JSX.Element {
  // Compute the effective "Currently: …" label from the live form
  // values combined with the post's `updatedAt`.  We use the form's
  // current `ssgChoice` (mapped back to `ssgEnabled`) so the label
  // updates as the user toggles the radio — i.e. it's a preview of
  // what the rule will say after saving (modulo `updatedAt` getting
  // bumped to "now" on save).
  const previewSsgEnabled: boolean | null =
    ssgChoice === 'force-ssg'
      ? true
      : ssgChoice === 'force-dynamic'
        ? false
        : null;

  const statusLine = updatedAt
    ? buildSsgStatusLine({
        status: currentStatus,
        updatedAt,
        ssgEnabled: previewSsgEnabled,
      })
    : 'New post — the 24-hour SSG clock starts ticking once the post is published.';

  return (
    <fieldset
      aria-labelledby={`${fieldsetId}-legend`}
      className="flex flex-col gap-3 rounded-md border border-slate-200 px-4 py-3 dark:border-slate-700"
    >
      <legend
        id={`${fieldsetId}-legend`}
        className="px-1 text-sm font-medium text-slate-700 dark:text-slate-200"
      >
        Static rendering
      </legend>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Published posts auto-promote to static HTML {SSG_AGE_THRESHOLD_HOURS}{' '}
        hours after their last edit. Override below if you want to opt a
        specific post in or out of that rule.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-x-6">
        <SsgChoiceRadio
          name={`${fieldsetId}-choice`}
          value="auto"
          checked={ssgChoice === 'auto'}
          onChange={onChange}
          label="Auto"
          hint={`24-hour rule`}
        />
        <SsgChoiceRadio
          name={`${fieldsetId}-choice`}
          value="force-ssg"
          checked={ssgChoice === 'force-ssg'}
          onChange={onChange}
          label="Force SSG"
          hint="always static"
        />
        <SsgChoiceRadio
          name={`${fieldsetId}-choice`}
          value="force-dynamic"
          checked={ssgChoice === 'force-dynamic'}
          onChange={onChange}
          label="Force dynamic"
          hint="never static"
        />
      </div>
      <p className="text-xs text-slate-600 dark:text-slate-400">
        <span className="font-medium">Currently:</span> {statusLine}
      </p>
    </fieldset>
  );
}

function SsgChoiceRadio({
  name,
  value,
  checked,
  onChange,
  label,
  hint,
}: {
  name: string;
  value: SsgChoice;
  checked: boolean;
  onChange: (next: SsgChoice) => void;
  label: string;
  hint: string;
}): JSX.Element {
  return (
    <label className="inline-flex items-start gap-2 text-sm">
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={() => onChange(value)}
        className="mt-1"
      />
      <span>
        <span className="font-medium">{label}</span>{' '}
        <span className="text-slate-500 dark:text-slate-400">· {hint}</span>
      </span>
    </label>
  );
}

const MS_PER_HOUR = 60 * 60 * 1000;

function buildSsgStatusLine(post: {
  status: PostStatus;
  updatedAt: string;
  ssgEnabled: boolean | null;
}): string {
  const status = describeSsgStatus(post);
  switch (status) {
    case 'not-published':
      return 'not visible — post is not published';
    case 'forced-ssg':
      return 'static HTML (forced on)';
    case 'forced-dynamic':
      return 'client-rendered (forced off)';
    case 'auto-ssg':
      return 'static HTML (auto-promoted past the 24-hour threshold)';
    case 'auto-dynamic': {
      const updatedAtMs = Date.parse(post.updatedAt);
      if (!Number.isFinite(updatedAtMs)) {
        return 'client-rendered until promoted to static HTML';
      }
      const ageHours = (Date.now() - updatedAtMs) / MS_PER_HOUR;
      const remaining = Math.max(0, SSG_AGE_THRESHOLD_HOURS - ageHours);
      const rounded = remaining >= 1 ? Math.ceil(remaining) : 1;
      const unit = rounded === 1 ? 'hour' : 'hours';
      return `client-rendered — promotes to static HTML in ~${rounded} ${unit}`;
    }
  }
}
