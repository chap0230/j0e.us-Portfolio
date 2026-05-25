'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { apiClient } from '../../src/lib/api-client';
import type { Series } from '../../src/types/index';

const MAX_SERIES_SHOWN = 3;

type LoadState =
  | { status: 'loading' }
  | { status: 'loaded'; series: Series[] }
  | { status: 'error' };

export function SeriesHighlightSection(): JSX.Element {
  const [state, setState] = useState<LoadState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    apiClient
      .getSeries()
      .then((list) => {
        if (cancelled) return;
        setState({ status: 'loaded', series: list.slice(0, MAX_SERIES_SHOWN) });
      })
      .catch(() => {
        if (cancelled) return;
        setState({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Don't render an empty section — hide when no series exist yet.
  if (state.status === 'loaded' && state.series.length === 0) {
    return <></>;
  }

  return (
    <section
      id="series"
      aria-labelledby="series-heading"
      className="mx-auto max-w-5xl px-4 py-16"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2
          id="series-heading"
          className="text-2xl font-semibold sm:text-3xl"
        >
          Series
        </h2>
        <Link
          href="/series"
          className="text-sm text-slate-600 underline-offset-2 hover:underline dark:text-slate-400"
        >
          All series →
        </Link>
      </div>

      {state.status === 'loading' ? (
        <p className="mt-4 text-slate-600 dark:text-slate-400">
          Loading series…
        </p>
      ) : null}

      {state.status === 'error' ? (
        <p className="mt-4 text-slate-600 dark:text-slate-400">
          Couldn&rsquo;t load series right now. Please try again later.
        </p>
      ) : null}

      {state.status === 'loaded' ? (
        <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {state.series.map((s) => (
            <li key={s.id}>
              <Link
                href={`/series/${s.slug}`}
                className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
              >
                {s.coverImageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={s.coverImageUrl}
                    alt=""
                    className="h-36 w-full object-cover"
                  />
                ) : (
                  <div className="h-36 w-full bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-700" />
                )}
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                        s.status === 'active'
                          ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {s.status === 'active' ? 'In progress' : 'Complete'}
                    </span>
                    {/* postCount not maintained in real time; omit from card */}
                  </div>
                  <h3 className="font-semibold text-slate-900 group-hover:text-slate-700 dark:text-slate-50 dark:group-hover:text-slate-200">
                    {s.title}
                  </h3>
                  <p className="line-clamp-2 text-sm text-slate-600 dark:text-slate-400">
                    {s.description}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
