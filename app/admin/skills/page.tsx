'use client';

import { useEffect, useState, type FormEvent } from 'react';

import { ConfirmDialog } from '../../../components/admin/confirm-dialog';
import {
  SKILL_GROUP_NAME_MAX,
  splitCommaList,
  validateRequiredString,
  validateSkillList,
  validateSortOrder,
} from '../../../components/admin/validators';
import { apiClient, ApiError } from '../../../src/lib/api-client';
import type { SkillGroup } from '../../../src/types/index';

/**
 * Admin Skills page — list, create, edit (upsert), and delete SkillGroup
 * entries.
 *
 * The Content API exposes a single upsert route for skill groups
 * (`POST /skills` for create, `PUT /skills/{id}` for update). Both paths
 * are routed through {@link apiClient.upsertSkillGroup}; the form simply
 * carries the `id` when editing an existing group.
 *
 * Skills inside a group are entered as a comma-separated list and split on
 * `,` for storage. The display order of groups is governed by `sortOrder`,
 * which the user enters as a plain integer.
 *
 * Requirements: 7.4, 10.1, 10.4 (skills field set), 10.8 (delete error
 * surfacing). Delete uses {@link ConfirmDialog} for explicit confirmation
 * (parity with the other admin CRUD pages).
 */

interface SkillFormState {
  groupName: string;
  skillsRaw: string;
  sortOrder: string;
}

interface SkillFieldErrors {
  groupName?: string;
  skills?: string;
  sortOrder?: string;
}

const EMPTY_FORM: SkillFormState = {
  groupName: '',
  skillsRaw: '',
  sortOrder: '0',
};

const inputClass =
  'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50';

const labelClass =
  'mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200';

const errorTextClass = 'mt-1 text-xs text-red-600 dark:text-red-400';

export default function AdminSkillsPage(): JSX.Element {
  const [groups, setGroups] = useState<SkillGroup[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SkillFormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<SkillFieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<SkillGroup | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function loadGroups(): Promise<void> {
    setListError(null);
    try {
      const list = await apiClient.getSkills();
      setGroups(list);
    } catch (err) {
      setGroups([]);
      setListError(
        err instanceof ApiError
          ? err.message
          : 'Unable to load skill groups right now.',
      );
    }
  }

  useEffect(() => {
    void loadGroups();
  }, []);

  function resetForm(): void {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setSubmitError(null);
  }

  function startEdit(group: SkillGroup): void {
    setEditingId(group.id);
    setForm({
      groupName: group.groupName,
      skillsRaw: group.skills.join(', '),
      sortOrder: String(group.sortOrder),
    });
    setFieldErrors({});
    setSubmitError(null);
  }

  function validate(state: SkillFormState): SkillFieldErrors {
    const errors: SkillFieldErrors = {};
    const nameErr = validateRequiredString(
      state.groupName,
      'Group name',
      SKILL_GROUP_NAME_MAX,
    );
    if (nameErr) errors.groupName = nameErr;
    const skills = splitCommaList(state.skillsRaw);
    const skillsErr = validateSkillList(skills);
    if (skillsErr) errors.skills = skillsErr;
    const sortErr = validateSortOrder(state.sortOrder);
    if (sortErr) errors.sortOrder = sortErr;
    return errors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting) return;

    const errors = validate(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const skills = splitCommaList(form.skillsRaw);
    const sortOrder = Number(form.sortOrder);

    setSubmitting(true);
    setSubmitError(null);
    try {
      await apiClient.upsertSkillGroup({
        ...(editingId ? { id: editingId } : {}),
        groupName: form.groupName,
        skills,
        sortOrder,
      });
      await loadGroups();
      resetForm();
    } catch (err) {
      setSubmitError(
        err instanceof ApiError
          ? err.message
          : 'Unable to save skill group. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete(): Promise<void> {
    if (!deleteTarget) return;
    setDeleteError(null);
    try {
      await apiClient.deleteSkillGroup(deleteTarget.id);
      if (editingId === deleteTarget.id) resetForm();
      setDeleteTarget(null);
      await loadGroups();
    } catch (err) {
      // Per Requirement 10.8: surface the error and leave the entry visible.
      setDeleteError(
        err instanceof ApiError
          ? err.message
          : 'Unable to delete skill group. Please try again.',
      );
    }
  }

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
          Skills
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Manage skill groups and their member skills.
        </p>
      </header>

      <section
        aria-labelledby="skills-list-heading"
        className="mb-8 rounded-md border border-slate-200 dark:border-slate-800"
      >
        <h2
          id="skills-list-heading"
          className="border-b border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 dark:border-slate-800 dark:text-slate-200"
        >
          Existing skill groups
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

        {groups === null ? (
          <p className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
            Loading…
          </p>
        ) : groups.length === 0 ? (
          <p className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
            No skill groups yet. Create your first one below.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {groups.map((group) => (
              <li
                key={group.id}
                className="flex items-start justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-50">
                    {group.groupName}{' '}
                    <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                      (#{group.sortOrder})
                    </span>
                  </p>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    {group.skills.join(', ')}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={() => startEdit(group)}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError(null);
                      setDeleteTarget(group);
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
        aria-labelledby="skills-form-heading"
        className="rounded-md border border-slate-200 p-4 dark:border-slate-800"
      >
        <h2
          id="skills-form-heading"
          className="mb-4 text-sm font-semibold text-slate-700 dark:text-slate-200"
        >
          {editingId ? 'Edit skill group' : 'Create skill group'}
        </h2>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <div>
            <label htmlFor="skill-group" className={labelClass}>
              Group name
            </label>
            <input
              id="skill-group"
              type="text"
              value={form.groupName}
              onChange={(e) => setForm({ ...form, groupName: e.target.value })}
              maxLength={SKILL_GROUP_NAME_MAX}
              required
              className={inputClass}
              aria-invalid={fieldErrors.groupName ? true : undefined}
              aria-describedby={
                fieldErrors.groupName ? 'skill-group-error' : undefined
              }
            />
            {fieldErrors.groupName ? (
              <p id="skill-group-error" className={errorTextClass}>
                {fieldErrors.groupName}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="skill-list" className={labelClass}>
              Skills (comma-separated)
            </label>
            <input
              id="skill-list"
              type="text"
              value={form.skillsRaw}
              onChange={(e) => setForm({ ...form, skillsRaw: e.target.value })}
              placeholder="AWS Lambda, DynamoDB, CloudFront"
              required
              className={inputClass}
              aria-invalid={fieldErrors.skills ? true : undefined}
              aria-describedby={
                fieldErrors.skills ? 'skill-list-error' : undefined
              }
            />
            {fieldErrors.skills ? (
              <p id="skill-list-error" className={errorTextClass}>
                {fieldErrors.skills}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="skill-sort" className={labelClass}>
              Sort order
            </label>
            <input
              id="skill-sort"
              type="number"
              inputMode="numeric"
              step={1}
              value={form.sortOrder}
              onChange={(e) => setForm({ ...form, sortOrder: e.target.value })}
              required
              className={inputClass}
              aria-invalid={fieldErrors.sortOrder ? true : undefined}
              aria-describedby={
                fieldErrors.sortOrder ? 'skill-sort-error' : undefined
              }
            />
            {fieldErrors.sortOrder ? (
              <p id="skill-sort-error" className={errorTextClass}>
                {fieldErrors.sortOrder}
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
              {submitting ? 'Saving…' : editingId ? 'Save changes' : 'Create skill group'}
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
        title="Delete skill group?"
        description={
          deleteTarget
            ? `"${deleteTarget.groupName}" will be permanently removed. This action cannot be undone.`
            : undefined
        }
        confirmLabel="Delete"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
