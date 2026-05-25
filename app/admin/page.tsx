'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { ApiError, apiClient } from '../../src/lib/api-client';
import type { Post } from '../../src/types/index';

/**
 * Admin dashboard (`/admin`).
 *
 * Renders a table of every post (draft, published, unpublished) with
 * status, title, category, and last-modified date. The title column
 * links to the per-post editor at `/admin/posts/[id]`. A "New post"
 * link in the page header navigates to `/admin/posts/new`.
 *
 * Auth note: the surrounding `app/admin/layout.tsx` enforces that the
 * visitor is authenticated before this page renders. The `getAdminPosts`
 * call below requires a Bearer token (it hits the JWT-gated
 * `/api/admin/posts` route), so the layout's guard is what keeps the
 * page functional — without a session token the admin endpoint would
 * 401 immediately.
 *
 * Pagination: this view requests up to 100 entries on a single page. If
 * the post catalog grows past that we'll add pagination controls; for
 * now Joe's blog is comfortably below 100.
 *
 * Validates: Requirements 9.11
 */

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
  draft:
    'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200',
  published:
    'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200',
  unpublished:
    'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
};

export default function AdminDashboardPage(): JSX.Element {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    apiClient
      .getAdminPosts({ page: 1, limit: 100 })
      .then((result) => {
        if (cancelled) return;
        setPosts(result.items);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setPosts(null);
        setError(
          err instanceof ApiError
            ? err.message
            : 'Unable to load posts. Please try again later.',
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
            Posts
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Manage drafts, published, and unpublished posts.
          </p>
        </div>
        <Link
          href="/admin/posts/new"
          className="inline-flex items-center justify-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:bg-slate-50 dark:text-slate-900 dark:hover:bg-slate-200"
        >
          New post
        </Link>
      </header>

      {error ? (
        <p
          role="alert"
          className="text-sm text-red-600 dark:text-red-400"
        >
          {error}
        </p>
      ) : null}

      {loading && !posts ? (
        <p className="text-slate-600 dark:text-slate-400">Loading posts…</p>
      ) : null}

      {posts && posts.length === 0 ? (
        <p className="text-slate-600 dark:text-slate-400">
          No posts yet. Create your first post to get started.
        </p>
      ) : null}

      {posts && posts.length > 0 ? (
        <div className="overflow-x-auto rounded-md border border-slate-200 dark:border-slate-800">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="bg-slate-50 text-slate-700 dark:bg-slate-900 dark:text-slate-300">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">
                  Status
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Title
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Category
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Last modified
                </th>
              </tr>
            </thead>
            <tbody>
              {posts.map((post) => (
                <tr
                  key={post.id}
                  className="border-t border-slate-200 dark:border-slate-800"
                >
                  <td className="px-4 py-2 align-middle">
                    <span
                      className={[
                        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium capitalize',
                        STATUS_BADGE[post.status] ?? STATUS_BADGE['draft'],
                      ].join(' ')}
                    >
                      {post.status}
                    </span>
                  </td>
                  <td className="px-4 py-2 align-middle">
                    <Link
                      href={`/admin/posts/${post.id}`}
                      className="rounded-md font-medium text-slate-900 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:text-slate-50"
                    >
                      {post.title}
                    </Link>
                  </td>
                  <td className="px-4 py-2 align-middle text-slate-700 dark:text-slate-300">
                    {post.category}
                  </td>
                  <td className="px-4 py-2 align-middle text-slate-600 dark:text-slate-400">
                    <time dateTime={post.updatedAt}>
                      {formatDate(post.updatedAt)}
                    </time>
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
