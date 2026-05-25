'use client';

import { useEffect, useState } from 'react';

import { CompactToggle, useCompactMode } from '../compact-toggle';
import { apiClient, ApiError } from '../../src/lib/api-client';
import { sortTalksByYearDesc } from '../../src/lib/talks';
import type { Talk } from '../../src/types/index';

/**
 * SpeakingSection — public list of Joe's speaking engagements.
 *
 * Fetches talks from the Content API on mount via the shared `apiClient`,
 * sorts them defensively by `year` descending (the API already returns them
 * in the right order, but a client-side sort makes the rendering invariant
 * resilient to API changes), and renders each entry as a card-styled
 * `<article>` with event name, session title, year, description, and an
 * optional link.
 *
 * Link selection (Requirement 6.4):
 * - When a Talk has a `recordingUrl`, render a "Watch Recording" link
 *   targeting that URL.
 * - When a Talk has only a `sessionPageUrl`, render a "Session Details"
 *   link targeting that URL.
 * - When a Talk has neither, render no link at all.
 * - All external links open in a new browser tab with
 *   `rel="noopener noreferrer"` so the new tab cannot reach back into this
 *   page via `window.opener`.
 *
 * Empty state (Requirement 6.8):
 * - When the API returns no talks, render a placeholder paragraph reading
 *   "Speaking engagements will be listed here." rather than an empty list.
 *
 * Implemented as a Client Component because it needs `useEffect` for the
 * runtime API fetch — Next.js's static export pipeline cannot fetch from
 * the Lambda-backed Content API at build time.
 *
 * Requirements: 6.1, 6.2, 6.4, 6.7, 6.8
 */
export function SpeakingSection(): JSX.Element {
  const [talks, setTalks] = useState<Talk[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [compact, setCompact] = useCompactMode('speaking');

  useEffect(() => {
    let cancelled = false;

    apiClient
      .getTalks()
      .then((result) => {
        if (cancelled) return;
        // Defensive sort: year descending. Stable sort within a year is
        // acceptable since the design doesn't define a tie-breaker for
        // talks the way it does for publications.
        setTalks(sortTalksByYearDesc(result));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message =
          err instanceof ApiError
            ? err.message
            : 'Unable to load speaking engagements.';
        setError(message);
        // On error, treat the list as empty so the placeholder takes over
        // and the section never renders a partial / broken state.
        setTalks([]);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section
      id="speaking"
      aria-labelledby="speaking-heading"
      className="mx-auto max-w-5xl px-4 py-16"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2
          id="speaking-heading"
          className="text-2xl font-semibold sm:text-3xl"
        >
          Speaking
        </h2>
        {talks && talks.length > 0 ? (
          <CompactToggle
            compact={compact}
            onToggle={setCompact}
            sectionLabel="speaking engagements"
          />
        ) : null}
      </div>

      {talks === null ? (
        <p
          className="mt-4 text-slate-600 dark:text-slate-400"
          aria-live="polite"
        >
          Loading speaking engagements…
        </p>
      ) : talks.length === 0 ? (
        <p className="mt-4 text-slate-600 dark:text-slate-400">
          {error ?? 'Speaking engagements will be listed here.'}
        </p>
      ) : compact ? (
        <ul className="mt-6 divide-y divide-slate-200 dark:divide-slate-800">
          {talks.map((talk) => (
            <li key={talk.id}>
              <TalkCompactRow talk={talk} />
            </li>
          ))}
        </ul>
      ) : (
        <ul className="mt-6 grid gap-4 md:grid-cols-2">
          {talks.map((talk) => (
            <li key={talk.id}>
              <TalkCard talk={talk} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

interface TalkCompactRowProps {
  talk: Talk;
}

function TalkCompactRow({ talk }: TalkCompactRowProps): JSX.Element {
  const link = resolveTalkLink(talk);
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-sm">
      <time
        dateTime={String(talk.year)}
        className="w-12 shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400"
      >
        {talk.year}
      </time>
      <span className="text-slate-600 dark:text-slate-400">
        {talk.eventName}
      </span>
      <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">
        ·
      </span>
      {link ? (
        <a
          href={link.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-slate-900 hover:underline dark:text-slate-100"
        >
          {talk.sessionTitle}
        </a>
      ) : (
        <span className="text-slate-900 dark:text-slate-100">
          {talk.sessionTitle}
        </span>
      )}
    </div>
  );
}

interface TalkCardProps {
  talk: Talk;
}

/**
 * Renders a single Talk entry. Kept colocated (not exported) because the
 * card has no use outside the SpeakingSection — extracting it elsewhere
 * would only add indirection without improving reuse.
 */
function TalkCard({ talk }: TalkCardProps): JSX.Element {
  const link = resolveTalkLink(talk);

  return (
    <article className="flex h-full flex-col rounded-lg border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700">
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600 dark:text-slate-400">
        <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
          {talk.eventName}
        </span>
        <time dateTime={String(talk.year)}>{talk.year}</time>
      </div>

      <h3 className="mb-2 text-lg font-semibold text-slate-900 dark:text-slate-50">
        {talk.sessionTitle}
      </h3>

      {talk.description ? (
        <p className="mb-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
          {talk.description}
        </p>
      ) : (
        <div className="mb-4" aria-hidden="true" />
      )}

      {link ? (
        <a
          href={link.url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-auto inline-flex min-h-[44px] items-center text-sm font-medium text-slate-900 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2 dark:text-slate-100 dark:focus-visible:ring-slate-300"
        >
          {link.label}
        </a>
      ) : null}
    </article>
  );
}

/**
 * Choose the link to render for a Talk per Requirement 6.4. Returns `null`
 * when the talk has neither a recording nor a session page URL — in that
 * case the card renders no link at all.
 */
function resolveTalkLink(
  talk: Talk,
): { label: string; url: string } | null {
  if (talk.recordingUrl) {
    return { label: 'Watch Recording', url: talk.recordingUrl };
  }
  if (talk.sessionPageUrl) {
    return { label: 'Session Details', url: talk.sessionPageUrl };
  }
  return null;
}
