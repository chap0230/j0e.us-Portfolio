'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { PostFallback } from './post-fallback';

/**
 * Smart 404 page mounted by `app/not-found.tsx`.
 *
 * Blog posts use a hybrid SSG model — eligible slugs (published 24h+
 * with no `ssgEnabled === false` override) get pre-rendered static
 * HTML and serve directly with HTTP 200.  Fresh or opt-out posts
 * have no static file; CloudFront 403s the missing S3 object and
 * maps it to /404.html, i.e. this component.  When the failing URL
 * is shaped like a blog post (`/blog/<slug>/`), `PostFallback`
 * reads the slug from `usePathname()` and fetches the post live so
 * the visitor still sees the right content (HTTP status stays 404,
 * so social-card crawlers fall back to the generic site OG tags
 * until the next build promotes the slug to SSG).
 *
 * Series are always-dynamic right now (routed through the
 * `/series/__placeholder/` static export by the CloudFront URL
 * rewriter), so series URLs never reach this 404 page — no
 * dispatch needed for them.
 */

const BLOG_PREFIX = '/blog/';
const SLUG_PATTERN = /^[a-z0-9-]+$/;
const RESERVED_SLUGS = new Set(['__placeholder', '__offline_placeholder']);

function looksLikeBlogPostUrl(pathname: string | null): boolean {
  if (!pathname) return false;
  if (!pathname.startsWith(BLOG_PREFIX)) return false;
  let rest = pathname.slice(BLOG_PREFIX.length);
  if (rest.endsWith('/')) rest = rest.slice(0, -1);
  if (rest.length === 0 || rest.includes('/')) return false;
  if (RESERVED_SLUGS.has(rest)) return false;
  return SLUG_PATTERN.test(rest);
}

export function NotFoundRouter(): JSX.Element {
  const pathname = usePathname();

  if (looksLikeBlogPostUrl(pathname)) {
    return <PostFallback />;
  }

  return (
    <section className="mx-auto flex max-w-5xl flex-col items-start gap-4 px-4 py-24">
      <p className="text-sm font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
        404
      </p>
      <h1 className="text-3xl font-semibold">Page not found</h1>
      <p className="text-slate-600 dark:text-slate-400">
        The page you&apos;re looking for doesn&apos;t exist or may have been moved.
      </p>
      <Link
        href="/"
        className="mt-2 inline-flex min-h-[44px] items-center rounded-md border border-slate-300 px-4 py-2.5 text-sm font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
      >
        Back to home
      </Link>
    </section>
  );
}
