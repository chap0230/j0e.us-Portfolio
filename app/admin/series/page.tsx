'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { ApiError, apiClient } from '../../../src/lib/api-client';
import type { Series } from '../../../src/types/index';

const DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
});

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return DATE_FORMATTER.format(d);
}

const STATUS_BADGE: Record<string, string> = {
  active: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
  complete: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
};

export default function AdminSeriesPage(): JSX.Element {
  const [series, setSeries] = useState<Series[] | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    apiClient
      .getSeries()
      .then((result) => {
        if (cancelled) return;
        setSeries(result);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setSeries(null);
        setError(
          err instanceof ApiError
            ? err.message
            : 'Unable to load series. Please try again later.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
            Series
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Manage series that group related posts.
          </p>
        </div>
        <Link
          href="/admin/series/new"
          className="inline-flex items-center justify-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:bg-slate-50 dark:text-slate-900 dark:hover:bg-slate-200"
        >
          New series
        </Link>
      </header>

      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}

      {loading && !series ? (
        <p className="text-slate-600 dark:text-slate-400">Loading series…</p>
      ) : null}

      {series && series.length === 0 ? (
        <p className="text-slate-600 dark:text-slate-400">
          No series yet. Create your first series to get started.
        </p>
      ) : null}

      {series && series.length > 0 ? (
        <div className="overflow-x-auto rounded-md border border-slate-200 dark:border-slate-800">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="bg-slate-50 text-slate-700 dark:bg-slate-900 dark:text-slate-300">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">Status</th>
                <th scope="col" className="px-4 py-2 font-medium">Title</th>
                <th scope="col" className="px-4 py-2 font-medium">Slug</th>
                <th scope="col" className="px-4 py-2 font-medium">Created</th>
              </tr>
            </thead>
            <tbody>
              {series.map((s) => (
                <tr key={s.id} className="border-t border-slate-200 dark:border-slate-800">
                  <td className="px-4 py-2 align-middle">
                    <span
                      className={[
                        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
                        STATUS_BADGE[s.status] ?? STATUS_BADGE['complete'],
                      ].join(' ')}
                    >
                      {s.status === 'active' ? 'In progress' : 'Complete'}
                    </span>
                  </td>
                  <td className="px-4 py-2 align-middle">
                    <Link
                      href={`/admin/series/${s.id}`}
                      className="rounded-md font-medium text-slate-900 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:text-slate-50"
                    >
                      {s.title}
                    </Link>
                  </td>
                  <td className="px-4 py-2 align-middle font-mono text-xs text-slate-600 dark:text-slate-400">
                    {s.slug}
                  </td>
                  <td className="px-4 py-2 align-middle text-slate-600 dark:text-slate-400">
                    <time dateTime={s.createdAt}>{formatDate(s.createdAt)}</time>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
