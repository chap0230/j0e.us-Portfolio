import Link from 'next/link';

import type { Post } from '../src/types/index';

/**
 * PostCard — summary tile for a published blog post.
 *
 * Renders the post's title (linked to its detail page), category tag,
 * formatted publication date, and 200-character excerpt. The component is
 * deliberately a Server Component (no `'use client'`) so it can be reused
 * inside both the homepage AI section and the blog feed without shipping
 * extra JavaScript to the browser.
 *
 * Accessibility & SEO:
 * - The semantic `<article>` wrapper satisfies Requirement 12.6.
 * - The publication date is wrapped in `<time dateTime={...}>` so assistive
 *   technologies and crawlers see the machine-readable ISO timestamp while
 *   sighted users see a friendly "Jan 15, 2024" form.
 *
 * Requirements: 8.2
 */

const DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
});

export interface PostCardProps {
  /**
   * Accept the full Post shape so callers don't need to project fields, but
   * only the summary fields below are rendered.
   */
  post: Pick<Post, 'title' | 'slug' | 'category' | 'publishedAt' | 'excerpt'>;
}

function formatPublishedAt(publishedAt: string | null): string {
  if (!publishedAt) {
    return '';
  }
  const date = new Date(publishedAt);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return DATE_FORMATTER.format(date);
}

export function PostCard({ post }: PostCardProps): JSX.Element {
  const { title, slug, category, publishedAt, excerpt } = post;
  const formattedDate = formatPublishedAt(publishedAt);

  return (
    <article className="rounded-lg border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700">
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600 dark:text-slate-400">
        <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
          {category}
        </span>
        {publishedAt ? (
          <time dateTime={publishedAt}>{formattedDate}</time>
        ) : null}
      </div>

      <h2 className="mb-2 text-xl font-semibold text-slate-900 dark:text-slate-50">
        <Link
          href={`/blog/${slug}`}
          className="inline-flex min-h-[44px] items-center hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
        >
          {title}
        </Link>
      </h2>

      <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        {excerpt}
      </p>
    </article>
  );
}
