'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { apiClient } from '../../../src/lib/api-client';
import { SITE_OWNER, SITE_PROFILES } from '../../../src/lib/site-config';
import { useSiteProfile } from '../../../src/lib/use-site-profile';
import type { Post, Project, Series } from '../../../src/types/index';

/**
 * `soft` layout — warm earth tones, generous padding, rounded shapes,
 * Nunito sans throughout.  Approachable / friendly vibe; photo and
 * intro share a soft surface card; content rendered as pill-grid
 * bubbles rather than crisp rectangles.
 */

const DEFAULT_HERO_SUMMARY = `I help organizations design and operate large-scale cloud
architectures on AWS — distributed systems, multi-region patterns,
and applied AI/ML.`;

export function SoftHomePage(): JSX.Element {
  const { profile } = useSiteProfile();
  const name = profile?.name ?? SITE_OWNER.name;
  const role = profile?.role ?? SITE_OWNER.role;
  const summary = profile?.heroSummary ?? DEFAULT_HERO_SUMMARY;
  const photoUrl = profile?.photoUrl ?? null;
  const githubUrl = profile?.githubUrl ?? SITE_PROFILES.github;
  const linkedinUrl = profile?.linkedinUrl ?? SITE_PROFILES.linkedin;

  const [projects, setProjects] = useState<Project[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [series, setSeries] = useState<Series[]>([]);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .getProjects()
      .then((list) => {
        if (!cancelled) setProjects(list.slice(0, 6));
      })
      .catch(() => {});
    apiClient
      .getPosts({ page: 1, limit: 4 })
      .then((result) => {
        if (!cancelled) setPosts(result.items);
      })
      .catch(() => {});
    apiClient
      .getSeries()
      .then((list) => {
        if (!cancelled) setSeries(list.slice(0, 3));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="mx-auto max-w-5xl px-4 py-16">
      {/* Hero card — photo + intro side by side */}
      <section
        className="grid gap-8 rounded-[2rem] bg-surface p-8 shadow-sm sm:grid-cols-[auto_1fr] sm:p-12"
        style={{ borderRadius: '2rem' }}
      >
        {photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photoUrl}
            alt={name}
            className="h-32 w-32 rounded-full object-cover sm:h-40 sm:w-40"
          />
        ) : (
          <div className="flex h-32 w-32 items-center justify-center rounded-full bg-accent text-4xl font-bold text-accent-fg sm:h-40 sm:w-40">
            {name
              .split(' ')
              .map((p) => p[0])
              .join('')}
          </div>
        )}
        <div>
          <h1 className="font-display text-4xl font-bold text-fg-strong sm:text-5xl">
            {name}
          </h1>
          <p className="mt-1 text-lg text-accent">{role}</p>
          <p className="mt-4 whitespace-pre-line text-fg leading-relaxed">
            {summary}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href={githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full bg-accent px-5 py-2 text-sm font-semibold text-accent-fg hover:opacity-90"
            >
              GitHub
            </Link>
            <Link
              href={linkedinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full border border-border bg-surface px-5 py-2 text-sm font-semibold text-fg hover:bg-surface-muted"
            >
              LinkedIn
            </Link>
          </div>
        </div>
      </section>

      {/* Projects — pill / bubble cards */}
      {projects.length > 0 && (
        <section className="mt-16">
          <h2 className="mb-6 font-display text-2xl font-bold text-fg-strong">
            Things I&apos;ve built
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((p) => (
              <li
                key={p.id}
                className="rounded-3xl bg-surface p-6 transition-shadow hover:shadow-md"
              >
                <h3 className="font-display text-lg font-bold text-fg-strong">
                  {p.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-fg-muted line-clamp-3">
                  {p.description}
                </p>
                {(p.liveDemoUrl || p.githubUrl) && (
                  <Link
                    href={p.liveDemoUrl ?? p.githubUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4 inline-block text-sm font-semibold text-accent hover:underline"
                  >
                    Take a look →
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Writing — bubble pills */}
      {posts.length > 0 && (
        <section className="mt-16">
          <h2 className="mb-6 font-display text-2xl font-bold text-fg-strong">
            Recent writing
          </h2>
          <ul className="space-y-3">
            {posts.map((post) => (
              <li key={post.id}>
                <Link
                  href={`/blog/${post.slug}/`}
                  className="flex flex-wrap items-baseline justify-between gap-3 rounded-2xl bg-surface px-5 py-4 transition-colors hover:bg-surface-muted"
                >
                  <span className="font-semibold text-fg-strong">
                    {post.title}
                  </span>
                  {post.publishedAt && (
                    <span className="text-sm text-fg-muted">
                      {new Date(post.publishedAt).toLocaleDateString('en-US', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      })}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Series bubbles */}
      {series.length > 0 && (
        <section className="mt-16">
          <h2 className="mb-6 font-display text-2xl font-bold text-fg-strong">
            Series in progress
          </h2>
          <ul className="grid gap-4 sm:grid-cols-3">
            {series.map((s) => (
              <li
                key={s.id}
                className="rounded-3xl bg-surface-muted p-6 transition-shadow hover:shadow-md"
              >
                <Link href={`/series/${s.slug}/`} className="block">
                  <h3 className="font-display text-lg font-bold text-fg-strong">
                    {s.title}
                  </h3>
                  <p className="mt-2 line-clamp-2 text-sm text-fg-muted">
                    {s.description}
                  </p>
                  <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-accent">
                    {s.status === 'active' ? 'In progress' : 'Complete'}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export default SoftHomePage;
