import type { Metadata } from 'next';

import Link from 'next/link';

import { AboutSection } from '../../components/sections/about';
import { AISection } from '../../components/sections/ai-exploration';
import { CertificationsSection } from '../../components/sections/certifications';
import { HeroSection } from '../../components/sections/hero';
import { ProjectsSection } from '../../components/sections/projects';
import { SeriesHighlightSection } from '../../components/sections/series-highlight';
import { SkillsSection } from '../../components/sections/skills';
import { SpeakingSection } from '../../components/sections/speaking';
import { WritingSection } from '../../components/sections/writing';
import { SITE_OWNER } from '../../src/lib/site-config';

export const metadata: Metadata = {
  title: 'About',
  description: `${SITE_OWNER.name} — background, current focus, and what I'm exploring.`,
};

/**
 * /about/ — full personal page.  Hero, bio, skills, projects, AI writing,
 * publications, talks, series, and certifications — the long-form "this
 * is me" for someone who wants more than a landing-page glimpse.  The
 * tail-end CTA points at `/resume` for the structured CV (experience and
 * education), which lives there because that page is the canonical
 * machine-readable resume.
 */
export default function AboutPage(): JSX.Element {
  return (
    <>
      <HeroSection />
      <AboutSection />
      <SkillsSection />
      <ProjectsSection />
      <AISection />
      <WritingSection />
      <SpeakingSection />
      <SeriesHighlightSection />
      <CertificationsSection />
      <section className="mx-auto max-w-5xl px-4 pb-16">
        <Link
          href="/resume"
          className="inline-flex min-h-[44px] items-center rounded-md border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800 dark:focus-visible:ring-slate-300"
        >
          View full resume →
        </Link>
      </section>
    </>
  );
}
