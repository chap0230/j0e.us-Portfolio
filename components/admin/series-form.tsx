'use client';

import { useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react';

import {
  apiClient,
  ApiError,
  ApiSlugConflictError,
  ApiValidationError,
} from '../../src/lib/api-client';
import type {
  CreateSeriesInput,
  Series,
  SeriesStatus,
  UpdateSeriesInput,
} from '../../src/types/index';

const ALLOWED_PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_PHOTO_BYTES = 2_000_000;

const TITLE_MAX = 200;
const DESCRIPTION_MAX = 1000;

const SERIES_STATUSES: readonly SeriesStatus[] = ['active', 'complete'];

export interface SeriesFormInitialValues {
  title?: string;
  description?: string;
  status?: SeriesStatus;
  coverImageUrl?: string | null;
  slug?: string;
}

export interface SeriesFormProps {
  mode: 'create' | 'edit';
  initialValues?: SeriesFormInitialValues;
  onSubmit:
    | ((data: CreateSeriesInput) => Promise<Series>)
    | ((data: UpdateSeriesInput) => Promise<Series>);
  extraActions?: React.ReactNode;
}

interface FieldErrors {
  title?: string;
  description?: string;
  status?: string;
  coverImageUrl?: string;
  slug?: string;
}

export function SeriesForm({
  mode,
  initialValues,
  onSubmit,
  extraActions,
}: SeriesFormProps): JSX.Element {
  const titleId = useId();
  const descriptionId = useId();
  const statusId = useId();
  const coverImageUrlId = useId();
  const slugId = useId();
  const formErrorId = useId();

  const [title, setTitle] = useState<string>(initialValues?.title ?? '');
  const [description, setDescription] = useState<string>(initialValues?.description ?? '');
  const [status, setStatus] = useState<SeriesStatus>(initialValues?.status ?? 'active');
  const [coverImageUrl, setCoverImageUrl] = useState<string>(initialValues?.coverImageUrl ?? '');
  const [slug, setSlug] = useState<string>(initialValues?.slug ?? '');

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const [uploading, setUploading] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = ''; // re-selecting same file fires onChange again
    if (!file) return;

    setUploadError(null);
    if (!ALLOWED_PHOTO_TYPES.has(file.type)) {
      setUploadError('Cover must be a JPEG, PNG, or WebP image');
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setUploadError(`Cover must be ${MAX_PHOTO_BYTES.toLocaleString()} bytes or smaller`);
      return;
    }

    setUploading(true);
    try {
      const presign = await apiClient.createPresignedUpload({
        kind: 'series-cover',
        contentType: file.type,
        contentLength: file.size,
      });
      const res = await fetch(presign.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!res.ok) {
        throw new Error(`Upload failed: ${res.status} ${res.statusText}`);
      }
      // Cache-buster — each presign yields a unique key so we don't
      // technically need this, but it keeps preview behaviour
      // consistent with the profile-photo flow.
      const bust = Date.now();
      setCoverImageUrl(`${presign.publicUrl}?v=${bust}`);
      if (fieldErrors.coverImageUrl) {
        setFieldErrors((p) => ({ ...p, coverImageUrl: undefined }));
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  function validate(): FieldErrors {
    const errors: FieldErrors = {};

    if (title.trim().length === 0) {
      errors.title = 'Title is required.';
    } else if (title.length > TITLE_MAX) {
      errors.title = `Title must be ${TITLE_MAX} characters or fewer.`;
    }

    if (description.trim().length === 0) {
      errors.description = 'Description is required.';
    } else if (description.length > DESCRIPTION_MAX) {
      errors.description = `Description must be ${DESCRIPTION_MAX.toLocaleString()} characters or fewer.`;
    }

    const trimmedCover = coverImageUrl.trim();
    if (trimmedCover.length > 0 && !trimmedCover.startsWith('/assets/')) {
      // Site-relative `/assets/...` paths come from the upload flow;
      // for anything else require a valid https:// URL.
      try {
        const parsed = new URL(trimmedCover);
        if (parsed.protocol !== 'https:') {
          errors.coverImageUrl = 'Cover image URL must use https://.';
        }
      } catch {
        errors.coverImageUrl = 'Cover image URL must be a valid URL.';
      }
    }

    if (mode === 'create' && slug.trim().length > 0) {
      const trimmedSlug = slug.trim();
      if (!/^[a-z0-9-]+$/.test(trimmedSlug)) {
        errors.slug = 'Slug must contain only lowercase letters, numbers, and hyphens.';
      } else if (trimmedSlug.length > 200) {
        errors.slug = 'Slug must be 200 characters or fewer.';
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
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      if (mode === 'create') {
        const payload: CreateSeriesInput = {
          title,
          description,
          status,
        };
        if (slug.trim().length > 0) payload.slug = slug.trim();
        if (coverImageUrl.trim().length > 0) payload.coverImageUrl = coverImageUrl.trim();
        await (onSubmit as (data: CreateSeriesInput) => Promise<Series>)(payload);
      } else {
        const payload: UpdateSeriesInput = {};
        if (title.trim().length > 0) payload.title = title;
        if (description.trim().length > 0) payload.description = description;
        payload.status = status;
        payload.coverImageUrl = coverImageUrl.trim().length > 0 ? coverImageUrl.trim() : null;
        await (onSubmit as (data: UpdateSeriesInput) => Promise<Series>)(payload);
      }
    } catch (err) {
      handleApiError(err);
    } finally {
      // Always reset — the success path used to leak `submitting=true`
      // so the button stayed stuck on "Saving…" forever after a
      // successful update.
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
      ? submitting ? 'Creating…' : 'Create series'
      : submitting ? 'Saving…' : 'Save changes';

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      aria-describedby={formError ? formErrorId : undefined}
      className="flex flex-col gap-6"
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={titleId} className="text-sm font-medium text-slate-700 dark:text-slate-200">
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
            if (fieldErrors.title) setFieldErrors((p) => ({ ...p, title: undefined }));
          }}
          aria-invalid={fieldErrors.title ? 'true' : undefined}
          required
          className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50"
        />
        {fieldErrors.title ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">{fieldErrors.title}</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={descriptionId} className="text-sm font-medium text-slate-700 dark:text-slate-200">
          Description
        </label>
        <textarea
          id={descriptionId}
          name="description"
          rows={4}
          maxLength={DESCRIPTION_MAX}
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            if (fieldErrors.description) setFieldErrors((p) => ({ ...p, description: undefined }));
          }}
          aria-invalid={fieldErrors.description ? 'true' : undefined}
          className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50"
        />
        {fieldErrors.description ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">{fieldErrors.description}</p>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={statusId} className="text-sm font-medium text-slate-700 dark:text-slate-200">
            Status
          </label>
          <select
            id={statusId}
            name="status"
            value={status}
            onChange={(e) => setStatus(e.target.value as SeriesStatus)}
            className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50"
          >
            {SERIES_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s === 'active' ? 'In progress' : 'Complete'}
              </option>
            ))}
          </select>
        </div>

        {mode === 'create' ? (
          <div className="flex flex-col gap-1">
            <label htmlFor={slugId} className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Slug <span className="font-normal text-slate-500">(optional — auto-generated)</span>
            </label>
            <input
              id={slugId}
              name="slug"
              type="text"
              maxLength={200}
              value={slug}
              onChange={(e) => {
                setSlug(e.target.value);
                if (fieldErrors.slug) setFieldErrors((p) => ({ ...p, slug: undefined }));
              }}
              aria-invalid={fieldErrors.slug ? 'true' : undefined}
              placeholder="my-series-title"
              className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50"
            />
            {fieldErrors.slug ? (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">{fieldErrors.slug}</p>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-200">Slug</span>
            <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
              {initialValues?.slug ?? '—'}
              <span className="ml-2 text-xs text-slate-400 dark:text-slate-500">(immutable)</span>
            </p>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <span id={coverImageUrlId} className="text-sm font-medium text-slate-700 dark:text-slate-200">
          Cover image <span className="font-normal text-slate-500">(optional)</span>
        </span>
        <div className="mt-1 flex items-start gap-4">
          {coverImageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={coverImageUrl}
              alt="Series cover preview"
              width={160}
              height={120}
              className="h-[120px] w-[160px] rounded-md object-cover ring-1 ring-slate-200 dark:ring-slate-800"
            />
          ) : (
            <div
              aria-label="No cover selected"
              className="flex h-[120px] w-[160px] items-center justify-center rounded-md bg-slate-100 text-xs text-slate-500 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700"
            >
              No cover
            </div>
          )}
          <div className="flex flex-col gap-2">
            <input
              ref={fileInputRef}
              id="series-cover-file"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              disabled={uploading || submitting}
              aria-describedby={coverImageUrlId}
              className="block text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-900 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-white hover:file:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60 dark:text-slate-300 dark:file:bg-slate-50 dark:file:text-slate-900 dark:hover:file:bg-slate-200"
            />
            <p className="text-xs text-slate-500 dark:text-slate-400">
              JPEG, PNG, or WebP. Max 2 MB. Replaces the current cover.
            </p>
            {uploading && <p className="text-xs text-slate-600 dark:text-slate-300">Uploading…</p>}
            {uploadError && (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">{uploadError}</p>
            )}
            {coverImageUrl && (
              <button
                type="button"
                onClick={() => {
                  setCoverImageUrl('');
                  if (fieldErrors.coverImageUrl) {
                    setFieldErrors((p) => ({ ...p, coverImageUrl: undefined }));
                  }
                }}
                disabled={submitting || uploading}
                className="self-start text-xs text-red-600 underline hover:no-underline dark:text-red-400"
              >
                Remove cover
              </button>
            )}
          </div>
        </div>
        {fieldErrors.coverImageUrl ? (
          <p role="alert" className="mt-1 text-sm text-red-600 dark:text-red-400">{fieldErrors.coverImageUrl}</p>
        ) : null}
      </div>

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
          disabled={submitting || uploading}
          className="inline-flex items-center justify-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-50 dark:text-slate-900 dark:hover:bg-slate-200"
        >
          {submitLabel}
        </button>
        {extraActions}
      </div>
    </form>
  );
}
