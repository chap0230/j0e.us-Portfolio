import type { Metadata } from 'next';
import Link from 'next/link';

import { SeriesFallback } from '../../../components/series-fallback';
import { JsonLd } from '../../../components/seo/json-ld';
import { buildBreadcrumbJsonLd } from '../../../components/seo/schemas';
import { ApiNotFoundError, apiClient } from '../../../src/lib/api-client';
import { SITE_OWNER, SITE_URL } from '../../../src/lib/site-config';
import type {
  Post,
  Series,
  SeriesWithPosts,
} from '../../../src/types/index';

/**
 * Series detail page (`/series/[slug]`).
 *
 * Fully statically rendered — every published series gets its own HTML
 * file at build time with per-series `<meta og:*>` + JSON-LD.  When
 * the API is unreachable at build (sandbox env without
 * `NEXT_PUBLIC_API_BASE_URL`) we fall back to a single
 * `__offline_placeholder` slug whose page mounts the client-side
 * `SeriesFallback` so the build still emits something deployable.
 *
 * Series that were created in the admin between deploys will return
 * the static 404 page until the next CI build catches up — the
 * auto-rebuild trigger on admin writes keeps that window to ~5 min.
 *
 * Requirements: 8.3, 8.8, 12.1, 12.2, 12.5
 */

const OFFLINE_PLACEHOLDER_SLUG = '__offline_placeholder';
const DEFAULT_OG_IMAGE = `${SITE_URL}/og-default.png`;

export const dynamicParams = false;

interface SeriesDetailPageProps {
  // Next.js 15 made dynamic-route `params` async — see the matching
  // change in `app/blog/[slug]/page.tsx` for the rationale.
  params: Promise<{ slug: string }>;
}

// ---------------------------------------------------------------------------
// generateStaticParams — enumerate every series slug
// ---------------------------------------------------------------------------

export async function generateStaticParams(): Promise<Array<{ slug: string }>> {
  try {
    const seriesList = await apiClient.getSeries();
    if (seriesList.length === 0) {
      return [{ slug: OFFLINE_PLACEHOLDER_SLUG }];
    }
    return seriesList.map((s) => ({ slug: s.slug }));
  } catch {
    return [{ slug: OFFLINE_PLACEHOLDER_SLUG }];
  }
}

// ---------------------------------------------------------------------------
// generateMetadata — per-series head metadata
// ---------------------------------------------------------------------------

export async function generateMetadata({
  params,
}: SeriesDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  if (slug === OFFLINE_PLACEHOLDER_SLUG) {
    return {
      title: 'Series',
      description: 'The series you are looking for could not be found.',
    };
  }

  let data: SeriesWithPosts;
  try {
    data = await apiClient.getSeriesBySlug(slug);
  } catch {
    return {
      title: 'Series not found',
      description: 'The series you are looking for could not be found.',
    };
  }

  const { series } = data;
  const url = `${SITE_URL}/series/${series.slug}/`;
  const description = truncateForMeta(series.description);

  return {
    title: series.title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: 'website',
      title: series.title,
      description,
      url,
      images: [{ url: series.coverImageUrl ?? DEFAULT_OG_IMAGE }],
    },
    twitter: {
      title: series.title,
      description,
      images: [series.coverImageUrl ?? DEFAULT_OG_IMAGE],
    },
  };
}

// ---------------------------------------------------------------------------
// Page — render the series body
// ---------------------------------------------------------------------------

export default async function SeriesDetailPage({
  params,
}: SeriesDetailPageProps): Promise<JSX.Element> {
  const { slug } = await params;
  if (slug === OFFLINE_PLACEHOLDER_SLUG) {
    // Build couldn't reach the API.  Mount the client-side fallback so
    // a visitor still sees something useful.
    return <SeriesFallback />;
  }

  let data: SeriesWithPosts;
  try {
    data = await apiClient.getSeriesBySlug(slug);
  } catch (err) {
    if (err instanceof ApiNotFoundError) {
      // A series deleted between `generateStaticParams` and this render.
      // Fall back to the client-side renderer for a graceful empty.
      return <SeriesFallback />;
    }
    throw err;
  }

  const { series, posts } = data;

  return (
    <article className="mx-auto max-w-4xl px-4 py-12">
      <JsonLd
        data={[
          buildSeriesJsonLd(series, posts),
          buildBreadcrumbJsonLd([
            { name: 'Home', path: '/' },
            { name: 'Series', path: '/series/' },
            { name: series.title, path: `/series/${series.slug}/` },
          ]),
        ]}
      />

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

      <p className="mt-4 max-w-2xl text-slate-600 dark:text-slate-400">
        {series.description}
      </p>

      <p className="mt-2 text-sm text-slate-500 dark:text-slate-500">
        {posts.length} {posts.length === 1 ? 'post' : 'posts'}
      </p>

      {posts.length === 0 ? (
        <p className="mt-10 text-slate-500 dark:text-slate-400">
          No posts published yet.
        </p>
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

function truncateForMeta(text: string, max = 200): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Build a `CreativeWorkSeries` schema for the series itself, including
 * each member post as an `itemListElement`.  Surfaces a "series of N
 * posts" block in Google's rich results.
 */
function buildSeriesJsonLd(series: Series, posts: Post[]): object {
  const url = `${SITE_URL}/series/${series.slug}/`;
  return {
    '@context': 'https://schema.org',
    '@type': 'CreativeWorkSeries',
    name: series.title,
    description: series.description,
    url,
    ...(series.coverImageUrl ? { image: series.coverImageUrl } : {}),
    author: {
      '@type': 'Person',
      name: SITE_OWNER.name,
      url: SITE_URL,
    },
    publisher: {
      '@type': 'Person',
      name: SITE_OWNER.name,
      url: SITE_URL,
    },
    inLanguage: 'en-US',
    hasPart: posts.map((p, idx) => ({
      '@type': 'BlogPosting',
      position: idx + 1,
      name: p.title,
      url: `${SITE_URL}/blog/${p.slug}/`,
      datePublished: p.publishedAt ?? p.createdAt,
    })),
  };
}

function SeriesPostRow({
  post,
  partNumber,
}: {
  post: Post;
  partNumber: number;
}): JSX.Element {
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
          <p className="mt-1 line-clamp-2 text-sm text-slate-500 dark:text-slate-400">
            {post.excerpt}
          </p>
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

