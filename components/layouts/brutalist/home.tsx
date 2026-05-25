'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { apiClient, ApiError } from '../../../src/lib/api-client';
import { SITE_OWNER, SITE_PROFILES } from '../../../src/lib/site-config';
import { useSiteProfile } from '../../../src/lib/use-site-profile';
import type { Post, Project, Series } from '../../../src/types/index';

/**
 * `brutalist` layout — pure black & white, oversized geometric type,
 * thick borders, hard corners, all-caps section labels.  Inspired by
 * sites like the Pentagram portfolio or current/2024 design-studio
 * trends (think raw HTML pushed to its loudest).
 *
 * Uses the same content as every other layout — the difference is
 * arrangement and visual treatment.
 */

const DEFAULT_HERO_SUMMARY = `I help organizations design and operate large-scale cloud
architectures on AWS, with a focus on resilience, performance, and
cost efficiency.`;

export function BrutalistHomePage(): JSX.Element {
  const { profile } = useSiteProfile();
  const name = profile?.name ?? SITE_OWNER.name;
  const role = profile?.role ?? SITE_OWNER.role;
  const tagline = profile?.tagline ?? SITE_OWNER.tagline;
  const summary = profile?.heroSummary ?? DEFAULT_HERO_SUMMARY;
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
        if (!cancelled) setProjects(list.slice(0, 4));
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError) return;
      });
    apiClient
      .getPosts({ page: 1, limit: 5 })
      .then((result) => {
        if (!cancelled) setPosts(result.items);
      })
      .catch(() => {});
    apiClient
      .getSeries()
      .then((list) => {
        if (!cancelled) setSeries(list.slice(0, 2));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      {/* Masthead — name takes the whole width, broken intentionally */}
      <header className="border-b-[6px] border-border pb-6">
        <h1
          className="font-display text-fg-strong leading-[0.85]"
          style={{
            fontSize: 'clamp(3rem, 14vw, 10rem)',
            letterSpacing: '-0.04em',
            fontWeight: 900,
          }}
        >
          {name.toUpperCase()}
        </h1>
        <div className="mt-6 flex flex-wrap items-baseline justify-between gap-4">
          <p className="font-display text-2xl uppercase tracking-tight text-fg sm:text-3xl">
            {role}
          </p>
          <p className="font-mono text-xs uppercase tracking-widest text-fg-muted">
            // {tagline}
          </p>
        </div>
      </header>

      {/* Manifesto block */}
      <section className="grid gap-6 border-b-[6px] border-border py-10 sm:grid-cols-[1fr_2fr]">
        <p className="font-mono text-xs uppercase tracking-widest text-fg-muted">
          [01] About
        </p>
        <p className="max-w-prose whitespace-pre-line text-xl leading-snug text-fg-strong">
          {summary}
        </p>
      </section>

      {/* Projects — thick-bordered cards */}
      <section className="border-b-[6px] border-border py-10">
        <div className="mb-6 flex items-baseline justify-between">
          <h2 className="font-display text-3xl font-black uppercase tracking-tight text-fg-strong">
            Work
          </h2>
          <p className="font-mono text-xs uppercase tracking-widest text-fg-muted">
            [02]
          </p>
        </div>
        {projects.length === 0 ? (
          <p className="text-fg-muted">No projects yet.</p>
        ) : (
          <ul className="grid gap-0 sm:grid-cols-2">
            {projects.map((p, idx) => (
              <li
                key={p.id}
                className={[
                  'border-[3px] border-border p-5',
                  // Stack borders cleanly across the grid
                  idx % 2 === 1 ? 'sm:border-l-0' : '',
                  idx >= 2 ? 'sm:border-t-0' : '',
                ].join(' ')}
              >
                <h3 className="font-display text-2xl font-bold uppercase leading-tight text-fg-strong">
                  {p.title}
                </h3>
                <p className="mt-2 text-fg">{p.description}</p>
                {(p.liveDemoUrl || p.githubUrl) && (
                  <p className="mt-4">
                    <Link
                      href={p.liveDemoUrl ?? p.githubUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block bg-accent px-3 py-1 font-mono text-xs uppercase tracking-widest text-accent-fg hover:underline"
                    >
                      → View
                    </Link>
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Writing — dense list */}
      <section className="border-b-[6px] border-border py-10">
        <div className="mb-6 flex items-baseline justify-between">
          <h2 className="font-display text-3xl font-black uppercase tracking-tight text-fg-strong">
            Writing
          </h2>
          <p className="font-mono text-xs uppercase tracking-widest text-fg-muted">
            [03]
          </p>
        </div>
        {posts.length === 0 ? (
          <p className="text-fg-muted">No posts yet.</p>
        ) : (
          <ul className="divide-y-[3px] divide-border border-y-[3px] border-border">
            {posts.map((post) => (
              <li key={post.id}>
                <Link
                  href={`/blog/${post.slug}/`}
                  className="flex flex-wrap items-baseline justify-between gap-3 py-4 px-1 hover:bg-accent"
                >
                  <span className="font-display text-lg font-bold uppercase tracking-tight text-fg-strong">
                    {post.title}
                  </span>
                  <span className="font-mono text-xs uppercase tracking-widest text-fg-muted">
                    {post.publishedAt
                      ? new Date(post.publishedAt).toISOString().slice(0, 10)
                      : '----------'}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Series (if any) */}
      {series.length > 0 && (
        <section className="border-b-[6px] border-border py-10">
          <div className="mb-6 flex items-baseline justify-between">
            <h2 className="font-display text-3xl font-black uppercase tracking-tight text-fg-strong">
              Series
            </h2>
            <p className="font-mono text-xs uppercase tracking-widest text-fg-muted">
              [04]
            </p>
          </div>
          <ul className="grid gap-0 sm:grid-cols-2">
            {series.map((s, idx) => (
              <li
                key={s.id}
                className={[
                  'border-[3px] border-border p-5',
                  idx === 1 ? 'sm:border-l-0' : '',
                ].join(' ')}
              >
                <Link href={`/series/${s.slug}/`} className="block">
                  <h3 className="font-display text-xl font-bold uppercase tracking-tight text-fg-strong hover:underline">
                    {s.title}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-fg-muted">
                    {s.description}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Contact */}
      <footer className="py-10">
        <p className="font-mono text-xs uppercase tracking-widest text-fg-muted">
          [▢] Contact
        </p>
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2 font-display text-2xl uppercase">
          <Link
            href={githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-[4px] underline-offset-4 hover:bg-accent"
          >
            GitHub
          </Link>
          <Link
            href={linkedinUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-[4px] underline-offset-4 hover:bg-accent"
          >
            LinkedIn
          </Link>
        </div>
      </footer>
    </div>
  );
}

export default BrutalistHomePage;
