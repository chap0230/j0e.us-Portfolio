'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * Compact-mode toggle: a small button rendered next to a section heading
 * that switches the section between its default "cards" view and a denser
 * one-line-per-item view.
 *
 * The state is persisted in `localStorage` per-section so a visitor's
 * preference survives page reloads.  SSR/SSG safety: the initial render
 * always uses the expanded default; the stored preference is hydrated in
 * a `useEffect` after mount, so the server-rendered HTML matches the first
 * client render and we never see a hydration mismatch.
 */

const STORAGE_PREFIX = 'site.compact.';

export function useCompactMode(
  sectionId: string,
): [boolean, (next: boolean) => void] {
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_PREFIX + sectionId);
      if (stored === '1') setCompact(true);
    } catch {
      // Safari private mode and similar can throw on localStorage access;
      // silently fall back to the default.
    }
  }, [sectionId]);

  const update = useCallback(
    (next: boolean) => {
      setCompact(next);
      try {
        window.localStorage.setItem(
          STORAGE_PREFIX + sectionId,
          next ? '1' : '0',
        );
      } catch {
        // ignore — preference just won't persist
      }
    },
    [sectionId],
  );

  return [compact, update];
}

interface CompactToggleProps {
  compact: boolean;
  onToggle: (next: boolean) => void;
  /**
   * Human-readable section label (e.g. "speaking engagements") used in the
   * aria-label.  Phrased so it reads naturally after "Show compact" /
   * "Show expanded".
   */
  sectionLabel: string;
}

export function CompactToggle({
  compact,
  onToggle,
  sectionLabel,
}: CompactToggleProps): JSX.Element {
  return (
    <button
      type="button"
      onClick={() => onToggle(!compact)}
      aria-pressed={compact}
      aria-label={`Show ${compact ? 'expanded' : 'compact'} ${sectionLabel}`}
      className="inline-flex h-7 items-center rounded-full border border-slate-300 px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2 aria-pressed:border-slate-900 aria-pressed:bg-slate-900 aria-pressed:text-white dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 dark:aria-pressed:border-slate-100 dark:aria-pressed:bg-slate-100 dark:aria-pressed:text-slate-900"
    >
      Compact
    </button>
  );
}
