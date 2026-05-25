/**
 * Auto-generated `/sitemap.xml` for the public site.
 *
 * Includes every public, statically-known page plus a `<url>` entry for
 * each published Post and each Series. The site is statically exported
 * (`output: 'export'`), so this module runs once per `next build` and
 * Next.js writes the resulting sitemap into `out/sitemap.xml`.
 *
 * Freshness
 * ---------
 * The deploy workflow runs on three triggers (push to main, daily 06:17
 * UTC cron, admin-write `workflow_dispatch`), so the sitemap regenerates
 * within ~5 minutes of any content change and at least once every 24
 * hours regardless of activity.  No separate sitemap cron is needed.
 *
 * Robustness
 * ----------
 * If the build-time API call fails (no API deployed yet, network
 * unreachable, sandbox env without `NEXT_PUBLIC_API_BASE_URL`) the
 * sitemap still emits the static page entries so the site can be
 * deployed before the API is reachable.
 *
 * The `force-static` directive is set explicitly so a future change that
 * introduces a dynamic API call (e.g. `cookies()`, `headers()`) fails
 * the build rather than silently breaking the static export.
 *
 * Requirements: 12.3
 */

import type { MetadataRoute } from 'next';

import { apiClient } from '../src/lib/api-client';
import type { Post, Series } from '../src/types/index';

export const dynamic = 'force-static';

/**
 * Base URL used to render every `<loc>` entry. `NEXT_PUBLIC_SITE_URL` is
 * exposed by Next.js at build time so the same code emits the right URLs
 * for production and any preview deployments. Falls back to a placeholder
 * origin for local builds where the env var is not set.
 *
 * Any trailing slash is stripped so URL concatenation downstream
 * produces exactly one `/` between the base and the path.
 */
const SITE_URL = (
  process.env['NEXT_PUBLIC_SITE_URL'] ?? 'https://example.com'
).replace(/\/+$/, '');
const FETCH_PAGE_LIMIT = 100;
const MAX_PAGES = 100;

/**
 * Walk every page of published posts via the API client. Returns an
 * empty array on any error so the sitemap still gets written with the
 * static pages even when the API is unreachable at build time.
 */
async function fetchAllPublishedPosts(): Promise<Post[]> {
  try {
    const all: Post[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const result = await apiClient.getPosts({
        page,
        limit: FETCH_PAGE_LIMIT,
      });
      all.push(...result.items);
      if (
        result.items.length === 0 ||
        page >= result.pagination.totalPages
      ) {
        break;
      }
    }
    return all;
  } catch {
    return [];
  }
}

async function fetchAllSeries(): Promise<Series[]> {
  try {
    return await apiClient.getSeries();
  } catch {
    return [];
  }
}

/**
 * Default export consumed by Next.js to generate `sitemap.xml`. Returns
 * the union of static pages plus one entry per published post and per
 * series. Per Requirement 12.3 the sitemap covers all public pages and
 * intentionally omits any `/admin/*` routes.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const buildTime = new Date();
  const [posts, seriesList] = await Promise.all([
    fetchAllPublishedPosts(),
    fetchAllSeries(),
  ]);

  // `priority` and `changeFrequency` are advisory only — Google publicly
  // states it ignores both — but other crawlers (Bing, Yandex) still
  // factor them in.  Homepage is 1.0; high-traffic listing pages 0.8;
  // long-tail content 0.6.
  const staticEntries: MetadataRoute.Sitemap = [
    {
      url: `${SITE_URL}/`,
      lastModified: buildTime,
      changeFrequency: 'weekly',
      priority: 1.0,
    },
    {
      url: `${SITE_URL}/about/`,
      lastModified: buildTime,
      changeFrequency: 'monthly',
      priority: 0.7,
    },
    {
      url: `${SITE_URL}/blog/`,
      lastModified: buildTime,
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    {
      url: `${SITE_URL}/series/`,
      lastModified: buildTime,
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    {
      url: `${SITE_URL}/resume/`,
      lastModified: buildTime,
      changeFrequency: 'monthly',
      priority: 0.7,
    },
  ];

  const postEntries: MetadataRoute.Sitemap = posts.map((post) => ({
    url: `${SITE_URL}/blog/${post.slug}/`,
    // The post's `updatedAt` is the canonical signal of when the page
    // last changed and is what crawlers should use to decide whether to
    // re-fetch. `publishedAt` may be older than the most recent edit.
    lastModified: new Date(post.updatedAt),
    changeFrequency: 'monthly',
    priority: 0.6,
  }));

  const seriesEntries: MetadataRoute.Sitemap = seriesList.map((series) => ({
    url: `${SITE_URL}/series/${series.slug}/`,
    lastModified: new Date(series.updatedAt),
    changeFrequency: 'weekly',
    priority: 0.6,
  }));

  return [...staticEntries, ...postEntries, ...seriesEntries];
}
