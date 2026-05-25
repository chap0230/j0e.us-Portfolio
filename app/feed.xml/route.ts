/**
 * RSS 2.0 feed at `/feed.xml`.
 *
 * The site uses Next.js static export (`output: 'export'` in
 * `next.config.mjs`), so this Route Handler runs once at build time and
 * emits a fully-rendered `feed.xml` artifact under `out/`. The
 * `force-static` directive declares that intent explicitly so a future
 * change that introduces a dynamic API (e.g. `cookies()`, `headers()`)
 * fails the build rather than silently breaking the static export.
 *
 * At build time the handler walks every page of published posts via
 * `apiClient.getPosts(...)`. If the build-time API call fails (no API
 * deployed yet, network unreachable, etc.), the handler emits an empty
 * `<channel>` instead of crashing the build, so a site can be deployed
 * before the API is reachable and the feed will fill in on the next
 * build once the API responds.
 *
 * Requirements: 8.10
 */

import { NextResponse } from 'next/server';

import { apiClient } from '../../src/lib/api-client';
import { SITE_BRAND, SITE_URL } from '../../src/lib/site-config';
import type { Post } from '../../src/types/index';

export const dynamic = 'force-static';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * Site URL is owned by `src/lib/site-config.ts` (which reads
 * `NEXT_PUBLIC_SITE_URL` at build time).  Re-exporting via that module
 * keeps the deploy-workflow env-var contract in one place.
 */
const FEED_URL = `${SITE_URL}/feed.xml`;
const SITE_TITLE = SITE_BRAND.long;
const SITE_DESCRIPTION = SITE_BRAND.rssDescription;
const FEED_LANGUAGE = 'en-us';

/**
 * Page size used while paginating through every published post at build
 * time. Set to the maximum that the API allows (`MAX_LIMIT` in
 * `src/handlers/read.ts`) so the feed can be fetched in as few requests
 * as possible.
 */
const FETCH_PAGE_LIMIT = 100;

/**
 * Hard ceiling on the number of pages we will walk through. Acts as a
 * defensive upper bound so a misbehaving API that always reports
 * `totalPages > page` cannot turn a build into an infinite loop. With a
 * limit of 100 posts per page this still allows up to 10,000 published
 * posts in a single feed — well beyond any practical scale for a
 * personal portfolio.
 */
const MAX_PAGES = 100;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Escape a string for safe inclusion as XML character data or as the value
 * of a double-quoted XML attribute.
 *
 * `&` must be escaped first to avoid double-escaping the entity references
 * we emit afterwards.
 *
 * Note: the apostrophe is escaped as the numeric character reference
 * `&#39;` rather than the named entity `&apos;`. RSS 2.0 is XML 1.0, which
 * defines `&apos;`, but a long tail of legacy feed aggregators were
 * written against HTML 4 (where `&apos;` is not defined) and choke on it.
 * The numeric reference is universally understood.
 */
function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Convert an ISO 8601 timestamp to an RFC 822 date string suitable for the
 * `<pubDate>` and `<lastBuildDate>` elements of an RSS 2.0 feed. Falls back
 * to the current time if the input cannot be parsed.
 */
function toRfc822(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return new Date().toUTCString();
  }
  return date.toUTCString();
}

/**
 * Walk every page of published posts via the API client. Returns an empty
 * array on any error so the build can complete with an empty feed rather
 * than failing.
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
    // Build-time failure: emit an empty channel rather than crash the
    // static export. The next successful build will pick up posts again.
    return [];
  }
}

/**
 * Render a single `<item>` element for a given Post.
 */
function renderItem(post: Post): string {
  const link = `${SITE_URL}/blog/${post.slug}/`;
  const pubDate = post.publishedAt
    ? toRfc822(post.publishedAt)
    : toRfc822(post.updatedAt);

  return [
    '    <item>',
    `      <title>${escapeXml(post.title)}</title>`,
    `      <link>${escapeXml(link)}</link>`,
    `      <description>${escapeXml(post.excerpt)}</description>`,
    `      <pubDate>${pubDate}</pubDate>`,
    `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
    '    </item>',
  ].join('\n');
}

/**
 * Build the full RSS 2.0 XML document for the given list of posts.
 */
function renderFeed(posts: Post[]): string {
  const lastBuildDate = new Date().toUTCString();
  const items = posts.map(renderItem).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(SITE_TITLE)}</title>
    <link>${SITE_URL}</link>
    <description>${escapeXml(SITE_DESCRIPTION)}</description>
    <language>${FEED_LANGUAGE}</language>
    <lastBuildDate>${lastBuildDate}</lastBuildDate>
    <atom:link href="${FEED_URL}" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>`;
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

/**
 * `GET /feed.xml` — emits an RSS 2.0 document containing every published
 * post. Executed once per `next build`; the resulting bytes are written to
 * `out/feed.xml` and served as a static asset by S3 + CloudFront.
 */
export async function GET(): Promise<NextResponse> {
  const posts = await fetchAllPublishedPosts();
  const xml = renderFeed(posts);
  return new NextResponse(xml, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
    },
  });
}
