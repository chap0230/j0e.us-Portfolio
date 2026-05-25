'use client';

import Link from 'next/link';

import { SITE_OWNER } from '../../src/lib/site-config';
import { useSiteProfile } from '../../src/lib/use-site-profile';

/**
 * HeroSection — above-the-fold introduction.
 *
 * Renders name + tagline + summary + photo + CTA.  Initial render uses
 * build-time defaults from `site-config.ts` so SEO crawlers and the
 * no-JS path see meaningful content; after hydration, the
 * useSiteProfile() hook overlays the current admin-saved profile so
 * edits made in /admin/profile reflect on the next page load without a
 * rebuild.
 *
 * The photo is loaded as a plain <img> rather than next/image because
 * next/image's static export pipeline requires the source to be known
 * at build time — incompatible with the admin-uploaded URL fetched at
 * runtime.  Width/height attributes are still set so the layout doesn't
 * jump during hydration.
 */

const DEFAULT_HERO_SUMMARY = `I help organizations design and operate large-scale cloud
architectures on AWS, with a focus on resilience, performance, and
cost efficiency. My work spans distributed systems, multi-region
patterns, and applied AI/ML — from foundation models to retrieval
and agent workflows. I write and speak about what I learn so other
builders can move faster on the same problems.`;

const DEFAULT_PHOTO = '/images/hero.jpg';

export function HeroSection(): JSX.Element {
  const { profile } = useSiteProfile();

  const name = profile?.name ?? SITE_OWNER.name;
  const role = profile?.role ?? SITE_OWNER.role;
  const summary = profile?.heroSummary ?? DEFAULT_HERO_SUMMARY;
  const photo = profile?.photoUrl && profile.photoUrl.length > 0
    ? profile.photoUrl
    : DEFAULT_PHOTO;

  return (
    <section
      id="hero"
      aria-labelledby="hero-heading"
      className="mx-auto max-w-5xl px-4 py-16"
    >
      <div className="flex flex-col items-center gap-8 md:flex-row md:items-start md:gap-12">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photo}
          alt={name}
          width={200}
          height={200}
          className="h-[200px] w-[200px] rounded-full object-cover"
        />
        <div className="flex flex-col items-center text-center md:items-start md:text-left">
          <h1
            id="hero-heading"
            className="text-3xl font-semibold sm:text-4xl"
          >
            {name}
          </h1>
          <p className="mt-2 text-lg text-fg-muted">{role}</p>
          <p className="mt-4 max-w-prose whitespace-pre-line text-slate-700 dark:text-slate-300">
            {summary}
          </p>
          <Link
            href="/about/"
            className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-md bg-slate-900 px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200 dark:focus-visible:ring-slate-300"
          >
            Learn more about me
          </Link>
        </div>
      </div>
    </section>
  );
}
