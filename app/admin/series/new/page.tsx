'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { SeriesForm } from '../../../../components/admin/series-form';
import { apiClient } from '../../../../src/lib/api-client';
import type { CreateSeriesInput, Series } from '../../../../src/types/index';

export default function NewSeriesPage(): JSX.Element {
  const router = useRouter();

  async function handleCreate(data: CreateSeriesInput): Promise<Series> {
    const created = await apiClient.createSeries(data);
    router.push(`/admin/series/${created.id}`);
    return created;
  }

  return (
    <section>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
            New series
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Create a series to group related posts.
          </p>
        </div>
        <Link
          href="/admin/series"
          className="rounded-md text-sm text-slate-600 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:text-slate-300"
        >
          ← Back to series
        </Link>
      </header>

      <SeriesForm mode="create" onSubmit={handleCreate} />
    </section>
  );
}
