'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { apiClient, ApiNotFoundError } from '../src/lib/api-client';
import { renderMarkdown } from '../src/lib/markdown';
import type { Post } from '../src/types/index';

/**
 * Client-side renderer for `/blog/<slug>/` pages.
 *
 * The static export emits a single `/blog/__placeholder/index.html`
 * and the CloudFront URL-rewriter routes every `/blog/<slug>/` URL
 * to that file.  This component reads the real slug from
 * `usePathname()`, fetches the post from the Content API, and
 * renders the body — so any post in the database is immediately
 * visible to visitors without a static rebuild.
 *
 * HTTP status is 200 for every reachable slug (including ones the
 * admin just created), so search engines that run JS index the
 * content fine.  The trade-off vs. per-slug SSG is the loss of
 * per-post `<meta og:*>` tags in the static HTML, which affects
 * Twitter / Facebook / LinkedIn link previews — they fall back to
 * the generic site preview.
 */

const BLOG_PREFIX = '/blog/';
const SLUG_PATTERN = /^[a-z0-9-]+$/;
const RESERVED_SLUGS = new Set(['__placeholder', '__offline_placeholder']);

function extractSlugFromPath(pathname: string | null): string | null {
  if (!pathname) return null;
  if (!pathname.startsWith(BLOG_PREFIX)) return null;
  let rest = pathname.slice(BLOG_PREFIX.length);
  if (rest.endsWith('/')) rest = rest.slice(0, -1);
  if (rest.length === 0 || rest.includes('/')) return null;
  if (RESERVED_SLUGS.has(rest)) return null;
  if (!SLUG_PATTERN.test(rest)) return null;
  return rest;
}

const DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

function formatPublishedAt(publishedAt: string | null): string {
  if (!publishedAt) return '';
  const date = new Date(publishedAt);
  return Number.isNaN(date.getTime()) ? '' : DATE_FORMATTER.format(date);
}

export function PostFallback(): JSX.Element {
  const pathname = usePathname();
  const slug = extractSlugFromPath(pathname);
  const [state, setState] = useState<
    | { kind: 'loading' }
    | { kind: 'not-found' }
    | { kind: 'error'; message: string }
    | { kind: 'ok'; post: Post }
  >({ kind: 'loading' });

  useEffect(() => {
    // No real slug yet — either the page is still hydrating with the
    // build-time placeholder URL, or someone hit a malformed URL.
    // Stay in `loading` until usePathname() returns a real slug or
    // it's clear there isn't one.
    if (!slug) {
      setState({ kind: 'loading' });
      return;
    }

    let cancelled = false;
    apiClient
      .getPost(slug)
      .then((post) => {
        if (cancelled) return;
        setState({ kind: 'ok', post });
        document.title = post.title;
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiNotFoundError) {
          setState({ kind: 'not-found' });
          return;
        }
        setState({
          kind: 'error',
          message: err instanceof Error ? err.message : 'Failed to load post.',
        });
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (state.kind === 'loading') {
    return (
      <section className="mx-auto max-w-3xl px-4 py-12">
        <p className="text-sm text-slate-600 dark:text-slate-400">Loading post…</p>
      </section>
    );
  }

  if (state.kind === 'not-found') {
    return (
      <section className="mx-auto flex max-w-5xl flex-col items-start gap-4 px-4 py-24">
        <p className="text-sm font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
          404
        </p>
        <h1 className="text-3xl font-semibold">Post not found</h1>
        <p className="text-slate-600 dark:text-slate-400">
          No post exists at this URL. It may have been moved or unpublished.
        </p>
        <Link
          href="/blog/"
          className="mt-2 inline-flex min-h-[44px] items-center rounded-md border border-slate-300 px-4 py-2.5 text-sm font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
        >
          Back to all posts
        </Link>
      </section>
    );
  }

  if (state.kind === 'error') {
    return (
      <section className="mx-auto max-w-3xl px-4 py-12">
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.message}
        </p>
      </section>
    );
  }

  const { post } = state;
  const html = renderMarkdown(post.body);
  const formattedDate = formatPublishedAt(post.publishedAt);

  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      <header className="mb-8">
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
            {post.category}
          </span>
          {post.publishedAt ? (
            <time dateTime={post.publishedAt}>{formattedDate}</time>
          ) : null}
        </div>
        <h1 className="text-4xl font-semibold text-slate-900 dark:text-slate-50">
          {post.title}
        </h1>
      </header>

      <div
        className="prose prose-slate max-w-none dark:prose-invert"
        // Same trusted-input rationale as in app/blog/[slug]/page.tsx —
        // posts are authored through the password-gated admin and run
        // through DOMPurify in `renderMarkdown` before reaching this
        // sink.
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </article>
  );
}
