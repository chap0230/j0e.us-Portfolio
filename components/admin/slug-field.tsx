'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';

import { generateSlug } from '../../src/lib/slug';

/**
 * Props for {@link SlugField}.
 *
 * The component is "controlled" by the parent: it does not own the persisted
 * slug. Instead it pushes the slug up via {@link onChange} every time it
 * changes — either because the title changed (auto-generation) or because
 * the user typed into the slug input directly (manual override).
 */
export interface SlugFieldProps {
  /** The post title. Used to derive the auto-generated slug. */
  title: string;

  /**
   * The current slug value as known by the parent. May be `undefined` or an
   * empty string for a brand-new post that has never been edited; in that
   * case the field auto-generates the slug from {@link title}.
   */
  value?: string;

  /**
   * Called whenever the slug changes. Fires for both auto-generated updates
   * (driven by title changes) and for direct user input. The parent is the
   * source of truth for the persisted slug and is expected to feed the new
   * value back via {@link value}.
   */
  onChange: (slug: string) => void;

  /**
   * When `true`, the field is rendered read-only with a notice that it is
   * locked. Used after a post has been published, where the slug is
   * permanently part of the post's public URL and must not change.
   * Defaults to `false`.
   */
  locked?: boolean;

  /** The visible label for the input. Defaults to `"Slug"`. */
  label?: string;
}

const LOCKED_NOTE = 'Slug is locked after publish.';

/**
 * `SlugField` — auto-generated slug input for the admin post editor.
 *
 * Behaviour (Requirement 9.12):
 *
 * - When {@link SlugFieldProps.value} is `undefined` or empty, the field
 *   auto-generates the slug from {@link SlugFieldProps.title} via
 *   {@link generateSlug} and pushes the generated slug up to the parent via
 *   {@link SlugFieldProps.onChange} so the parent stays in sync.
 * - As long as the user has not typed into the slug input directly, the
 *   field re-derives the slug from the title on every title change.
 * - The first time the user types into the input, the field switches to
 *   "manual override" mode: subsequent title changes do NOT overwrite the
 *   user's value. This is tracked with the internal `manuallyEdited`
 *   state.
 * - When {@link SlugFieldProps.locked} is `true`, the input is rendered with
 *   `readOnly` and `aria-readonly`, no input handlers fire, and a small
 *   note ("{@link LOCKED_NOTE}") is displayed below the input.
 *
 * The component also renders a preview of the public post URL below the
 * input: `Preview: /blog/<slug>`.
 */
export function SlugField({
  title,
  value,
  onChange,
  locked = false,
  label = 'Slug',
}: SlugFieldProps): JSX.Element {
  const inputId = useId();
  const noteId = `${inputId}-note`;
  const previewId = `${inputId}-preview`;

  const [manuallyEdited, setManuallyEdited] = useState<boolean>(false);

  const autoSlug = generateSlug(title);

  // While the user has not taken ownership of the field (and it is not
  // locked) the slug shown to the user is derived from the title. Once the
  // user types, or the post is locked, we trust the parent-controlled
  // `value`.
  const displaySlug =
    manuallyEdited || locked ? value ?? '' : autoSlug;

  // Keep the parent's controlled `value` in sync with the auto-generated
  // slug while the user has not manually overridden it. This guarantees the
  // parent is always the source of truth for the persisted slug, even on
  // first render. The ref pattern keeps the effect stable when callers pass
  // a fresh `onChange` on every render.
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => {
    if (manuallyEdited || locked) return;
    if (value !== autoSlug) {
      onChangeRef.current(autoSlug);
    }
  }, [autoSlug, value, manuallyEdited, locked]);

  function handleChange(event: ChangeEvent<HTMLInputElement>): void {
    if (locked) return;
    setManuallyEdited(true);
    onChange(event.target.value);
  }

  const describedBy = [previewId, locked ? noteId : null]
    .filter((id): id is string => id !== null)
    .join(' ');

  return (
    <div className="flex flex-col gap-1">
      <label
        htmlFor={inputId}
        className="text-sm font-medium text-slate-700 dark:text-slate-200"
      >
        {label}
      </label>
      <input
        id={inputId}
        name="slug"
        type="text"
        value={displaySlug}
        onChange={handleChange}
        readOnly={locked}
        aria-readonly={locked || undefined}
        aria-describedby={describedBy || undefined}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 read-only:cursor-not-allowed read-only:bg-slate-100 read-only:text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50 dark:read-only:bg-slate-800 dark:read-only:text-slate-300"
      />
      {locked ? (
        <p
          id={noteId}
          className="text-xs text-slate-500 dark:text-slate-400"
        >
          {LOCKED_NOTE}
        </p>
      ) : null}
      <p
        id={previewId}
        className="text-xs text-slate-500 dark:text-slate-400"
      >
        Preview: /blog/{displaySlug}
      </p>
    </div>
  );
}
