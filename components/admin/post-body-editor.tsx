'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';

import { MarkdownEditor } from './markdown-editor';

/**
 * PostBodyEditor — the post body editor with a toggle between two
 * underlying modes:
 *
 *   - **Markdown** (default): CodeMirror source view with live preview.
 *     The existing {@link MarkdownEditor}.
 *   - **Rich**: MDX Editor WYSIWYG.  Lazy-loaded via `next/dynamic`
 *     because the library reaches into DOM globals at module init.
 *
 * Both modes operate on the same markdown string via `value` /
 * `onChange`, so toggling preserves content losslessly.
 *
 * Mode persists in `localStorage` so the editor reopens in whatever
 * mode the author last used.  Defaults to Markdown to match the
 * historical UX.
 */

// Dynamic import keeps the ~200 KB MDX Editor bundle out of the
// initial admin shell and out of the static export render — MDX Editor
// is unhappy under Next.js's SSR path because some of its plugins
// touch `document` at module load time.
const RichEditor = dynamic(() => import('./rich-editor'), {
  ssr: false,
  loading: () => (
    <div className="rounded-md border border-slate-200 p-6 text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
      Loading rich editor…
    </div>
  ),
});

const STORAGE_KEY = 'site:post-editor-mode';
type Mode = 'markdown' | 'rich';

function readStoredMode(): Mode {
  const g = globalThis as { localStorage?: { getItem(key: string): string | null } };
  if (!g.localStorage) return 'markdown';
  try {
    const raw = g.localStorage.getItem(STORAGE_KEY);
    return raw === 'rich' ? 'rich' : 'markdown';
  } catch {
    return 'markdown';
  }
}

function writeStoredMode(mode: Mode): void {
  const g = globalThis as { localStorage?: { setItem(key: string, value: string): void } };
  if (!g.localStorage) return;
  try {
    g.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Quota / private-browsing — best effort only.
  }
}

export interface PostBodyEditorProps {
  value: string;
  onChange: (value: string) => void;
  minHeight?: string;
  ariaLabelledBy?: string;
}

export function PostBodyEditor({
  value,
  onChange,
  minHeight = '24rem',
  ariaLabelledBy,
}: PostBodyEditorProps): JSX.Element {
  // Render Markdown mode initially (matches the SSR/build output) and
  // upgrade to the stored preference after hydration.  Doing this in
  // an effect avoids a hydration mismatch when the author's last
  // choice was 'rich'.
  const [mode, setMode] = useState<Mode>('markdown');
  useEffect(() => {
    setMode(readStoredMode());
  }, []);

  function switchMode(next: Mode): void {
    setMode(next);
    writeStoredMode(next);
  }

  const toggleButtonClass = (active: boolean): string =>
    [
      'rounded-md px-3 py-1 text-sm font-medium transition-colors',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
      active
        ? 'bg-slate-900 text-white dark:bg-slate-50 dark:text-slate-900'
        : 'text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-slate-800',
    ].join(' ');

  return (
    <div className="flex w-full flex-col gap-3">
      <div
        role="group"
        aria-label="Body editor mode"
        className="inline-flex w-fit items-center gap-1 rounded-md bg-slate-100 p-1 dark:bg-slate-900"
      >
        <button
          type="button"
          onClick={() => switchMode('markdown')}
          aria-pressed={mode === 'markdown'}
          className={toggleButtonClass(mode === 'markdown')}
        >
          Markdown
        </button>
        <button
          type="button"
          onClick={() => switchMode('rich')}
          aria-pressed={mode === 'rich'}
          className={toggleButtonClass(mode === 'rich')}
        >
          Rich
        </button>
      </div>

      {mode === 'markdown' ? (
        <MarkdownEditor
          value={value}
          onChange={onChange}
          minHeight={minHeight}
          ariaLabelledBy={ariaLabelledBy}
        />
      ) : (
        <RichEditor
          value={value}
          onChange={onChange}
          minHeight={minHeight}
          ariaLabelledBy={ariaLabelledBy}
        />
      )}
    </div>
  );
}

export default PostBodyEditor;
