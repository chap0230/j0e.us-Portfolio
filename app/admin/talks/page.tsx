'use client';

import { useEffect, useState, type FormEvent } from 'react';

import { ConfirmDialog } from '../../../components/admin/confirm-dialog';
import {
  TALK_CSAT_MAX,
  TALK_CSAT_MIN,
  TALK_DESCRIPTION_MAX,
  TALK_SESSION_ID_MAX,
  TALK_SESSION_TYPE_MAX,
  TALK_YEAR_MAX,
  TALK_YEAR_MIN,
  TITLE_MAX,
  validateBoundedString,
  validateOptionalCsat,
  validateOptionalHttpsUrl,
  validateRequiredString,
  validateTalkYear,
} from '../../../components/admin/validators';
import { apiClient, ApiError } from '../../../src/lib/api-client';
import type { Talk } from '../../../src/types/index';

/**
 * Admin Talks page — list, create, edit, and delete Talk entries.
 *
 * Requirements covered:
 * - 10.1, 10.4 separate management interface for Talks with the documented
 *   field set (event name, session title, year, description, optional
 *   recording URL, optional session page URL).
 * - 10.7 deletes are gated by {@link ConfirmDialog} so destructive actions
 *   require explicit confirmation.
 * - 10.8 surfaces server delete errors and leaves the entry visible.
 * - 6.9 rejects empty event name, session title, or year with a field-level
 *   error, and rejects year values outside 2000–2099.
 */

interface TalkFormState {
  eventName: string;
  sessionTitle: string;
  year: string;
  description: string;
  recordingUrl: string;
  sessionPageUrl: string;
  sessionId: string;
  sessionType: string;
  contentCsat: string;
  speakerCsat: string;
}

interface TalkFieldErrors {
  eventName?: string;
  sessionTitle?: string;
  year?: string;
  description?: string;
  recordingUrl?: string;
  sessionPageUrl?: string;
  sessionId?: string;
  sessionType?: string;
  contentCsat?: string;
  speakerCsat?: string;
}

const EMPTY_FORM: TalkFormState = {
  eventName: '',
  sessionTitle: '',
  year: '',
  description: '',
  recordingUrl: '',
  sessionPageUrl: '',
  sessionId: '',
  sessionType: '',
  contentCsat: '',
  speakerCsat: '',
};

const inputClass =
  'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50';

const labelClass =
  'mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200';

const errorTextClass = 'mt-1 text-xs text-red-600 dark:text-red-400';

export default function AdminTalksPage(): JSX.Element {
  const [talks, setTalks] = useState<Talk[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<TalkFormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<TalkFieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Talk | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function loadTalks(): Promise<void> {
    setListError(null);
    try {
      const list = await apiClient.getTalks();
      setTalks(list);
    } catch (err) {
      setTalks([]);
      setListError(
        err instanceof ApiError
          ? err.message
          : 'Unable to load talks right now.',
      );
    }
  }

  useEffect(() => {
    void loadTalks();
  }, []);

  function resetForm(): void {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setSubmitError(null);
  }

  function startEdit(talk: Talk): void {
    setEditingId(talk.id);
    setForm({
      eventName: talk.eventName,
      sessionTitle: talk.sessionTitle,
      year: String(talk.year),
      description: talk.description ?? '',
      recordingUrl: talk.recordingUrl ?? '',
      sessionPageUrl: talk.sessionPageUrl ?? '',
      sessionId: talk.sessionId ?? '',
      sessionType: talk.sessionType ?? '',
      contentCsat: talk.contentCsat != null ? String(talk.contentCsat) : '',
      speakerCsat: talk.speakerCsat != null ? String(talk.speakerCsat) : '',
    });
    setFieldErrors({});
    setSubmitError(null);
  }

  function validate(state: TalkFormState): TalkFieldErrors {
    const errors: TalkFieldErrors = {};
    const eventErr = validateRequiredString(
      state.eventName,
      'Event name',
      TITLE_MAX,
    );
    if (eventErr) errors.eventName = eventErr;
    const sessionErr = validateRequiredString(
      state.sessionTitle,
      'Session title',
      TITLE_MAX,
    );
    if (sessionErr) errors.sessionTitle = sessionErr;
    const yearErr = validateTalkYear(state.year);
    if (yearErr) errors.year = yearErr;
    // Description is optional now — empty passes; only enforce the max.
    const descErr = validateBoundedString(
      state.description,
      'Description',
      TALK_DESCRIPTION_MAX,
    );
    if (descErr) errors.description = descErr;
    const recErr = validateOptionalHttpsUrl(
      state.recordingUrl,
      'Recording URL',
    );
    if (recErr) errors.recordingUrl = recErr;
    const pageErr = validateOptionalHttpsUrl(
      state.sessionPageUrl,
      'Session page URL',
    );
    if (pageErr) errors.sessionPageUrl = pageErr;
    const sessionIdErr = validateBoundedString(
      state.sessionId,
      'Session ID',
      TALK_SESSION_ID_MAX,
    );
    if (sessionIdErr) errors.sessionId = sessionIdErr;
    const sessionTypeErr = validateBoundedString(
      state.sessionType,
      'Session type',
      TALK_SESSION_TYPE_MAX,
    );
    if (sessionTypeErr) errors.sessionType = sessionTypeErr;
    const contentCsatErr = validateOptionalCsat(
      state.contentCsat,
      'Content CSAT',
    );
    if (contentCsatErr) errors.contentCsat = contentCsatErr;
    const speakerCsatErr = validateOptionalCsat(
      state.speakerCsat,
      'Speaker CSAT',
    );
    if (speakerCsatErr) errors.speakerCsat = speakerCsatErr;
    return errors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting) return;

    const errors = validate(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const yearNumber = Number(form.year);
    const trimmedOrNull = (v: string): string | null =>
      v.trim().length > 0 ? v.trim() : null;
    const csatOrNull = (v: string): number | null =>
      v.trim().length > 0 ? Number(v.trim()) : null;

    const recordingUrl = trimmedOrNull(form.recordingUrl);
    const sessionPageUrl = trimmedOrNull(form.sessionPageUrl);
    const description = trimmedOrNull(form.description);
    const sessionId = trimmedOrNull(form.sessionId);
    const sessionType = trimmedOrNull(form.sessionType);
    const contentCsat = csatOrNull(form.contentCsat);
    const speakerCsat = csatOrNull(form.speakerCsat);

    setSubmitting(true);
    setSubmitError(null);
    try {
      if (editingId) {
        await apiClient.updateTalk(editingId, {
          eventName: form.eventName,
          sessionTitle: form.sessionTitle,
          year: yearNumber,
          description,
          recordingUrl,
          sessionPageUrl,
          sessionId,
          sessionType,
          contentCsat,
          speakerCsat,
        });
      } else {
        await apiClient.createTalk({
          eventName: form.eventName,
          sessionTitle: form.sessionTitle,
          year: yearNumber,
          description,
          recordingUrl,
          sessionPageUrl,
          sessionId,
          sessionType,
          contentCsat,
          speakerCsat,
        });
      }
      await loadTalks();
      resetForm();
    } catch (err) {
      setSubmitError(
        err instanceof ApiError
          ? err.message
          : 'Unable to save talk. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete(): Promise<void> {
    if (!deleteTarget) return;
    setDeleteError(null);
    try {
      await apiClient.deleteTalk(deleteTarget.id);
      if (editingId === deleteTarget.id) resetForm();
      setDeleteTarget(null);
      await loadTalks();
    } catch (err) {
      // Per Requirement 10.8: surface the error and leave the entry visible.
      setDeleteError(
        err instanceof ApiError
          ? err.message
          : 'Unable to delete talk. Please try again.',
      );
    }
  }

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
          Talks
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Manage public speaking entries.
        </p>
      </header>

      <section
        aria-labelledby="talks-list-heading"
        className="mb-8 rounded-md border border-slate-200 dark:border-slate-800"
      >
        <h2
          id="talks-list-heading"
          className="border-b border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 dark:border-slate-800 dark:text-slate-200"
        >
          Existing talks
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

        {talks === null ? (
          <p className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
            Loading…
          </p>
        ) : talks.length === 0 ? (
          <p className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
            No talks yet. Create your first one below.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {talks.map((talk) => (
              <li
                key={talk.id}
                className="flex items-start justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-50">
                    {talk.sessionTitle}
                  </p>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    {talk.eventName} · {talk.year}
                    {talk.sessionId ? ` · ${talk.sessionId}` : ''}
                    {talk.sessionType ? ` · ${talk.sessionType}` : ''}
                  </p>
                  {talk.contentCsat != null || talk.speakerCsat != null ? (
                    <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                      {talk.contentCsat != null
                        ? `Content ${talk.contentCsat.toFixed(2)}`
                        : 'Content —'}{' '}
                      ·{' '}
                      {talk.speakerCsat != null
                        ? `Speaker ${talk.speakerCsat.toFixed(2)}`
                        : 'Speaker —'}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={() => startEdit(talk)}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError(null);
                      setDeleteTarget(talk);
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
        aria-labelledby="talks-form-heading"
        className="rounded-md border border-slate-200 p-4 dark:border-slate-800"
      >
        <h2
          id="talks-form-heading"
          className="mb-4 text-sm font-semibold text-slate-700 dark:text-slate-200"
        >
          {editingId ? 'Edit talk' : 'Create talk'}
        </h2>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <div>
            <label htmlFor="talk-event" className={labelClass}>
              Event name
            </label>
            <input
              id="talk-event"
              type="text"
              value={form.eventName}
              onChange={(e) => setForm({ ...form, eventName: e.target.value })}
              maxLength={TITLE_MAX}
              required
              className={inputClass}
              aria-invalid={fieldErrors.eventName ? true : undefined}
              aria-describedby={
                fieldErrors.eventName ? 'talk-event-error' : undefined
              }
            />
            {fieldErrors.eventName ? (
              <p id="talk-event-error" className={errorTextClass}>
                {fieldErrors.eventName}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="talk-session" className={labelClass}>
              Session title
            </label>
            <input
              id="talk-session"
              type="text"
              value={form.sessionTitle}
              onChange={(e) =>
                setForm({ ...form, sessionTitle: e.target.value })
              }
              maxLength={TITLE_MAX}
              required
              className={inputClass}
              aria-invalid={fieldErrors.sessionTitle ? true : undefined}
              aria-describedby={
                fieldErrors.sessionTitle ? 'talk-session-error' : undefined
              }
            />
            {fieldErrors.sessionTitle ? (
              <p id="talk-session-error" className={errorTextClass}>
                {fieldErrors.sessionTitle}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="talk-year" className={labelClass}>
              Year
            </label>
            <input
              id="talk-year"
              type="number"
              inputMode="numeric"
              min={TALK_YEAR_MIN}
              max={TALK_YEAR_MAX}
              step={1}
              value={form.year}
              onChange={(e) => setForm({ ...form, year: e.target.value })}
              required
              className={inputClass}
              aria-invalid={fieldErrors.year ? true : undefined}
              aria-describedby={
                fieldErrors.year ? 'talk-year-error' : undefined
              }
            />
            {fieldErrors.year ? (
              <p id="talk-year-error" className={errorTextClass}>
                {fieldErrors.year}
              </p>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="talk-session-id" className={labelClass}>
                Session ID (optional)
              </label>
              <input
                id="talk-session-id"
                type="text"
                value={form.sessionId}
                onChange={(e) =>
                  setForm({ ...form, sessionId: e.target.value })
                }
                maxLength={TALK_SESSION_ID_MAX}
                placeholder="ARC304"
                className={inputClass}
                aria-invalid={fieldErrors.sessionId ? true : undefined}
                aria-describedby={
                  fieldErrors.sessionId ? 'talk-session-id-error' : undefined
                }
              />
              {fieldErrors.sessionId ? (
                <p id="talk-session-id-error" className={errorTextClass}>
                  {fieldErrors.sessionId}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="talk-session-type" className={labelClass}>
                Session type (optional)
              </label>
              <input
                id="talk-session-type"
                type="text"
                value={form.sessionType}
                onChange={(e) =>
                  setForm({ ...form, sessionType: e.target.value })
                }
                maxLength={TALK_SESSION_TYPE_MAX}
                placeholder="Breakout / Chalk Talk / Workshop / Builders"
                list="talk-session-type-options"
                className={inputClass}
                aria-invalid={fieldErrors.sessionType ? true : undefined}
                aria-describedby={
                  fieldErrors.sessionType
                    ? 'talk-session-type-error'
                    : undefined
                }
              />
              <datalist id="talk-session-type-options">
                <option value="Breakout" />
                <option value="Chalk Talk" />
                <option value="Workshop" />
                <option value="Builders" />
                <option value="Webcast" />
                <option value="Webinar" />
                <option value="Keynote" />
                <option value="AWS On Air Live" />
              </datalist>
              {fieldErrors.sessionType ? (
                <p id="talk-session-type-error" className={errorTextClass}>
                  {fieldErrors.sessionType}
                </p>
              ) : null}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="talk-content-csat" className={labelClass}>
                Content CSAT (optional)
              </label>
              <input
                id="talk-content-csat"
                type="number"
                inputMode="decimal"
                min={TALK_CSAT_MIN}
                max={TALK_CSAT_MAX}
                step="0.01"
                value={form.contentCsat}
                onChange={(e) =>
                  setForm({ ...form, contentCsat: e.target.value })
                }
                placeholder="4.55"
                className={inputClass}
                aria-invalid={fieldErrors.contentCsat ? true : undefined}
                aria-describedby={
                  fieldErrors.contentCsat
                    ? 'talk-content-csat-error'
                    : undefined
                }
              />
              {fieldErrors.contentCsat ? (
                <p id="talk-content-csat-error" className={errorTextClass}>
                  {fieldErrors.contentCsat}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="talk-speaker-csat" className={labelClass}>
                Speaker CSAT (optional)
              </label>
              <input
                id="talk-speaker-csat"
                type="number"
                inputMode="decimal"
                min={TALK_CSAT_MIN}
                max={TALK_CSAT_MAX}
                step="0.01"
                value={form.speakerCsat}
                onChange={(e) =>
                  setForm({ ...form, speakerCsat: e.target.value })
                }
                placeholder="4.74"
                className={inputClass}
                aria-invalid={fieldErrors.speakerCsat ? true : undefined}
                aria-describedby={
                  fieldErrors.speakerCsat
                    ? 'talk-speaker-csat-error'
                    : undefined
                }
              />
              {fieldErrors.speakerCsat ? (
                <p id="talk-speaker-csat-error" className={errorTextClass}>
                  {fieldErrors.speakerCsat}
                </p>
              ) : null}
            </div>
          </div>

          <div>
            <label htmlFor="talk-description" className={labelClass}>
              Description (optional)
            </label>
            <textarea
              id="talk-description"
              rows={3}
              value={form.description}
              onChange={(e) =>
                setForm({ ...form, description: e.target.value })
              }
              maxLength={TALK_DESCRIPTION_MAX}
              className={inputClass}
              aria-invalid={fieldErrors.description ? true : undefined}
              aria-describedby={
                fieldErrors.description ? 'talk-description-error' : undefined
              }
            />
            {fieldErrors.description ? (
              <p id="talk-description-error" className={errorTextClass}>
                {fieldErrors.description}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="talk-recording" className={labelClass}>
              Recording URL (optional)
            </label>
            <input
              id="talk-recording"
              type="url"
              value={form.recordingUrl}
              onChange={(e) =>
                setForm({ ...form, recordingUrl: e.target.value })
              }
              placeholder="https://example.com/video"
              className={inputClass}
              aria-invalid={fieldErrors.recordingUrl ? true : undefined}
              aria-describedby={
                fieldErrors.recordingUrl ? 'talk-recording-error' : undefined
              }
            />
            {fieldErrors.recordingUrl ? (
              <p id="talk-recording-error" className={errorTextClass}>
                {fieldErrors.recordingUrl}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="talk-page" className={labelClass}>
              Session page URL (optional)
            </label>
            <input
              id="talk-page"
              type="url"
              value={form.sessionPageUrl}
              onChange={(e) =>
                setForm({ ...form, sessionPageUrl: e.target.value })
              }
              placeholder="https://example.com/sessions/abc123"
              className={inputClass}
              aria-invalid={fieldErrors.sessionPageUrl ? true : undefined}
              aria-describedby={
                fieldErrors.sessionPageUrl ? 'talk-page-error' : undefined
              }
            />
            {fieldErrors.sessionPageUrl ? (
              <p id="talk-page-error" className={errorTextClass}>
                {fieldErrors.sessionPageUrl}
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
              {submitting ? 'Saving…' : editingId ? 'Save changes' : 'Create talk'}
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
        title="Delete talk?"
        description={
          deleteTarget
            ? `"${deleteTarget.sessionTitle}" will be permanently removed. This action cannot be undone.`
            : undefined
        }
        confirmLabel="Delete"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
