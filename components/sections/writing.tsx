'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

import { CompactToggle, useCompactMode } from '../compact-toggle';
import { apiClient } from '../../src/lib/api-client';
import { sortPublicationsByDateDesc } from '../../src/lib/publications';
import type { Publication } from '../../src/types/index';

/**
 * WritingSection — homepage list of Joe's external publications.
 *
 * Fetches the publications collection from the Content API on mount and
 * renders each entry with its title (linked to the external URL), venue,
 * and publication date. The external link opens in a new tab with
 * `rel="noopener noreferrer"` so the new context cannot reach back into
 * this page via `window.opener`.
 *
 * The Content API already returns publications sorted by `publishedDate`
 * descending (see the design doc's access patterns table), but we re-sort
 * defensively on the client so the section is correct even if the API
 * order ever drifts. The sort is stable, so two publications sharing the
 * same `publishedDate` display in the order the API returned them — which,
 * per the design, mirrors the order they were added to the Content_Store.
 *
 * States rendered:
 * - `loading`  → "Loading publications…" while the fetch is in flight.
 * - `error`    → friendly error message; never exposes the raw fetch error
 *                or stack trace (Requirement 15.5).
 * - `empty`    → "No publications yet." placeholder.
 * - `loaded`   → semantic `<ul>` of `<li>` cards.
 *
 * Implements:
 * - Requirement 5.1: Writing section listing external publications.
 * - Requirement 5.2: each entry includes title, venue, publication date, and
 *   external URL (the link wraps the title).
 * - Requirement 5.3: the actual publication content is supplied by the
 *   Admin UI; this component just renders whatever the API returns.
 * - Requirement 5.4: clicking a Publication link opens the external URL in
 *   a new browser tab (`target="_blank"`).
 * - Requirement 5.5: the Admin UI handles add/edit/remove (see task 13.5);
 *   this read-only section reflects those changes via the API.
 * - Requirement 5.6: publications display sorted by `publishedDate`
 *   descending.
 */

// Publication dates are calendar dates (YYYY-MM-DD per the data model), not
// instants. We anchor formatting to UTC so a publication dated "2024-03-15"
// renders as "Mar 15, 2024" in every viewer timezone — `new Date('2024-03-15')`
// parses as UTC midnight, which would otherwise shift back a day for viewers
// west of UTC.
const DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

/**
 * Format an ISO 8601 date (YYYY-MM-DD or full ISO) as "Jan 15, 2024".
 *
 * Returns the original string when the value cannot be parsed so that bad
 * data is visible rather than silently dropped.
 */
function formatPublishedDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return DATE_FORMATTER.format(date);
}

type LoadState =
  | { status: 'loading' }
  | { status: 'loaded'; publications: Publication[] }
  | { status: 'error' };

export function WritingSection(): JSX.Element {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [compact, setCompact] = useCompactMode('writing');

  useEffect(() => {
    // Track cancellation so a late-arriving response from a fetch issued
    // before unmount doesn't try to call `setState` on a dead component.
    let cancelled = false;
    apiClient
      .getPublications()
      .then((publications) => {
        if (cancelled) return;
        setState({
          status: 'loaded',
          publications: sortPublicationsByDateDesc(publications),
        });
      })
      .catch(() => {
        if (cancelled) return;
        setState({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section
      id="writing"
      aria-labelledby="writing-heading"
      className="mx-auto max-w-5xl px-4 py-16"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2
          id="writing-heading"
          className="text-2xl font-semibold sm:text-3xl"
        >
          Writing
        </h2>
        {state.status === 'loaded' && state.publications.length > 0 ? (
          <CompactToggle
            compact={compact}
            onToggle={setCompact}
            sectionLabel="publications"
          />
        ) : null}
      </div>

      {state.status === 'loading' ? (
        <p className="mt-4 text-slate-600 dark:text-slate-400">
          Loading publications…
        </p>
      ) : null}

      {state.status === 'error' ? (
        <p className="mt-4 text-slate-600 dark:text-slate-400">
          Couldn&rsquo;t load publications right now. Please try again later.
        </p>
      ) : null}

      {state.status === 'loaded' && state.publications.length === 0 ? (
        <p className="mt-4 text-slate-600 dark:text-slate-400">
          No publications yet.
        </p>
      ) : null}

      {state.status === 'loaded' && state.publications.length > 0 ? (
        compact ? (
          <ul className="mt-6 divide-y divide-slate-200 dark:divide-slate-800">
            {state.publications.map((publication) => (
              <li
                key={publication.id}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-sm"
              >
                <time
                  dateTime={publication.publishedDate}
                  className="w-24 shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400"
                >
                  {formatPublishedDate(publication.publishedDate)}
                </time>
                <span className="text-slate-600 dark:text-slate-400">
                  {publication.venue}
                </span>
                <span
                  className="text-slate-400 dark:text-slate-600"
                  aria-hidden="true"
                >
                  ·
                </span>
                <Link
                  href={publication.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-slate-900 hover:underline dark:text-slate-100"
                >
                  {publication.title}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <ul className="mt-6 space-y-4">
            {state.publications.map((publication) => (
              <li
                key={publication.id}
                className="rounded-lg border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
              >
                <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-50">
                  <Link
                    href={publication.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
                  >
                    {publication.title}
                  </Link>
                </h3>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600 dark:text-slate-400">
                  <span>{publication.venue}</span>
                  <time dateTime={publication.publishedDate}>
                    {formatPublishedDate(publication.publishedDate)}
                  </time>
                </div>
                {publication.description ? (
                  <p className="mt-3 whitespace-pre-line text-sm text-slate-700 dark:text-slate-300">
                    {publication.description}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )
      ) : null}
    </section>
  );
}
