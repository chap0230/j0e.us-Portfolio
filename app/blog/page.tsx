import type { Metadata } from 'next';
import { Suspense } from 'react';

import { SITE_BRAND } from '../../src/lib/site-config';
import FeedContent from './feed-content';

/**
 * Blog Feed page (`/blog`).  See `src/lib/site-config.ts` for the
 * description string a fork would change.
 *
 * Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.10, 12.1, 12.2
 */

export const metadata: Metadata = {
  title: 'Blog',
  description: SITE_BRAND.blogDescription,
};

export default function BlogPage(): JSX.Element {
  return (
    <Suspense fallback={<FeedFallback />}>
      <FeedContent />
    </Suspense>
  );
}

function FeedFallback(): JSX.Element {
  return (
    <section className="mx-auto max-w-5xl px-4 py-12">
      <h1 className="text-3xl font-semibold text-slate-900 dark:text-slate-50">
        Blog
      </h1>
      <p className="mt-4 text-slate-600 dark:text-slate-400">
        Loading posts…
      </p>
    </section>
  );
}
