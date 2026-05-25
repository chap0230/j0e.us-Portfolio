/**
 * Auto-generated `/robots.txt` for the public site.
 *
 * Allows crawling of every public page and disallows the Admin UI path
 * (`/admin`) per Requirement 12.4. Also points crawlers at the sitemap so
 * search engines pick up new posts without a manual submission.
 *
 * The site is statically exported (`output: 'export'`), so this module runs
 * once per `next build` and Next.js writes the result into `out/robots.txt`.
 * The `force-static` directive declares that intent explicitly so future
 * changes that introduce a dynamic API fail the build rather than silently
 * breaking the static export.
 *
 * Requirements: 12.4
 */

import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

/**
 * Base URL used to render the sitemap reference. `NEXT_PUBLIC_SITE_URL` is
 * exposed by Next.js at build time so the same code emits the right URL
 * for production and any preview deployments. Falls back to a placeholder
 * origin for local builds where the env var is not set.
 */
const SITE_URL = (
  process.env['NEXT_PUBLIC_SITE_URL'] ?? 'https://example.com'
).replace(/\/+$/, '');
const SITEMAP_URL = `${SITE_URL}/sitemap.xml`;

/**
 * Default export consumed by Next.js to generate `robots.txt`.
 *
 * The `disallow` list explicitly enumerates both `/admin` (the Admin UI
 * landing page) and `/admin/*` (every nested admin route) so crawlers
 * that normalize a single path entry differently still pick up the full
 * exclusion.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/admin', '/admin/*'],
      },
    ],
    sitemap: SITEMAP_URL,
  };
}
