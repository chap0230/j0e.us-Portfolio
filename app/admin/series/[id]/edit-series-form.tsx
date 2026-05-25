'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { ConfirmDialog } from '../../../../components/admin/confirm-dialog';
import { SeriesForm } from '../../../../components/admin/series-form';
import { ApiError, apiClient } from '../../../../src/lib/api-client';
import type { Series, UpdateSeriesInput } from '../../../../src/types/index';

const PLACEHOLDER_ID = '__placeholder';

/**
 * Extracts the route id segment from `/admin/series/<id>(/...)?`
 * directly from the browser URL.  See the equivalent helper in
 * app/admin/posts/[id]/edit-post-form.tsx for the rationale.
 */
function extractSeriesIdFromPath(pathname: string | null): string {
  if (!pathname) return '';
  const prefix = '/admin/series/';
  if (!pathname.startsWith(prefix)) return '';
  const rest = pathname.slice(prefix.length);
  const slashIdx = rest.indexOf('/');
  return slashIdx === -1 ? rest : rest.slice(0, slashIdx);
}

export function EditSeriesForm(): JSX.Element {
  const router = useRouter();
  const pathname = usePathname();
  const seriesId = extractSeriesIdFromPath(pathname);
  const isPlaceholder = seriesId === '' || seriesId === PLACEHOLDER_ID;

  const [series, setSeries] = useState<Series | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (isPlaceholder) {
      setLoading(true);
      setSeries(null);
      setLoadError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    findSeriesById(seriesId)
      .then((found) => {
        if (cancelled) return;
        if (!found) {
          setSeries(null);
          setLoadError('Series not found.');
          return;
        }
        setSeries(found);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setSeries(null);
        setLoadError(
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
  }, [seriesId, isPlaceholder]);

  async function handleUpdate(data: UpdateSeriesInput): Promise<Series> {
    const updated = await apiClient.updateSeries(seriesId, data);
    setSeries(updated);
    return updated;
  }

  async function handleDeleteConfirm(): Promise<void> {
    setDeleteError(null);
    try {
      await apiClient.deleteSeries(seriesId);
      router.replace('/admin/series');
    } catch (err) {
      setConfirmOpen(false);
      setDeleteError(
        err instanceof ApiError
          ? err.message
          : 'Unable to delete series. Please try again later.',
      );
    }
  }

  if (loading) {
    return (
      <section>
        <p className="text-slate-600 dark:text-slate-400">Loading series…</p>
      </section>
    );
  }

  if (loadError || !series) {
    return (
      <section>
        <header className="mb-6">
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
            Edit series
          </h1>
        </header>
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {loadError ?? 'Series not found.'}
        </p>
        <p className="mt-4">
          <Link
            href="/admin/series"
            className="rounded-md text-sm text-slate-600 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:text-slate-300"
          >
            ← Back to series
          </Link>
        </p>
      </section>
    );
  }

  return (
    <section>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
            Edit series
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Series slug: <span className="font-mono">{series.slug}</span>
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href={`/series/${series.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-md text-sm text-slate-600 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:text-slate-300"
          >
            View ↗
          </Link>
          <Link
            href="/admin/series"
            className="rounded-md text-sm text-slate-600 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:text-slate-300"
          >
            ← Back to series
          </Link>
        </div>
      </header>

      {deleteError ? (
        <p role="alert" className="mb-4 text-sm text-red-600 dark:text-red-400">
          {deleteError}
        </p>
      ) : null}

      <SeriesForm
        mode="edit"
        initialValues={{
          title: series.title,
          description: series.description,
          status: series.status,
          coverImageUrl: series.coverImageUrl,
          slug: series.slug,
        }}
        onSubmit={handleUpdate}
        extraActions={
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            className="inline-flex items-center justify-center rounded-md border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 shadow-sm transition-colors hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-red-800 dark:bg-slate-900 dark:text-red-300 dark:hover:bg-red-950"
          >
            Delete series
          </button>
        }
      />

      <ConfirmDialog
        open={confirmOpen}
        title="Delete this series?"
        description="This will remove the series. Posts in it will not be deleted, but they will no longer be associated with this series."
        confirmLabel="Delete"
        onConfirm={handleDeleteConfirm}
        onCancel={() => setConfirmOpen(false)}
      />
    </section>
  );
}

async function findSeriesById(id: string): Promise<Series | null> {
  const all = await apiClient.getSeries();
  return all.find((s) => s.id === id) ?? null;
}
