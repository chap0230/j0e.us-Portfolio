'use client';

import Link from 'next/link';

import { SITE_OWNER, SITE_PROFILES } from '../../src/lib/site-config';
import { useSiteProfile } from '../../src/lib/use-site-profile';

/**
 * AboutSection — bio + external profile links.
 *
 * Build-time defaults from `site-config.ts` are replaced on hydration
 * with admin-saved profile values via {@link useSiteProfile}.
 *
 * `aboutBody` may contain multiple paragraphs separated by blank lines —
 * we split on `\n\n+` and render each as its own `<p>`.
 */

const DEFAULT_ABOUT_BODY = `Over my career I have partnered with engineering teams across
industries to design distributed systems that stay reliable as they
scale. My recent focus has been multi-region resilience, applied
AI/ML on AWS, and the operational practices that keep complex
architectures healthy. I enjoy turning hard architectural tradeoffs
into clear, durable decisions for the teams I work with.`;

function splitParagraphs(body: string): string[] {
  return body
    .split(/\n\s*\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

export function AboutSection(): JSX.Element {
  const { profile } = useSiteProfile();

  const role = profile?.role ?? SITE_OWNER.role;
  const aboutBody = profile?.aboutBody ?? DEFAULT_ABOUT_BODY;
  const githubUrl = profile?.githubUrl ?? SITE_PROFILES.github;
  const linkedinUrl = profile?.linkedinUrl ?? SITE_PROFILES.linkedin;

  return (
    <section
      id="about"
      aria-labelledby="about-heading"
      className="mx-auto max-w-5xl px-4 py-16"
    >
      <h2
        id="about-heading"
        className="text-2xl font-semibold sm:text-3xl"
      >
        About
      </h2>
      <p className="mt-4 text-slate-700 dark:text-slate-300">{role}</p>
      {splitParagraphs(aboutBody).map((para, i) => (
        <p
          key={i}
          className="mt-4 max-w-prose whitespace-pre-line text-slate-700 dark:text-slate-300"
        >
          {para}
        </p>
      ))}
      <ul className="mt-6 flex flex-wrap gap-4">
        <li>
          <Link
            href={githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center rounded-md border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800 dark:focus-visible:ring-slate-300"
          >
            GitHub
          </Link>
        </li>
        <li>
          <Link
            href={linkedinUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center rounded-md border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800 dark:focus-visible:ring-slate-300"
          >
            LinkedIn
          </Link>
        </li>
      </ul>
    </section>
  );
}
