import type { Metadata } from 'next';

import { JsonLd } from '../components/seo/json-ld';
import {
  buildPersonJsonLd,
  buildWebSiteJsonLd,
} from '../components/seo/schemas';
import { SITE_BRAND, SITE_OWNER, SITE_URL } from '../src/lib/site-config';

import { HomePageClient } from './home-page-client';

/**
 * Homepage shell — Server Component.
 *
 * Owns per-page metadata (title override, description, canonical) and
 * embeds the Person + WebSite JSON-LD blocks Google uses to populate
 * the knowledge-panel sidebar and the sitelinks search box.  The body
 * itself dispatches to the active layout's `HomePage` component on the
 * client; see [./home-page-client.tsx] for that piece.
 *
 * Requirements: 2.1, 12.1, 12.6
 */

const DEFAULT_OG_IMAGE = '/og-default.png';

export const metadata: Metadata = {
  title: {
    absolute: `${SITE_OWNER.name} — ${SITE_OWNER.tagline}`,
  },
  description: SITE_BRAND.homepageDescription,
  alternates: { canonical: '/' },
  // Next.js does NOT deep-merge `openGraph` from parent metadata — when
  // a page sets its own `openGraph` it replaces the parent entry
  // wholesale.  So we re-declare the image and siteName here to keep
  // the homepage's social cards rich.
  openGraph: {
    type: 'website',
    locale: 'en_US',
    siteName: SITE_BRAND.short,
    title: `${SITE_OWNER.name} — ${SITE_OWNER.tagline}`,
    description: SITE_BRAND.homepageDescription,
    url: SITE_URL,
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
    description: SITE_BRAND.homepageDescription,
    images: [DEFAULT_OG_IMAGE],
  },
};

export default function HomePage(): JSX.Element {
  return (
    <>
      <JsonLd data={[buildPersonJsonLd(), buildWebSiteJsonLd()]} />
      <HomePageClient />
    </>
  );
}
