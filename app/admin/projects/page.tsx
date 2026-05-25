'use client';

import { useEffect, useState, type FormEvent } from 'react';

import { ConfirmDialog } from '../../../components/admin/confirm-dialog';
import {
  PROJECT_DESCRIPTION_MAX,
  TITLE_MAX,
  splitCommaList,
  validateBoundedString,
  validateHttpsUrl,
  validateOptionalHttpsUrl,
  validateRequiredString,
  validateTechStack,
} from '../../../components/admin/validators';
import { apiClient, ApiError } from '../../../src/lib/api-client';
import type { Project } from '../../../src/types/index';

/**
 * Admin Projects page — list, create, edit, and delete Project entries.
 *
 * Pattern:
 * - Top: list of existing projects with Edit / Delete buttons.
 * - Bottom: a single inline form that doubles as create-new (default) and
 *   edit-existing (populated when the user clicks Edit).
 * - Delete uses {@link ConfirmDialog} so destructive actions require an
 *   explicit confirmation (per Requirement 10.5 / 4.8).
 *
 * Field-level validation is run on submit and surfaced inline below each
 * input. The server-side validator in `src/lib/validation.ts` re-checks
 * every payload, so this layer exists purely as a fast-feedback UX.
 *
 * Requirements: 10.1, 10.2, 10.5, 10.8
 */

interface ProjectFormState {
  title: string;
  description: string;
  techStackRaw: string;
  githubUrl: string;
  liveDemoUrl: string;
}

interface ProjectFieldErrors {
  title?: string;
  description?: string;
  techStack?: string;
  githubUrl?: string;
  liveDemoUrl?: string;
}

const EMPTY_FORM: ProjectFormState = {
  title: '',
  description: '',
  techStackRaw: '',
  githubUrl: '',
  liveDemoUrl: '',
};

const inputClass =
  'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50';

const labelClass =
  'mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200';

const errorTextClass = 'mt-1 text-xs text-red-600 dark:text-red-400';

export default function AdminProjectsPage(): JSX.Element {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ProjectFormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<ProjectFieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function loadProjects(): Promise<void> {
    setListError(null);
    try {
      const list = await apiClient.getProjects();
      setProjects(list);
    } catch (err) {
      setProjects([]);
      setListError(
        err instanceof ApiError
          ? err.message
          : 'Unable to load projects right now.',
      );
    }
  }

  useEffect(() => {
    void loadProjects();
  }, []);

  function resetForm(): void {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setSubmitError(null);
  }

  function startEdit(project: Project): void {
    setEditingId(project.id);
    setForm({
      title: project.title,
      description: project.description,
      techStackRaw: project.techStack.join(', '),
      githubUrl: project.githubUrl,
      liveDemoUrl: project.liveDemoUrl ?? '',
    });
    setFieldErrors({});
    setSubmitError(null);
  }

  function validate(state: ProjectFormState): ProjectFieldErrors {
    const errors: ProjectFieldErrors = {};
    const titleErr = validateRequiredString(state.title, 'Title', TITLE_MAX);
    if (titleErr) errors.title = titleErr;
    const descErr = validateBoundedString(
      state.description,
      'Description',
      PROJECT_DESCRIPTION_MAX,
    );
    if (descErr) errors.description = descErr;
    const techStack = splitCommaList(state.techStackRaw);
    const techErr = validateTechStack(techStack);
    if (techErr) errors.techStack = techErr;
    const ghErr = validateHttpsUrl(state.githubUrl, 'GitHub URL');
    if (ghErr) errors.githubUrl = ghErr;
    const liveErr = validateOptionalHttpsUrl(
      state.liveDemoUrl,
      'Live demo URL',
    );
    if (liveErr) errors.liveDemoUrl = liveErr;
    return errors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting) return;

    const errors = validate(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const techStack = splitCommaList(form.techStackRaw);
    const liveDemoUrl =
      form.liveDemoUrl.trim().length > 0 ? form.liveDemoUrl.trim() : null;

    setSubmitting(true);
    setSubmitError(null);
    try {
      if (editingId) {
        await apiClient.updateProject(editingId, {
          title: form.title,
          description: form.description,
          techStack,
          githubUrl: form.githubUrl,
          liveDemoUrl,
        });
      } else {
        await apiClient.createProject({
          title: form.title,
          description: form.description,
          techStack,
          githubUrl: form.githubUrl,
          liveDemoUrl,
        });
      }
      await loadProjects();
      resetForm();
    } catch (err) {
      setSubmitError(
        err instanceof ApiError
          ? err.message
          : 'Unable to save project. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete(): Promise<void> {
    if (!deleteTarget) return;
    setDeleteError(null);
    try {
      await apiClient.deleteProject(deleteTarget.id);
      // If the user was editing the entry being deleted, reset the form.
      if (editingId === deleteTarget.id) resetForm();
      setDeleteTarget(null);
      await loadProjects();
    } catch (err) {
      // Per Requirement 10.8: surface the error and leave the entry visible.
      setDeleteError(
        err instanceof ApiError
          ? err.message
          : 'Unable to delete project. Please try again.',
      );
    }
  }

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
          Projects
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Manage featured project entries.
        </p>
      </header>

      <section
        aria-labelledby="projects-list-heading"
        className="mb-8 rounded-md border border-slate-200 dark:border-slate-800"
      >
        <h2
          id="projects-list-heading"
          className="border-b border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 dark:border-slate-800 dark:text-slate-200"
        >
          Existing projects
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

        {projects === null ? (
          <p className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
            Loading…
          </p>
        ) : projects.length === 0 ? (
          <p className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
            No projects yet. Create your first one below.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {projects.map((project) => (
              <li
                key={project.id}
                className="flex items-start justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-50">
                    {project.title}
                  </p>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    {project.techStack.join(', ')}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={() => startEdit(project)}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError(null);
                      setDeleteTarget(project);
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
        aria-labelledby="projects-form-heading"
        className="rounded-md border border-slate-200 p-4 dark:border-slate-800"
      >
        <h2
          id="projects-form-heading"
          className="mb-4 text-sm font-semibold text-slate-700 dark:text-slate-200"
        >
          {editingId ? 'Edit project' : 'Create project'}
        </h2>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <div>
            <label htmlFor="project-title" className={labelClass}>
              Title
            </label>
            <input
              id="project-title"
              type="text"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              maxLength={TITLE_MAX}
              required
              className={inputClass}
              aria-invalid={fieldErrors.title ? true : undefined}
              aria-describedby={
                fieldErrors.title ? 'project-title-error' : undefined
              }
            />
            {fieldErrors.title ? (
              <p id="project-title-error" className={errorTextClass}>
                {fieldErrors.title}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="project-description" className={labelClass}>
              Description
            </label>
            <textarea
              id="project-description"
              rows={3}
              value={form.description}
              onChange={(e) =>
                setForm({ ...form, description: e.target.value })
              }
              maxLength={PROJECT_DESCRIPTION_MAX}
              className={inputClass}
              aria-invalid={fieldErrors.description ? true : undefined}
              aria-describedby={
                fieldErrors.description ? 'project-description-error' : undefined
              }
            />
            {fieldErrors.description ? (
              <p id="project-description-error" className={errorTextClass}>
                {fieldErrors.description}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="project-techstack" className={labelClass}>
              Tech stack (comma-separated, 1–8 tags)
            </label>
            <input
              id="project-techstack"
              type="text"
              value={form.techStackRaw}
              onChange={(e) =>
                setForm({ ...form, techStackRaw: e.target.value })
              }
              placeholder="TypeScript, AWS CDK, DynamoDB"
              className={inputClass}
              aria-invalid={fieldErrors.techStack ? true : undefined}
              aria-describedby={
                fieldErrors.techStack ? 'project-techstack-error' : undefined
              }
            />
            {fieldErrors.techStack ? (
              <p id="project-techstack-error" className={errorTextClass}>
                {fieldErrors.techStack}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="project-github" className={labelClass}>
              GitHub URL
            </label>
            <input
              id="project-github"
              type="url"
              value={form.githubUrl}
              onChange={(e) => setForm({ ...form, githubUrl: e.target.value })}
              placeholder="https://github.com/owner/repo"
              required
              className={inputClass}
              aria-invalid={fieldErrors.githubUrl ? true : undefined}
              aria-describedby={
                fieldErrors.githubUrl ? 'project-github-error' : undefined
              }
            />
            {fieldErrors.githubUrl ? (
              <p id="project-github-error" className={errorTextClass}>
                {fieldErrors.githubUrl}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="project-livedemo" className={labelClass}>
              Live demo URL (optional)
            </label>
            <input
              id="project-livedemo"
              type="url"
              value={form.liveDemoUrl}
              onChange={(e) =>
                setForm({ ...form, liveDemoUrl: e.target.value })
              }
              placeholder="https://example.com"
              className={inputClass}
              aria-invalid={fieldErrors.liveDemoUrl ? true : undefined}
              aria-describedby={
                fieldErrors.liveDemoUrl ? 'project-livedemo-error' : undefined
              }
            />
            {fieldErrors.liveDemoUrl ? (
              <p id="project-livedemo-error" className={errorTextClass}>
                {fieldErrors.liveDemoUrl}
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
              {submitting ? 'Saving…' : editingId ? 'Save changes' : 'Create project'}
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
        title="Delete project?"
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
