'use client';

import Script from 'next/script';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Google Analytics 4 (gtag.js) loader for the public site.
 *
 * Mounted once in [app/layout.tsx](../../app/layout.tsx) so every public
 * page picks it up automatically.  Admin routes (`/admin/*`) are
 * intentionally excluded — the site owner is the only admin user, and
 * pageviews from the editor would otherwise inflate the visitor count
 * and leak admin URL paths into GA reports.
 *
 * Exclusion is defended twice:
 *   1. The Script tags are simply not rendered when `usePathname()`
 *      starts with `/admin`.  This is the primary defense on initial
 *      load of an admin URL.
 *   2. `window['ga-disable-<id>']` is toggled on every navigation
 *      change.  GA4's enhanced-measurement feature listens for
 *      history-API changes and would otherwise auto-fire a pageview
 *      when the visitor SPA-navigates from a public page into
 *      `/admin/*` without a full page load.
 *
 * Dev-mode (`NODE_ENV !== 'production'`) is also a no-op so local
 * `npm run dev` sessions don't pollute the GA stats.
 *
 * Uses the Next.js `<Script>` component with `afterInteractive` so the
 * tag loads early but doesn't block FCP/LCP.  GA4 itself doesn't
 * require a specific position — what matters is that it loads on the
 * page.
 */

const GA_MEASUREMENT_ID = 'G-LH46K04R35';
const ADMIN_PATH_PREFIX = '/admin';
const GA_DISABLE_FLAG = `ga-disable-${GA_MEASUREMENT_ID}`;

export function GoogleAnalytics(): JSX.Element | null {
  const pathname = usePathname();
  const isAdminPath = pathname?.startsWith(ADMIN_PATH_PREFIX) ?? false;

  useEffect(() => {
    // Setting `window['ga-disable-<id>'] = true` is GA4's documented
    // per-property opt-out (see Google Analytics dev docs).  Flip it
    // on every nav so a public → admin SPA navigation immediately
    // silences GA's auto pageview listener.
    const win = window as typeof window & Record<string, boolean>;
    win[GA_DISABLE_FLAG] = isAdminPath;
  }, [isAdminPath]);

  if (process.env['NODE_ENV'] !== 'production') {
    return null;
  }
  if (isAdminPath) {
    return null;
  }

  return (
    <>
      <Script
        strategy="afterInteractive"
        src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
      />
      <Script
        id="ga-init"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{
          __html: `
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', '${GA_MEASUREMENT_ID}');
          `,
        }}
      />
    </>
  );
}
