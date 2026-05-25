/**
 * Builders for schema.org JSON-LD blocks rendered by the public site.
 *
 * Kept in plain TS (no React) so server pages and client pages can
 * share the same builders — `<JsonLd>` in `./json-ld.tsx` is the only
 * piece that needs to live in a `.tsx` file.
 *
 * Reference: https://schema.org/docs/schemas.html.  Google's structured
 * data validator (https://search.google.com/test/rich-results) is the
 * authoritative spot-check.
 */

import {
  SITE_BRAND,
  SITE_OWNER,
  SITE_PROFILES,
  SITE_URL,
} from '../../src/lib/site-config';
import type { Post } from '../../src/types/index';

/** Absolute URL helper — joins SITE_URL with a relative path. */
function abs(path: string): string {
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  return `${SITE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

/**
 * Build a `Person` schema for the site owner.  Renders on the homepage
 * to give Google the inputs it needs for the knowledge-panel sidebar
 * (name, role, photo, sameAs links to GitHub / LinkedIn).
 */
export function buildPersonJsonLd(args?: {
  /** Optional URL to the owner's hero portrait — appears in the knowledge panel. */
  imageUrl?: string | null;
}): object {
  const sameAs: string[] = [
    SITE_PROFILES.github,
    SITE_PROFILES.linkedin,
  ].filter((url) => typeof url === 'string' && url.length > 0);
  return {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: SITE_OWNER.name,
    jobTitle: SITE_OWNER.role,
    description: SITE_BRAND.description,
    url: SITE_URL,
    ...(args?.imageUrl ? { image: abs(args.imageUrl) } : {}),
    ...(sameAs.length > 0 ? { sameAs } : {}),
  };
}

/**
 * Build a `WebSite` schema with a `SearchAction` so Google may render a
 * sitelinks search box for queries that match the site.  Even when the
 * site has no real search endpoint, declaring the site identity here
 * helps disambiguate it from look-alike domains.
 */
export function buildWebSiteJsonLd(): object {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    url: SITE_URL,
    name: SITE_BRAND.short,
    description: SITE_BRAND.description,
    publisher: {
      '@type': 'Person',
      name: SITE_OWNER.name,
      url: SITE_URL,
    },
  };
}

/**
 * Build a `BlogPosting` schema for an individual blog post.  Renders
 * inside `app/blog/[slug]/page.tsx` and feeds Google's article-snippet
 * rich result (headline image + byline + publish date in the search
 * listing).
 *
 * Only renders for SSG-eligible posts — fresh posts (< 24 h) fall
 * through to the client-side fallback and never reach this code path.
 */
export function buildBlogPostingJsonLd(post: Post): object {
  const url = abs(`/blog/${post.slug}/`);
  const image = post.featuredImageUrl ?? abs('/og-default.png');
  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    headline: post.title,
    description: post.excerpt,
    image,
    datePublished: post.publishedAt ?? post.createdAt,
    dateModified: post.updatedAt,
    url,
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
    keywords: [post.category],
  };
}

/**
 * Build a `BreadcrumbList` schema for nested pages (blog post inside
 * its parent blog index, etc.).  Surfaces the breadcrumb trail in
 * Google's search-result listing — useful for orienting visitors
 * before they click through.
 */
export function buildBreadcrumbJsonLd(
  items: Array<{ name: string; path: string }>,
): object {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: abs(item.path),
    })),
  };
}
