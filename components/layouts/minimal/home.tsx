'use client';

import Link from 'next/link';

import { SITE_OWNER, SITE_PROFILES } from '../../../src/lib/site-config';
import { useSiteProfile } from '../../../src/lib/use-site-profile';
import { ProjectsSection } from '../../sections/projects';
import { WritingSection } from '../../sections/writing';

/**
 * `minimal` layout — single narrow column, left-aligned, serif body,
 * no photo, lots of whitespace.  Inspired by sites like
 * paulgraham.com or geoffrich.net.
 *
 * Reuses the existing data-fetching section components for projects
 * and writing — only the chrome (hero shape, narrow container) is
 * layout-specific.
 */

const DEFAULT_HERO_SUMMARY = `I help organizations design and operate large-scale cloud
architectures on AWS, with a focus on resilience, performance, and
cost efficiency. My work spans distributed systems, multi-region
patterns, and applied AI/ML — from foundation models to retrieval
and agent workflows. I write and speak about what I learn so other
builders can move faster on the same problems.`;

export function MinimalHomePage(): JSX.Element {
  const { profile } = useSiteProfile();
  const name = profile?.name ?? SITE_OWNER.name;
  const role = profile?.role ?? SITE_OWNER.role;
  const summary = profile?.heroSummary ?? DEFAULT_HERO_SUMMARY;
  const githubUrl = profile?.githubUrl ?? SITE_PROFILES.github;
  const linkedinUrl = profile?.linkedinUrl ?? SITE_PROFILES.linkedin;

  return (
    <article className="mx-auto max-w-2xl px-4 py-20">
      <header className="mb-16">
        <h1 className="font-display text-5xl text-fg-strong">{name}</h1>
        <p className="mt-3 text-lg italic text-fg-muted">{role}</p>
      </header>

      <section className="mb-16 max-w-prose whitespace-pre-line text-lg leading-relaxed text-fg">
        {summary}
      </section>

      <section className="mb-16">
        <h2 className="font-display mb-4 text-2xl text-fg-strong">Reading</h2>
        <WritingSection />
      </section>

      <section className="mb-16">
        <h2 className="font-display mb-4 text-2xl text-fg-strong">Work</h2>
        <ProjectsSection />
      </section>

      <footer className="mt-20 border-t border-border pt-6 text-sm text-fg-muted">
        <Link
          href={githubUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="underline-offset-2 hover:underline"
        >
          GitHub
        </Link>
        {' · '}
        <Link
          href={linkedinUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="underline-offset-2 hover:underline"
        >
          LinkedIn
        </Link>
      </footer>
    </article>
  );
}

export default MinimalHomePage;
