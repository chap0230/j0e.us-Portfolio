'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { PostCard } from '../../components/post-card';
import { ApiError, apiClient } from '../../src/lib/api-client';
import type {
  PaginatedResponse,
  Post,
  PostCategory,
} from '../../src/types/index';

/**
 * Blog Feed page client body.
 *
 * Performs the runtime work that requires browser APIs: reads `?category=`
 * and `?page=` query params, fetches the published posts page from the
 * Content API, and renders the list with category filter + pagination
 * controls. This module is split out from `app/blog/page.tsx` because the
 * page-level `metadata` export must live in a Server Component module —
 * a `'use client'` directive at the top of the page would prevent the
 * Next.js metadata API from picking up the export.
 *
 * Design notes:
 * - The site is exported statically (`output: 'export'`), so this body
 *   must be a Client Component to read query params at runtime in the
 *   browser.
 * - Next.js 14 requires `useSearchParams()` to be wrapped in a `<Suspense>`
 *   boundary; that wrapping happens in `app/blog/page.tsx`.
 * - When the API clamps an out-of-range page back to the last available
 *   page (Requirement 8.6), the URL is rewritten to match via
 *   `router.replace` so shareable links and pagination links stay
 *   consistent.
 *
 * Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.10
 */

// ---------------------------------------------------------------------------
// Constants & helpers
// ---------------------------------------------------------------------------

const PAGE_LIMIT = 10;

const VALID_CATEGORIES: readonly PostCategory[] = [
  'AI',
  'Cloud',
  'Projects',
  'General',
];

const VALID_CATEGORY_SET: ReadonlySet<PostCategory> = new Set<PostCategory>(
  VALID_CATEGORIES,
);

interface FilterOption {
  value: PostCategory | 'all';
  label: string;
}

const FILTER_OPTIONS: readonly FilterOption[] = [
  { value: 'all', label: 'All' },
  ...VALID_CATEGORIES.map<FilterOption>((c) => ({ value: c, label: c })),
];

/**
 * Parse a `?page=` value into a positive integer. Falls back to 1 for missing,
 * empty, non-numeric, or non-positive values so the UI never renders a
 * negative or zero page.
 */
function parsePageParam(raw: string | null): number {
  if (raw === null || raw === '') return 1;
  if (!/^[0-9]+$/.test(raw)) return 1;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

/**
 * Parse a `?category=` value into a {@link PostCategory}, or `undefined` when
 * the value is missing or not one of the known categories. The "all" sentinel
 * also collapses to `undefined` so it does not propagate to the API call.
 */
function parseCategoryParam(raw: string | null): PostCategory | undefined {
  if (!raw) return undefined;
  return VALID_CATEGORY_SET.has(raw as PostCategory)
    ? (raw as PostCategory)
    : undefined;
}

/**
 * Build the canonical Feed URL for a given category + page combination. Page
 * 1 and the "all" filter are encoded as the absence of their query params so
 * URLs stay clean.
 */
function buildHref(
  category: PostCategory | undefined,
  page: number,
): string {
  const search = new URLSearchParams();
  if (category) search.set('category', category);
  if (page > 1) search.set('page', String(page));
  const qs = search.toString();
  return qs === '' ? '/blog' : `/blog?${qs}`;
}

// ---------------------------------------------------------------------------
// FeedContent — performs the client-side fetch and renders the list
// ---------------------------------------------------------------------------

export default function FeedContent(): JSX.Element {
  const router = useRouter();
  const searchParams = useSearchParams();
  const category = parseCategoryParam(searchParams.get('category'));
  const requestedPage = parsePageParam(searchParams.get('page'));

  const [data, setData] = useState<PaginatedResponse<Post> | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    apiClient
      .getPosts({ category, page: requestedPage, limit: PAGE_LIMIT })
      .then((result) => {
        if (cancelled) return;
        setData(result);

        // Requirement 8.6: when the requested page exceeds the total number
        // of pages, the API clamps to the last available page. Mirror that
        // back into the URL so the user's address bar and any subsequent
        // bookmarks/links match what is actually rendered.
        if (
          result.pagination.totalPages > 0 &&
          result.pagination.page !== requestedPage
        ) {
          router.replace(buildHref(category, result.pagination.page), {
            scroll: false,
          });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setData(null);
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
  }, [category, requestedPage, router]);

  return (
    <section className="mx-auto max-w-5xl px-4 py-12">
      <FeedHeader />
      <CategoryFilter selected={category} />
      <FeedBody
        data={data}
        loading={loading}
        error={error}
        category={category}
      />
    </section>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function FeedHeader(): JSX.Element {
  return (
    <header className="mb-8 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-3xl font-semibold text-slate-900 dark:text-slate-50">
          Blog
        </h1>
        <p className="mt-1 text-slate-600 dark:text-slate-400">
          Notes on cloud architecture, AI, and distributed systems.
        </p>
      </div>
      {/*
        Requirement 8.10: page header includes an RSS feed link pointing to
        `/feed.xml`. We use a plain `<a>` (not `<Link>`) because the feed is
        served as XML and lives outside the App Router's HTML pages — the
        browser should make a fresh request rather than client-side route.
      */}
      <a
        href="/feed.xml"
        type="application/rss+xml"
        aria-label="RSS feed"
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-slate-300 px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
      >
        <RssIcon aria-hidden="true" />
        RSS
      </a>
    </header>
  );
}

function CategoryFilter({
  selected,
}: {
  selected: PostCategory | undefined;
}): JSX.Element {
  return (
    <div
      role="group"
      aria-label="Filter posts by category"
      className="mb-6 flex flex-wrap gap-2"
    >
      {FILTER_OPTIONS.map((option) => {
        // Narrow by comparing on the discriminant `value` directly so TS
        // carries the resulting type into `target`.
        const target: PostCategory | undefined =
          option.value === 'all' ? undefined : option.value;
        const active = target === selected;
        return (
          <Link
            key={option.value}
            href={buildHref(target, 1)}
            aria-pressed={active}
            scroll={false}
            className={[
              'inline-flex min-h-[44px] items-center rounded-full border px-4 py-2.5 text-sm transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
              active
                ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                : 'border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800',
            ].join(' ')}
          >
            {option.label}
          </Link>
        );
      })}
    </div>
  );
}

function FeedBody({
  data,
  loading,
  error,
  category,
}: {
  data: PaginatedResponse<Post> | null;
  loading: boolean;
  error: string | null;
  category: PostCategory | undefined;
}): JSX.Element {
  if (error) {
    return (
      <p
        role="alert"
        className="text-slate-600 dark:text-slate-400"
      >
        {error}
      </p>
    );
  }

  if (loading && !data) {
    return (
      <p className="text-slate-600 dark:text-slate-400">Loading posts…</p>
    );
  }

  if (!data) {
    // Should be unreachable in practice — defensive guard.
    return <p className="text-slate-600 dark:text-slate-400">No data.</p>;
  }

  if (data.items.length === 0) {
    // Requirements 8.4 and 8.7: distinct messages depending on whether the
    // empty state stems from a category filter or from the Feed being
    // genuinely empty.
    return (
      <p className="text-slate-600 dark:text-slate-400">
        {category
          ? `No posts available for the ${category} category yet.`
          : 'Content coming soon.'}
      </p>
    );
  }

  return (
    <>
      <ul className="grid gap-4">
        {data.items.map((post) => (
          <li key={post.id}>
            <PostCard post={post} />
          </li>
        ))}
      </ul>
      {data.pagination.totalPages > 1 ? (
        <PaginationControls
          page={data.pagination.page}
          totalPages={data.pagination.totalPages}
          category={category}
        />
      ) : null}
    </>
  );
}

function PaginationControls({
  page,
  totalPages,
  category,
}: {
  page: number;
  totalPages: number;
  category: PostCategory | undefined;
}): JSX.Element {
  const isFirst = page <= 1;
  const isLast = page >= totalPages;

  const baseLinkClasses =
    'inline-flex min-h-[44px] items-center rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800';
  const disabledClasses =
    'inline-flex min-h-[44px] cursor-not-allowed items-center rounded-md border border-slate-200 px-4 py-2 text-sm font-medium text-slate-400 dark:border-slate-800 dark:text-slate-600';

  return (
    <nav
      aria-label="Pagination"
      className="mt-8 flex items-center justify-between gap-4"
    >
      {isFirst ? (
        <span aria-disabled="true" className={disabledClasses}>
          ← Previous
        </span>
      ) : (
        <Link
          href={buildHref(category, page - 1)}
          rel="prev"
          className={baseLinkClasses}
        >
          ← Previous
        </Link>
      )}

      <span
        aria-live="polite"
        className="text-sm text-slate-600 dark:text-slate-400"
      >
        Page {page} of {totalPages}
      </span>

      {isLast ? (
        <span aria-disabled="true" className={disabledClasses}>
          Next →
        </span>
      ) : (
        <Link
          href={buildHref(category, page + 1)}
          rel="next"
          className={baseLinkClasses}
        >
          Next →
        </Link>
      )}
    </nav>
  );
}

function RssIcon(
  props: React.SVGProps<SVGSVGElement>,
): JSX.Element {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M4 11a9 9 0 0 1 9 9" />
      <path d="M4 4a16 16 0 0 1 16 16" />
      <circle cx="5" cy="19" r="1" />
    </svg>
  );
}
