import type { Metadata } from 'next';
import Link from 'next/link';

import { PostFallback } from '../../../components/post-fallback';
import { JsonLd } from '../../../components/seo/json-ld';
import {
  buildBlogPostingJsonLd,
  buildBreadcrumbJsonLd,
} from '../../../components/seo/schemas';
import { ApiNotFoundError, apiClient } from '../../../src/lib/api-client';
import { renderMarkdown } from '../../../src/lib/markdown';
import { isPostSsgEligible } from '../../../src/lib/post-ssg-eligibility';
import type { Post, SeriesWithPosts } from '../../../src/types/index';

/**
 * Post detail page (`/blog/[slug]`).
 *
 * Hybrid SSG model
 * ----------------
 * Only posts that pass `isPostSsgEligible` get statically pre-rendered
 * at build time.  The eligibility rule is "post is published AND
 * (`ssgEnabled === true` OR (`ssgEnabled` unset AND
 * `updatedAt` is older than 24 hours))".  Posts that aren't eligible
 * are deliberately omitted from `generateStaticParams`, so the static
 * export emits no file for their slug.  At runtime, CloudFront 403s
 * on the missing S3 object and `errorResponses` maps the failure to
 * `/404.html`, which is a smart fallback that mounts `PostFallback`
 * — same renderer as below, but client-side, fetching the post via
 * the API.
 *
 * Net effect:
 *   - Brand-new post (or one edited in the last 24h) — visible
 *     immediately via the dynamic client-side path; HTTP 404 status
 *     until SSG'd, so social-card crawlers fall back to the site's
 *     generic OG tags but Google still indexes the rendered content.
 *   - 24h+ old or admin-toggled "force SSG" — full SSG with HTTP
 *     200, per-post OG tags, instant first paint.
 *   - Admin-toggled "force dynamic" — never SSG'd regardless of age
 *     (useful for posts the author is iterating on).
 *
 * Builds happen on every admin write (via the auto-rebuild trigger)
 * and once daily via the GitHub Actions schedule, so a post crosses
 * the 24h boundary into SSG within a day of going dormant.
 *
 * Requirements: 8.3, 8.8, 8.9, 12.1, 12.2, 12.5
 */

const SITE_ORIGIN: string =
  process.env['NEXT_PUBLIC_SITE_URL'] ?? 'https://example.com';

const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/og-default.png`;

/**
 * Sentinel slug used when the Content API is unreachable at build
 * time — keeps `generateStaticParams` from returning an empty array
 * (which Next.js rejects under `output: 'export'`).  The page below
 * renders a graceful client-side fallback for this slug; visitors
 * never actually request it.
 */
const OFFLINE_PLACEHOLDER_SLUG = '__offline_placeholder';

export const dynamicParams = false;

const DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

interface PostDetailPageProps {
  // Next.js 15 made dynamic-route `params` async — the runtime now
  // hands us a Promise so it can defer route resolution.  Both the
  // page component and `generateMetadata` await it below.
  params: Promise<{ slug: string }>;
}

// ---------------------------------------------------------------------------
// generateStaticParams — enumerate SSG-eligible slugs only
// ---------------------------------------------------------------------------

export async function generateStaticParams(): Promise<Array<{ slug: string }>> {
  const PAGE_LIMIT = 100;
  const MAX_PAGES = 100;
  try {
    const eligibleSlugs: string[] = [];
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const result = await apiClient.getPosts({ page, limit: PAGE_LIMIT });
      for (const post of result.items) {
        if (post.slug && isPostSsgEligible(post)) {
          eligibleSlugs.push(post.slug);
        }
      }
      if (page >= result.pagination.totalPages) break;
    }
    if (eligibleSlugs.length === 0) {
      return [{ slug: OFFLINE_PLACEHOLDER_SLUG }];
    }
    return eligibleSlugs.map((slug) => ({ slug }));
  } catch {
    return [{ slug: OFFLINE_PLACEHOLDER_SLUG }];
  }
}

// ---------------------------------------------------------------------------
// generateMetadata — per-post head metadata (only used for SSG'd slugs)
// ---------------------------------------------------------------------------

export async function generateMetadata({
  params,
}: PostDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  if (slug === OFFLINE_PLACEHOLDER_SLUG) {
    return {
      title: 'Post not found',
      description: 'The post you are looking for could not be found.',
    };
  }

  let post: Post;
  try {
    post = await apiClient.getPost(slug);
  } catch {
    return {
      title: 'Post not found',
      description: 'The post you are looking for could not be found.',
    };
  }

  const url = `${SITE_ORIGIN}/blog/${post.slug}`;
  const ogImage = post.featuredImageUrl ?? DEFAULT_OG_IMAGE;
  const description = post.excerpt;

  return {
    title: post.title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: 'article',
      title: post.title,
      description,
      url,
      images: [{ url: ogImage }],
    },
  };
}

// ---------------------------------------------------------------------------
// Page — render the post body
// ---------------------------------------------------------------------------

export default async function PostDetailPage({
  params,
}: PostDetailPageProps): Promise<JSX.Element> {
  const { slug } = await params;
  if (slug === OFFLINE_PLACEHOLDER_SLUG) {
    // Build couldn't reach the API.  Render the same client-side
    // PostFallback the 404 path uses — it'll resolve the slug from
    // the browser URL and fetch the post live.
    return <PostFallback />;
  }

  let post: Post;
  try {
    post = await apiClient.getPost(slug);
  } catch (err) {
    if (err instanceof ApiNotFoundError) {
      // A post deleted between `generateStaticParams` and this render.
      // Fall back to the client-side renderer for a graceful empty.
      return <PostFallback />;
    }
    throw err;
  }

  let seriesData: SeriesWithPosts | null = null;
  if (post.seriesSlug) {
    try {
      seriesData = await apiClient.getSeriesBySlug(post.seriesSlug);
    } catch {
      // non-fatal — post renders without series nav if the fetch fails
    }
  }

  const html = renderMarkdown(post.body);
  const formattedDate = formatPublishedAt(post.publishedAt);

  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      <JsonLd
        data={[
          buildBlogPostingJsonLd(post),
          buildBreadcrumbJsonLd([
            { name: 'Home', path: '/' },
            { name: 'Blog', path: '/blog/' },
            { name: post.title, path: `/blog/${post.slug}/` },
          ]),
        ]}
      />
      {seriesData && (
        <SeriesNavBanner series={seriesData} currentPostId={post.id} />
      )}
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
        // Trusted authored markdown — sanitized in `renderMarkdown`.
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </article>
  );
}

function formatPublishedAt(publishedAt: string | null): string {
  if (!publishedAt) return '';
  const date = new Date(publishedAt);
  if (Number.isNaN(date.getTime())) return '';
  return DATE_FORMATTER.format(date);
}

// ---------------------------------------------------------------------------
// SeriesNavBanner — "Part N of M · Series title" + prev/next links
// ---------------------------------------------------------------------------

function sortBySeriesOrder(a: Post, b: Post): number {
  const aOrder = a.seriesOrder ?? Number.MAX_SAFE_INTEGER;
  const bOrder = b.seriesOrder ?? Number.MAX_SAFE_INTEGER;
  if (aOrder !== bOrder) return aOrder - bOrder;
  const aDate = a.publishedAt ?? a.createdAt;
  const bDate = b.publishedAt ?? b.createdAt;
  return aDate < bDate ? -1 : aDate > bDate ? 1 : 0;
}

function SeriesNavBanner({
  series,
  currentPostId,
}: {
  series: SeriesWithPosts;
  currentPostId: string;
}): JSX.Element | null {
  const sorted = [...series.posts].sort(sortBySeriesOrder);
  const index = sorted.findIndex((p) => p.id === currentPostId);
  if (index === -1) return null;

  const total = sorted.length;
  const partNumber = index + 1;
  const prev = index > 0 ? sorted[index - 1] : null;
  const next = index < total - 1 ? sorted[index + 1] : null;

  return (
    <nav
      aria-label="Series navigation"
      className="mb-8 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-800/50"
    >
      <div className="flex flex-wrap items-center justify-between gap-y-2">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Series
          </p>
          <Link
            href={`/series/${series.series.slug}`}
            className="truncate text-sm font-semibold text-slate-900 hover:underline dark:text-slate-50"
          >
            {series.series.title}
          </Link>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Part {partNumber} of {total}
          </p>
        </div>
        <div className="flex items-center gap-3 text-sm">
          {prev ? (
            <Link
              href={`/blog/${prev.slug}`}
              className="flex items-center gap-1 text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              title={prev.title}
            >
              ← <span className="hidden sm:inline">Previous</span>
            </Link>
          ) : (
            <span
              className="flex items-center gap-1 text-slate-300 dark:text-slate-600"
              aria-hidden
            >
              ←
            </span>
          )}
          <span className="text-slate-300 dark:text-slate-600" aria-hidden>
            |
          </span>
          {next ? (
            <Link
              href={`/blog/${next.slug}`}
              className="flex items-center gap-1 text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              title={next.title}
            >
              <span className="hidden sm:inline">Next</span> →
            </Link>
          ) : (
            <span
              className="flex items-center gap-1 text-slate-300 dark:text-slate-600"
              aria-hidden
            >
              →
            </span>
          )}
        </div>
      </div>
    </nav>
  );
}
