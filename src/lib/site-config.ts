/**
 * site-config.ts — single source of truth for personalised site content.
 *
 * Every hardcoded owner-name / role / handle / brand string flows through
 * this module so a fork changes ONE file instead of seven.  The README
 * "Customization" section enumerates each field below and what it controls.
 *
 * Values that depend on deploy-time environment (the canonical site URL)
 * still come from `process.env.NEXT_PUBLIC_SITE_URL` so a single build
 * artifact can be deployed to multiple environments.
 */

/** Person displayed throughout the site (hero, footer, metadata, RSS). */
export const SITE_OWNER = {
  /** Full name as rendered in the hero, footer copyright, og:title, etc. */
  name: 'Your Name',

  /** Tagline rendered under the hero name and in default page titles. */
  tagline: 'Your Title',

  /** Full role string used in metadata descriptions. */
  role: 'Your Title',
} as const;

/** Brand metadata for the site itself. */
export const SITE_BRAND = {
  /** Short brand label used in title templates (e.g. `'%s | example.com'`). */
  short: 'example.com',

  /** Long-form brand label used as the RSS feed title. */
  long: `example.com — ${SITE_OWNER.name}`,

  /** Default site description used as a fallback in metadata. */
  description: `Personal portfolio of ${SITE_OWNER.name} — ${SITE_OWNER.role}.`,

  /** Unique homepage `<meta name="description">`. */
  homepageDescription: `${SITE_OWNER.name} — ${SITE_OWNER.role}. Writing, projects, and talks.`,

  /** Unique blog page `<meta name="description">`. */
  blogDescription: `Notes and writing from ${SITE_OWNER.name}.`,

  /** RSS channel description. */
  rssDescription: `Notes and writing from ${SITE_OWNER.name}, ${SITE_OWNER.role}.`,
} as const;

/** External profile URLs rendered in the About section. */
export const SITE_PROFILES = {
  github: 'https://github.com/your-handle',
  linkedin: 'https://www.linkedin.com/in/your-handle',
} as const;

/**
 * Canonical site URL derived from `NEXT_PUBLIC_SITE_URL` (set at build
 * time by the deploy workflow), falling back to a placeholder origin
 * when unset.  Trailing slashes are stripped so callers can do
 * `${SITE_URL}/path` and produce exactly one separator.
 */
export const SITE_URL = (
  process.env['NEXT_PUBLIC_SITE_URL'] ?? 'https://example.com'
).replace(/\/+$/, '');
