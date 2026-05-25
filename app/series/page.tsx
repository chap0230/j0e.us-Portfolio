import type { Metadata } from 'next';
import Link from 'next/link';

import { apiClient } from '../../src/lib/api-client';
import type { Series } from '../../src/types/index';

export const metadata: Metadata = {
  title: 'Series',
  description: 'Collections of related posts organized into series.',
};

export default async function SeriesIndexPage(): Promise<JSX.Element> {
  let seriesList: Series[] = [];
  try {
    seriesList = await apiClient.getSeries();
  } catch {
    // Render empty state on API failure during static build.
  }

  return (
    <section className="mx-auto max-w-4xl px-4 py-12">
      <h1 className="text-3xl font-semibold text-slate-900 dark:text-slate-50">
        Series
      </h1>
      <p className="mt-3 text-slate-600 dark:text-slate-400">
        Longer explorations broken into daily posts — follow along from start
        to finish.
      </p>

      {seriesList.length === 0 ? (
        <p className="mt-10 text-slate-500 dark:text-slate-400">
          No series yet — check back soon.
        </p>
      ) : (
        <ul className="mt-10 grid gap-6 sm:grid-cols-2">
          {seriesList.map((s) => (
            <li key={s.id}>
              <SeriesCard series={s} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SeriesCard({ series }: { series: Series }): JSX.Element {
  return (
    <Link
      href={`/series/${series.slug}`}
      className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
    >
      {series.coverImageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={series.coverImageUrl}
          alt=""
          className="h-40 w-full object-cover"
        />
      ) : (
        <div className="h-40 w-full bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-700" />
      )}
      <div className="flex flex-1 flex-col gap-2 p-5">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
              series.status === 'active'
                ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
            }`}
          >
            {series.status === 'active' ? 'In progress' : 'Complete'}
          </span>
          {/* postCount is not maintained in real time; omit from card */}
        </div>
        <h2 className="text-lg font-semibold text-slate-900 group-hover:text-slate-700 dark:text-slate-50 dark:group-hover:text-slate-200">
          {series.title}
        </h2>
        <p className="line-clamp-3 text-sm text-slate-600 dark:text-slate-400">
          {series.description}
        </p>
      </div>
    </Link>
  );
}
