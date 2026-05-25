'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { apiClient } from '../../../src/lib/api-client';
import { SITE_OWNER, SITE_PROFILES } from '../../../src/lib/site-config';
import { useSiteProfile } from '../../../src/lib/use-site-profile';
import type { Post, Project, Series } from '../../../src/types/index';

/**
 * `notebook` layout — paper-cream background, subtle horizontal rule
 * lines, handwritten display font (Patrick Hand) over a casual serif
 * body (Caveat).  Projects render as a checklist, writing as dated
 * journal entries.
 */

const DEFAULT_HERO_SUMMARY = `Building cloud systems that quietly do their job.
Notes on architecture, AI, and the long tail.`;

export function NotebookHomePage(): JSX.Element {
  const { profile } = useSiteProfile();
  const name = profile?.name ?? SITE_OWNER.name;
  const role = profile?.role ?? SITE_OWNER.role;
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
        if (!cancelled) setProjects(list.slice(0, 6));
      })
      .catch(() => {});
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

  const today = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  return (
    <div
      className="mx-auto max-w-3xl px-4 py-12"
      style={{
        backgroundImage:
          'repeating-linear-gradient(transparent, transparent 1.95rem, rgba(64, 96, 160, 0.12) 1.95rem, rgba(64, 96, 160, 0.12) 2rem)',
        backgroundAttachment: 'local',
      }}
    >
      {/* "Date" header — like the top of a notebook page */}
      <p className="font-mono text-xs text-fg-subtle">{today}</p>

      {/* Hero — a note */}
      <section className="mt-2">
        <h1 className="font-display text-6xl text-fg-strong leading-none">
          Hi, I&apos;m {name.split(' ')[0]}.
        </h1>
        <p className="mt-3 font-display text-2xl text-fg-muted leading-snug">
          {role}
        </p>
        <p className="mt-6 max-w-prose whitespace-pre-line text-2xl leading-relaxed text-fg">
          {summary}
        </p>
      </section>

      {/* Projects as a to-do checklist */}
      {projects.length > 0 && (
        <section className="mt-12">
          <h2 className="font-display text-3xl text-accent">
            Things I&apos;m working on
          </h2>
          <ul className="mt-3 space-y-2 text-2xl">
            {projects.map((p) => (
              <li key={p.id} className="flex items-baseline gap-3">
                <span
                  className="font-mono text-xl text-accent"
                  aria-hidden="true"
                >
                  ☐
                </span>
                <div className="flex-1">
                  {p.liveDemoUrl || p.githubUrl ? (
                    <Link
                      href={p.liveDemoUrl ?? p.githubUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-display text-fg-strong underline decoration-wavy decoration-accent/60 underline-offset-4 hover:decoration-accent"
                    >
                      {p.title}
                    </Link>
                  ) : (
                    <span className="font-display text-fg-strong">
                      {p.title}
                    </span>
                  )}
                  <span className="block text-lg leading-tight text-fg-muted">
                    {p.description}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Writing as journal entries */}
      {posts.length > 0 && (
        <section className="mt-12">
          <h2 className="font-display text-3xl text-accent">
            Recent entries
          </h2>
          <ul className="mt-3 space-y-3">
            {posts.map((post) => (
              <li key={post.id} className="text-2xl leading-snug">
                <span className="font-mono text-sm text-fg-subtle">
                  {post.publishedAt
                    ? new Date(post.publishedAt).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                      })
                    : '— ——'}
                </span>{' '}
                <Link
                  href={`/blog/${post.slug}/`}
                  className="font-display text-fg-strong hover:underline"
                >
                  {post.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Series */}
      {series.length > 0 && (
        <section className="mt-12">
          <h2 className="font-display text-3xl text-accent">Series</h2>
          <ul className="mt-3 space-y-2 text-2xl">
            {series.map((s) => (
              <li key={s.id} className="flex items-baseline gap-3">
                <span className="font-mono text-xl text-accent" aria-hidden="true">
                  →
                </span>
                <Link
                  href={`/series/${s.slug}/`}
                  className="font-display text-fg-strong underline decoration-wavy decoration-accent/60 underline-offset-4 hover:decoration-accent"
                >
                  {s.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Signature */}
      <footer className="mt-12 border-t border-border/40 pt-6">
        <p className="font-display text-2xl text-fg-strong">— {name}</p>
        <p className="mt-2 text-lg text-fg-muted">
          <Link
            href={githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-accent/50 hover:decoration-accent"
          >
            github
          </Link>{' '}
          ·{' '}
          <Link
            href={linkedinUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-accent/50 hover:decoration-accent"
          >
            linkedin
          </Link>
        </p>
      </footer>
    </div>
  );
}

export default NotebookHomePage;
