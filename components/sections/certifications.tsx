'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { apiClient, ApiError, ApiNotFoundError } from '../../src/lib/api-client';
import type { ResumeCertification } from '../../src/types/index';
import { CompactToggle, useCompactMode } from '../compact-toggle';

/**
 * CertificationsSection — public list of Joe's professional certifications.
 *
 * Pulls from `GET /api/resume` (the structured Resume singleton — the
 * single source of truth, shared with the `/resume` page).  Sorted by
 * `date` descending, with the certs that lack a date pinned to the end so
 * the most recent achievements lead.
 *
 * Default rendering is a card grid; the section supports the same
 * "Compact" toggle as the other long lists on the public site so the 24+
 * Credly badges can collapse to a tight one-row-per-cert list.
 */
function formatMonth(value: string | null): string {
  if (!value) return '';
  const [yearStr, monthStr] = value.split('-');
  const year = Number.parseInt(yearStr ?? '', 10);
  const month = Number.parseInt(monthStr ?? '', 10);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return value;
  const date = new Date(Date.UTC(year, month - 1, 1));
  return date.toLocaleString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Descending sort by `date`.  Certs with `date === null` are pinned to
 * the end so the lead position always shows the most recent achievement.
 */
function sortCertsDesc(
  certs: readonly ResumeCertification[],
): ResumeCertification[] {
  return [...certs].sort((a, b) => {
    const aKey = a.date ?? '';
    const bKey = b.date ?? '';
    if (aKey === bKey) return 0;
    if (aKey === '') return 1;
    if (bKey === '') return -1;
    return aKey < bKey ? 1 : -1;
  });
}

type LoadState =
  | { status: 'loading' }
  | { status: 'loaded'; certifications: ResumeCertification[] }
  | { status: 'error' };

export function CertificationsSection(): JSX.Element {
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [compact, setCompact] = useCompactMode('certifications');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const resume = await apiClient.getResume();
        if (cancelled) return;
        setState({
          status: 'loaded',
          certifications: sortCertsDesc(resume.certifications),
        });
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiNotFoundError) {
          setState({ status: 'loaded', certifications: [] });
          return;
        }
        // ApiError or unexpected — degrade to the empty state so the page
        // never renders a partial / broken section.
        void (err instanceof ApiError);
        setState({ status: 'error' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section
      id="certifications"
      aria-labelledby="certifications-heading"
      className="mx-auto max-w-5xl px-4 py-16"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2
          id="certifications-heading"
          className="text-2xl font-semibold sm:text-3xl"
        >
          Certifications
        </h2>
        {state.status === 'loaded' && state.certifications.length > 0 ? (
          <CompactToggle
            compact={compact}
            onToggle={setCompact}
            sectionLabel="certifications"
          />
        ) : null}
      </div>

      {state.status === 'loading' ? (
        <p className="mt-4 text-slate-600 dark:text-slate-400" aria-live="polite">
          Loading certifications…
        </p>
      ) : state.status === 'error' ? (
        <p className="mt-4 text-slate-600 dark:text-slate-400">
          Couldn&rsquo;t load certifications right now. Please try again later.
        </p>
      ) : state.certifications.length === 0 ? (
        <p className="mt-4 text-slate-600 dark:text-slate-400">
          Certifications will be listed here.
        </p>
      ) : compact ? (
        <ul className="mt-6 divide-y divide-slate-200 dark:divide-slate-800">
          {state.certifications.map((cert, idx) => {
            const dateStr = formatMonth(cert.date);
            return (
              <li
                key={`${cert.name}-${idx}`}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-sm"
              >
                <span className="w-24 shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400">
                  {dateStr}
                </span>
                <span className="text-slate-600 dark:text-slate-400">
                  {cert.issuer}
                </span>
                <span
                  className="text-slate-400 dark:text-slate-600"
                  aria-hidden="true"
                >
                  ·
                </span>
                {cert.url ? (
                  <Link
                    href={cert.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-slate-900 hover:underline dark:text-slate-100"
                  >
                    {cert.name}
                  </Link>
                ) : (
                  <span className="text-slate-900 dark:text-slate-100">
                    {cert.name}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <ul className="mt-6 grid gap-3 sm:grid-cols-2">
          {state.certifications.map((cert, idx) => {
            const dateStr = formatMonth(cert.date);
            return (
              <li
                key={`${cert.name}-${idx}`}
                className="rounded-lg border border-slate-200 bg-white p-4 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
              >
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                  {cert.url ? (
                    <Link
                      href={cert.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:underline"
                    >
                      {cert.name}
                    </Link>
                  ) : (
                    cert.name
                  )}
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  {cert.issuer}
                  {dateStr ? ` · ${dateStr}` : ''}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
