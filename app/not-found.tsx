import type { Metadata } from 'next';

import { NotFoundRouter } from '../components/not-found-router';

/**
 * Custom 404 page rendered when the App Router cannot resolve a route
 * or when a server component calls `notFound()` (e.g. an unknown post
 * slug at build time).
 *
 * For paths that match `/blog/<slug>/` or `/series/<slug>/`, the
 * `NotFoundRouter` client component fetches and renders the entity
 * from the Content API instead — that's how newly-created posts and
 * series work between deploys, while the next CI build is still
 * the canonical way to get them indexed by search engines.  Other
 * paths fall through to the default "Page not found" view.
 *
 * Requirements: 8.9, 12.1
 */

export const metadata: Metadata = {
  title: 'Page not found',
  description: "The page you're looking for doesn't exist or may have been moved.",
};

export default function NotFound(): JSX.Element {
  return <NotFoundRouter />;
}
