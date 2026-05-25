'use client';

import { useEffect, useState, type FormEvent } from 'react';

import { ConfirmDialog } from '../../../components/admin/confirm-dialog';
import {
  PUBLICATION_DESCRIPTION_MAX,
  PUBLICATION_VENUE_MAX,
  TITLE_MAX,
  validateBoundedString,
  validateHttpsUrl,
  validateIsoDate,
  validateRequiredString,
} from '../../../components/admin/validators';
import { apiClient, ApiError } from '../../../src/lib/api-client';
import type { Publication } from '../../../src/types/index';

/**
 * Admin Publications page — list, create, edit, and delete Publication
 * entries.
 *
 * The pattern mirrors the Projects page: a list of existing publications on
 * top, an inline form below that doubles as create / edit, and delete
 * actions gated by {@link ConfirmDialog} for the explicit-confirmation
 * requirement.
 *
 * Field-level validation runs on submit and renders error text inline below
 * the offending input. The server re-validates every payload, so this layer
 * exists purely as a fast-feedback UX.
 *
 * Requirements: 10.1, 10.3, 10.6, 10.8
 */

interface PublicationFormState {
  title: string;
  venue: string;
  publishedDate: string;
  externalUrl: string;
  description: string;
}

interface PublicationFieldErrors {
  title?: string;
  venue?: string;
  publishedDate?: string;
  externalUrl?: string;
  description?: string;
}

const EMPTY_FORM: PublicationFormState = {
  title: '',
  venue: '',
  publishedDate: '',
  externalUrl: '',
  description: '',
};

const inputClass =
  'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50';

const labelClass =
  'mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200';

const errorTextClass = 'mt-1 text-xs text-red-600 dark:text-red-400';

export default function AdminPublicationsPage(): JSX.Element {
  const [publications, setPublications] = useState<Publication[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<PublicationFormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<PublicationFieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Publication | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function loadPublications(): Promise<void> {
    setListError(null);
    try {
      const list = await apiClient.getPublications();
      setPublications(list);
    } catch (err) {
      setPublications([]);
      setListError(
        err instanceof ApiError
          ? err.message
          : 'Unable to load publications right now.',
      );
    }
  }

  useEffect(() => {
    void loadPublications();
  }, []);

  function resetForm(): void {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setSubmitError(null);
  }

  function startEdit(publication: Publication): void {
    setEditingId(publication.id);
    setForm({
      title: publication.title,
      venue: publication.venue,
      publishedDate: publication.publishedDate,
      externalUrl: publication.externalUrl,
      description: publication.description ?? '',
    });
    setFieldErrors({});
    setSubmitError(null);
  }

  function validate(state: PublicationFormState): PublicationFieldErrors {
    const errors: PublicationFieldErrors = {};
    const titleErr = validateRequiredString(state.title, 'Title', TITLE_MAX);
    if (titleErr) errors.title = titleErr;
    const venueErr = validateRequiredString(
      state.venue,
      'Venue',
      PUBLICATION_VENUE_MAX,
    );
    if (venueErr) errors.venue = venueErr;
    const dateErr = validateIsoDate(state.publishedDate, 'Published date');
    if (dateErr) errors.publishedDate = dateErr;
    const urlErr = validateHttpsUrl(state.externalUrl, 'External URL');
    if (urlErr) errors.externalUrl = urlErr;
    const descErr = validateBoundedString(
      state.description,
      'Description',
      PUBLICATION_DESCRIPTION_MAX,
    );
    if (descErr) errors.description = descErr;
    return errors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting) return;

    const errors = validate(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    setSubmitError(null);
    try {
      const description = form.description.trim().length > 0 ? form.description : null;
      if (editingId) {
        await apiClient.updatePublication(editingId, {
          title: form.title,
          venue: form.venue,
          publishedDate: form.publishedDate,
          externalUrl: form.externalUrl,
          description,
        });
      } else {
        await apiClient.createPublication({
          title: form.title,
          venue: form.venue,
          publishedDate: form.publishedDate,
          externalUrl: form.externalUrl,
          description,
        });
      }
      await loadPublications();
      resetForm();
    } catch (err) {
      setSubmitError(
        err instanceof ApiError
          ? err.message
          : 'Unable to save publication. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete(): Promise<void> {
    if (!deleteTarget) return;
    setDeleteError(null);
    try {
      await apiClient.deletePublication(deleteTarget.id);
      if (editingId === deleteTarget.id) resetForm();
      setDeleteTarget(null);
      await loadPublications();
    } catch (err) {
      // Per Requirement 10.8: surface the error and leave the entry visible.
      setDeleteError(
        err instanceof ApiError
          ? err.message
          : 'Unable to delete publication. Please try again.',
      );
    }
  }

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
          Publications
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Manage external writing entries.
        </p>
      </header>

      <section
        aria-labelledby="publications-list-heading"
        className="mb-8 rounded-md border border-slate-200 dark:border-slate-800"
      >
        <h2
          id="publications-list-heading"
          className="border-b border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 dark:border-slate-800 dark:text-slate-200"
        >
          Existing publications
        </h2>

        {listError ? (
          <p
            role="alert"
            className="px-4 py-3 text-sm text-red-600 dark:text-red-400"
          >
            {listError}
          </p>
        ) : null}

        {deleteError ? (
          <p
            role="alert"
            className="px-4 py-3 text-sm text-red-600 dark:text-red-400"
          >
            {deleteError}
          </p>
        ) : null}

        {publications === null ? (
          <p className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
            Loading…
          </p>
        ) : publications.length === 0 ? (
          <p className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
            No publications yet. Create your first one below.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {publications.map((publication) => (
              <li
                key={publication.id}
                className="flex items-start justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-50">
                    {publication.title}
                  </p>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    {publication.venue} · {publication.publishedDate}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={() => startEdit(publication)}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError(null);
                      setDeleteTarget(publication);
                    }}
                    className="rounded-md border border-transparent bg-red-600 px-3 py-1 text-xs font-medium text-white hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        aria-labelledby="publications-form-heading"
        className="rounded-md border border-slate-200 p-4 dark:border-slate-800"
      >
        <h2
          id="publications-form-heading"
          className="mb-4 text-sm font-semibold text-slate-700 dark:text-slate-200"
        >
          {editingId ? 'Edit publication' : 'Create publication'}
        </h2>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <div>
            <label htmlFor="publication-title" className={labelClass}>
              Title
            </label>
            <input
              id="publication-title"
              type="text"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              maxLength={TITLE_MAX}
              required
              className={inputClass}
              aria-invalid={fieldErrors.title ? true : undefined}
              aria-describedby={
                fieldErrors.title ? 'publication-title-error' : undefined
              }
            />
            {fieldErrors.title ? (
              <p id="publication-title-error" className={errorTextClass}>
                {fieldErrors.title}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="publication-venue" className={labelClass}>
              Venue
            </label>
            <input
              id="publication-venue"
              type="text"
              value={form.venue}
              onChange={(e) => setForm({ ...form, venue: e.target.value })}
              maxLength={PUBLICATION_VENUE_MAX}
              placeholder="AWS Documentation"
              required
              className={inputClass}
              aria-invalid={fieldErrors.venue ? true : undefined}
              aria-describedby={
                fieldErrors.venue ? 'publication-venue-error' : undefined
              }
            />
            {fieldErrors.venue ? (
              <p id="publication-venue-error" className={errorTextClass}>
                {fieldErrors.venue}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="publication-date" className={labelClass}>
              Published date
            </label>
            <input
              id="publication-date"
              type="date"
              value={form.publishedDate}
              onChange={(e) =>
                setForm({ ...form, publishedDate: e.target.value })
              }
              required
              className={inputClass}
              aria-invalid={fieldErrors.publishedDate ? true : undefined}
              aria-describedby={
                fieldErrors.publishedDate ? 'publication-date-error' : undefined
              }
            />
            {fieldErrors.publishedDate ? (
              <p id="publication-date-error" className={errorTextClass}>
                {fieldErrors.publishedDate}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="publication-url" className={labelClass}>
              External URL
            </label>
            <input
              id="publication-url"
              type="url"
              value={form.externalUrl}
              onChange={(e) =>
                setForm({ ...form, externalUrl: e.target.value })
              }
              placeholder="https://example.com/post"
              required
              className={inputClass}
              aria-invalid={fieldErrors.externalUrl ? true : undefined}
              aria-describedby={
                fieldErrors.externalUrl ? 'publication-url-error' : undefined
              }
            />
            {fieldErrors.externalUrl ? (
              <p id="publication-url-error" className={errorTextClass}>
                {fieldErrors.externalUrl}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="publication-description" className={labelClass}>
              Description (optional)
            </label>
            <textarea
              id="publication-description"
              rows={4}
              value={form.description}
              onChange={(e) =>
                setForm({ ...form, description: e.target.value })
              }
              maxLength={PUBLICATION_DESCRIPTION_MAX}
              placeholder="Abstract or summary"
              className={inputClass}
              aria-invalid={fieldErrors.description ? true : undefined}
              aria-describedby={
                fieldErrors.description ? 'publication-description-error' : undefined
              }
            />
            {fieldErrors.description ? (
              <p id="publication-description-error" className={errorTextClass}>
                {fieldErrors.description}
              </p>
            ) : null}
          </div>

          {submitError ? (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {submitError}
            </p>
          ) : null}

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-50 dark:text-slate-900 dark:hover:bg-slate-200"
            >
              {submitting ? 'Saving…' : editingId ? 'Save changes' : 'Create publication'}
            </button>
            {editingId ? (
              <button
                type="button"
                onClick={resetForm}
                disabled={submitting}
                className="inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
            ) : null}
          </div>
        </form>
      </section>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete publication?"
        description={
          deleteTarget
            ? `"${deleteTarget.title}" will be permanently removed. This action cannot be undone.`
            : undefined
        }
        confirmLabel="Delete"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
