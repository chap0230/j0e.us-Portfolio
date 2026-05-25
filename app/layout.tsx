import type { Metadata } from 'next';
import { Suspense, type ReactNode } from 'react';

import './globals.css';
import { GoogleAnalytics } from '../components/analytics/google-analytics';
import { Footer } from '../components/footer';
import { LayoutThemeProvider } from '../components/layouts/layout-theme-provider';
import { Nav } from '../components/nav';
import { ThemeProvider } from '../components/theme-provider';
import {
  SITE_BRAND,
  SITE_OWNER,
  SITE_URL,
} from '../src/lib/site-config';

/**
 * Root layout for the Next.js App Router.
 *
 * Wraps every page in a `ThemeProvider` (manages dark/light mode), a `Nav`
 * (top navigation), and a `Footer`. The `<main>` element is included here
 * so each page's content renders inside a semantic landmark per Requirement
 * 12.6.  Personal site metadata flows from `src/lib/site-config.ts`.
 *
 * Requirements: 1.1, 1.6, 12.1, 12.6
 */

/**
 * `metadataBase` is what Next.js uses to resolve every relative URL in
 * the metadata tree (OpenGraph images, canonicals, etc.) into a full
 * absolute URL.  Without it, social-card crawlers receive relative
 * `/og-default.png` references and silently drop the image.
 */
const DEFAULT_OG_IMAGE = '/og-default.png';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_OWNER.name} — ${SITE_OWNER.tagline}`,
    template: `%s | ${SITE_BRAND.short}`,
  },
  description: SITE_BRAND.description,
  applicationName: SITE_BRAND.short,
  authors: [{ name: SITE_OWNER.name, url: SITE_URL }],
  creator: SITE_OWNER.name,
  publisher: SITE_OWNER.name,
  keywords: [
    'cloud architecture',
    'AWS',
    'distributed systems',
    'AI/ML',
    'serverless',
    'site reliability',
    'engineering leadership',
    SITE_OWNER.name,
  ],
  alternates: {
    canonical: '/',
    types: {
      'application/rss+xml': [
        { url: '/feed.xml', title: `${SITE_BRAND.long} — RSS` },
      ],
    },
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: SITE_URL,
    siteName: SITE_BRAND.short,
    title: `${SITE_OWNER.name} — ${SITE_OWNER.tagline}`,
    description: SITE_BRAND.description,
    images: [
      {
        url: DEFAULT_OG_IMAGE,
        width: 1200,
        height: 630,
        alt: `${SITE_OWNER.name} — ${SITE_OWNER.role}`,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: `${SITE_OWNER.name} — ${SITE_OWNER.tagline}`,
    description: SITE_BRAND.description,
    images: [DEFAULT_OG_IMAGE],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-image-preview': 'large',
      'max-snippet': -1,
      'max-video-preview': -1,
    },
  },
  // `app/icon.svg` + `app/apple-icon.svg` are auto-detected by Next.js
  // and emitted as `<link rel="icon">` / `<link rel="apple-touch-icon">`
  // — no explicit `icons:` config needed.
};

export default function RootLayout({
  children,
}: {
  children: ReactNode;
}): JSX.Element {
  return (
    <html lang="en" suppressHydrationWarning data-layout="modern">
      <head>
        {/*
          Layout-themed Google Fonts.  Loaded once for every layout so
          switching between layouts never blocks on a font fetch.
          `display=swap` ensures content renders in the fallback (system
          serif / sans / mono) until the named font is available.
        */}
        {/* eslint-disable-next-line @next/next/google-font-display */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href={
            'https://fonts.googleapis.com/css2' +
            '?family=Playfair+Display:wght@400;700' +
            '&family=Source+Serif+Pro:wght@400;700' +
            '&family=JetBrains+Mono:wght@400;700' +
            '&family=Space+Grotesk:wght@500;700;900' +
            '&family=Nunito:wght@400;700' +
            '&family=Orbitron:wght@500;700' +
            '&family=Patrick+Hand&family=Caveat:wght@400;700' +
            '&family=IBM+Plex+Serif:wght@400;700&family=IBM+Plex+Mono:wght@400;700' +
            '&display=swap'
          }
        />
      </head>
      <body className="flex min-h-screen flex-col">
        {/*
          Google Analytics 4 — public pages only.  The component
          self-skips on `/admin/*` routes and in dev builds.  See
          `components/analytics/google-analytics.tsx` for the
          double-defense (script omission + per-property opt-out flag).
        */}
        <GoogleAnalytics />
        <ThemeProvider>
          {/*
            `LayoutThemeProvider` uses `useSearchParams()` to read the
            `?preview-layout=` override.  Next.js's static-export
            prerender requires `useSearchParams()` to sit inside a
            <Suspense> boundary or it bails out of CSR for the entire
            app.  The boundary is invisible — `LayoutThemeProvider`
            already renders `children` unmodified during its initial
            render, before the effect fires.
          */}
          <Suspense fallback={null}>
            <LayoutThemeProvider>
              <header>
                <Nav />
              </header>
              <main className="flex-1">{children}</main>
              <Footer />
            </LayoutThemeProvider>
          </Suspense>
        </ThemeProvider>
      </body>
    </html>
  );
}
