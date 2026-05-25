'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { apiClient, ApiNotFoundError } from '../src/lib/api-client';
import type { Post, SeriesWithPosts } from '../src/types/index';

/**
 * Client-side renderer for `/series/<slug>/` pages — sister of
 * `PostFallback`.  See that file's header for the full architecture
 * notes.  Build emits one `/series/__placeholder/index.html` and
 * CloudFront URL rewriter routes every `/series/<slug>/` URL there;
 * this component reads the slug from `usePathname()` and fetches the
 * series from the Content API.
 */

const SERIES_PREFIX = '/series/';
const SLUG_PATTERN = /^[a-z0-9-]+$/;
const RESERVED_SLUGS = new Set(['__placeholder', '__offline_placeholder']);

function extractSlugFromPath(pathname: string | null): string | null {
  if (!pathname) return null;
  if (!pathname.startsWith(SERIES_PREFIX)) return null;
  let rest = pathname.slice(SERIES_PREFIX.length);
  if (rest.endsWith('/')) rest = rest.slice(0, -1);
  if (rest.length === 0 || rest.includes('/')) return null;
  if (RESERVED_SLUGS.has(rest)) return null;
  if (!SLUG_PATTERN.test(rest)) return null;
  return rest;
}

export function SeriesFallback(): JSX.Element {
  const pathname = usePathname();
  const slug = extractSlugFromPath(pathname);
  const [state, setState] = useState<
    | { kind: 'loading' }
    | { kind: 'not-found' }
    | { kind: 'error'; message: string }
    | { kind: 'ok'; data: SeriesWithPosts }
  >({ kind: 'loading' });

  useEffect(() => {
    // No real slug yet — stay loading until usePathname() resolves
    // to one.
    if (!slug) {
      setState({ kind: 'loading' });
      return;
    }

    let cancelled = false;
    apiClient
      .getSeriesBySlug(slug)
      .then((data) => {
        if (cancelled) return;
        setState({ kind: 'ok', data });
        document.title = data.series.title;
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiNotFoundError) {
          setState({ kind: 'not-found' });
          return;
        }
        setState({
          kind: 'error',
          message: err instanceof Error ? err.message : 'Failed to load series.',
        });
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (state.kind === 'loading') {
    return (
      <section className="mx-auto max-w-4xl px-4 py-12">
        <p className="text-sm text-slate-600 dark:text-slate-400">Loading series…</p>
      </section>
    );
  }

  if (state.kind === 'not-found') {
    return (
      <section className="mx-auto max-w-4xl px-4 py-12">
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
          Series not found
        </h1>
        <Link
          href="/series"
          className="mt-4 inline-block text-sm text-slate-600 underline dark:text-slate-400"
        >
          ← Back to all series
        </Link>
      </section>
    );
  }

  if (state.kind === 'error') {
    return (
      <section className="mx-auto max-w-4xl px-4 py-12">
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.message}
        </p>
      </section>
    );
  }

  const { series, posts } = state.data;

  return (
    <article className="mx-auto max-w-4xl px-4 py-12">
      {series.coverImageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={series.coverImageUrl}
          alt=""
          className="mb-8 h-56 w-full rounded-xl object-cover"
        />
      )}

      <Link
        href="/series"
        className="text-sm text-slate-500 underline underline-offset-2 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
      >
        ← All series
      </Link>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-semibold text-slate-900 dark:text-slate-50">
          {series.title}
        </h1>
        <span
          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
            series.status === 'active'
              ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400'
              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
          }`}
        >
          {series.status === 'active' ? 'In progress' : 'Complete'}
        </span>
      </div>

      <p className="mt-4 max-w-2xl text-slate-600 dark:text-slate-400">{series.description}</p>

      <p className="mt-2 text-sm text-slate-500 dark:text-slate-500">
        {posts.length} {posts.length === 1 ? 'post' : 'posts'}
      </p>

      {posts.length === 0 ? (
        <p className="mt-10 text-slate-500 dark:text-slate-400">No posts published yet.</p>
      ) : (
        <ol className="mt-10 flex flex-col gap-4">
          {posts.map((post, index) => (
            <li key={post.id}>
              <SeriesPostRow post={post} partNumber={index + 1} />
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}

function SeriesPostRow({ post, partNumber }: { post: Post; partNumber: number }): JSX.Element {
  return (
    <Link
      href={`/blog/${post.slug}`}
      className="group flex items-start gap-4 rounded-lg border border-slate-200 bg-white p-4 transition-shadow hover:shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <span className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
        {partNumber}
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="font-medium text-slate-900 group-hover:text-slate-700 dark:text-slate-50 dark:group-hover:text-slate-200">
          {post.title}
        </h2>
        {post.excerpt && (
          <p className="mt-1 line-clamp-2 text-sm text-slate-500 dark:text-slate-400">{post.excerpt}</p>
        )}
        {post.publishedAt && (
          <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
            {new Date(post.publishedAt).toLocaleDateString('en-US', {
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            })}
          </p>
        )}
      </div>
      <span className="ml-2 mt-0.5 flex-shrink-0 text-slate-400 group-hover:text-slate-600 dark:text-slate-600 dark:group-hover:text-slate-400">
        →
      </span>
    </Link>
  );
}
