'use client';

import Link from 'next/link';

import { SITE_OWNER, SITE_PROFILES } from '../../../src/lib/site-config';
import { useSiteProfile } from '../../../src/lib/use-site-profile';
import { ProjectsSection } from '../../sections/projects';
import { WritingSection } from '../../sections/writing';

/**
 * `magazine` layout — editorial / longform.  Centered nameplate
 * banner with a thin rule line above and below (newspaper masthead
 * style), full-width photo banner, two-column bio with a decorative
 * drop cap, and a sidebar listing recent projects.
 */

const DEFAULT_HERO_SUMMARY = `I help organizations design and operate large-scale cloud
architectures on AWS, with a focus on resilience, performance, and
cost efficiency. My work spans distributed systems, multi-region
patterns, and applied AI/ML — from foundation models to retrieval
and agent workflows. I write and speak about what I learn so other
builders can move faster on the same problems.`;

const DEFAULT_PHOTO = '/images/hero.jpg';

export function MagazineHomePage(): JSX.Element {
  const { profile } = useSiteProfile();
  const name = profile?.name ?? SITE_OWNER.name;
  const role = profile?.role ?? SITE_OWNER.role;
  const summary = profile?.heroSummary ?? DEFAULT_HERO_SUMMARY;
  const photo = profile?.photoUrl && profile.photoUrl.length > 0 ? profile.photoUrl : DEFAULT_PHOTO;
  const githubUrl = profile?.githubUrl ?? SITE_PROFILES.github;
  const linkedinUrl = profile?.linkedinUrl ?? SITE_PROFILES.linkedin;

  // Split summary into the first word + the rest so we can render a
  // decorative drop cap.
  const firstChar = summary.charAt(0);
  const remainder = summary.slice(1);

  return (
    <div className="mx-auto max-w-5xl px-4 py-12">
      {/* Masthead nameplate */}
      <header className="border-y border-fg-strong py-6 text-center">
        <p className="font-display text-xs uppercase tracking-[0.4em] text-fg-muted">
          Vol. 1 · Issue 1
        </p>
        <h1 className="font-display mt-2 text-5xl font-bold tracking-tight text-fg-strong sm:text-6xl">
          {name}
        </h1>
        <p className="font-display mt-3 text-base italic text-fg-muted">{role}</p>
      </header>

      {/* Photo banner */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={photo}
        alt={name}
        className="mt-6 h-64 w-full rounded-sm object-cover ring-1 ring-border"
      />

      {/* Two-column body with drop cap on left column */}
      <section className="mt-10 grid gap-10 md:grid-cols-[2fr_1fr]">
        <div className="font-body text-[1.05rem] leading-[1.8] text-fg">
          <p className="whitespace-pre-line">
            <span className="font-display float-left mr-2 mt-1 text-6xl font-bold leading-none text-[color:var(--color-accent)]">
              {firstChar}
            </span>
            {remainder}
          </p>
        </div>

        <aside className="space-y-6">
          <div>
            <h3 className="font-display border-b border-fg-strong pb-2 text-sm uppercase tracking-widest text-fg-strong">
              Recent work
            </h3>
            <div className="mt-3">
              <ProjectsSection />
            </div>
          </div>
          <div>
            <h3 className="font-display border-b border-fg-strong pb-2 text-sm uppercase tracking-widest text-fg-strong">
              Elsewhere
            </h3>
            <ul className="mt-3 space-y-1 text-sm">
              <li>
                <Link
                  href={githubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-display italic underline-offset-2 hover:underline"
                >
                  GitHub
                </Link>
              </li>
              <li>
                <Link
                  href={linkedinUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-display italic underline-offset-2 hover:underline"
                >
                  LinkedIn
                </Link>
              </li>
            </ul>
          </div>
        </aside>
      </section>

      {/* Writing section in its own band */}
      <section className="mt-12 border-t border-fg-strong pt-8">
        <h2 className="font-display text-3xl font-bold text-fg-strong">Recent Writing</h2>
        <div className="mt-4">
          <WritingSection />
        </div>
      </section>
    </div>
  );
}

export default MagazineHomePage;
