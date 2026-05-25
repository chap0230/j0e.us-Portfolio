'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { apiClient } from '../../../src/lib/api-client';
import { SITE_OWNER, SITE_PROFILES } from '../../../src/lib/site-config';
import { useSiteProfile } from '../../../src/lib/use-site-profile';
import type { Post, Project } from '../../../src/types/index';

/**
 * `cyber` layout — deep navy + neon accents, monospace headings,
 * subtle grid background.  Projects render as labelled data-cards
 * (KEY: VALUE), writing as terminal-style log entries.  Always dark.
 */

const DEFAULT_HERO_SUMMARY = `Cloud architecture. Distributed systems. Applied AI/ML.
Building production systems that survive the long tail.`;

export function CyberHomePage(): JSX.Element {
  const { profile } = useSiteProfile();
  const name = profile?.name ?? SITE_OWNER.name;
  const role = profile?.role ?? SITE_OWNER.role;
  const summary = profile?.heroSummary ?? DEFAULT_HERO_SUMMARY;
  const githubUrl = profile?.githubUrl ?? SITE_PROFILES.github;
  const linkedinUrl = profile?.linkedinUrl ?? SITE_PROFILES.linkedin;

  const [projects, setProjects] = useState<Project[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .getProjects()
      .then((list) => {
        if (!cancelled) setProjects(list.slice(0, 4));
      })
      .catch(() => {});
    apiClient
      .getPosts({ page: 1, limit: 6 })
      .then((result) => {
        if (!cancelled) setPosts(result.items);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div
      className="relative mx-auto max-w-5xl px-4 py-12"
      style={{
        backgroundImage:
          'linear-gradient(rgba(0, 230, 255, 0.04) 1px, transparent 1px), ' +
          'linear-gradient(90deg, rgba(0, 230, 255, 0.04) 1px, transparent 1px)',
        backgroundSize: '36px 36px',
      }}
    >
      {/* Glowing hero */}
      <header className="border-b border-border-strong py-8">
        <p className="font-mono text-xs uppercase tracking-[0.3em] text-accent">
          &gt; node initialize.js
        </p>
        <h1
          className="font-display mt-3 text-5xl uppercase tracking-tight text-fg-strong sm:text-6xl"
          style={{
            textShadow:
              '0 0 12px rgba(0, 230, 255, 0.5), 0 0 36px rgba(0, 230, 255, 0.25)',
          }}
        >
          {name}
        </h1>
        <p className="mt-2 font-mono text-sm uppercase tracking-[0.2em] text-fg-muted">
          {role}
        </p>
        <p className="mt-6 max-w-2xl whitespace-pre-line text-base leading-relaxed text-fg">
          {summary}
        </p>
      </header>

      {/* Projects — data cards */}
      <section className="border-b border-border py-10">
        <h2 className="mb-6 font-display text-2xl uppercase tracking-wider text-fg-strong">
          [ Projects ]
        </h2>
        {projects.length === 0 ? (
          <p className="font-mono text-sm text-fg-muted">// no payload</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {projects.map((p) => (
              <li
                key={p.id}
                className="border border-border bg-surface p-5 transition-colors hover:border-accent"
                style={{
                  boxShadow: '0 0 0 1px rgba(0, 230, 255, 0.05) inset',
                }}
              >
                <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-fg-subtle">
                  unit_{p.id.slice(0, 6)}
                </p>
                <h3 className="font-display mt-2 text-xl uppercase tracking-wide text-accent">
                  {p.title}
                </h3>
                <p className="mt-3 text-sm leading-relaxed text-fg">
                  {p.description}
                </p>
                <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono text-xs">
                  {p.techStack && p.techStack.length > 0 && (
                    <>
                      <dt className="text-fg-subtle">STACK:</dt>
                      <dd className="text-fg-muted">
                        {p.techStack.join(' · ')}
                      </dd>
                    </>
                  )}
                  {(p.liveDemoUrl || p.githubUrl) && (
                    <>
                      <dt className="text-fg-subtle">LINK:</dt>
                      <dd>
                        <Link
                          href={p.liveDemoUrl ?? p.githubUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-accent underline-offset-4 hover:underline"
                        >
                          {p.liveDemoUrl ? 'live' : 'github'}
                        </Link>
                      </dd>
                    </>
                  )}
                </dl>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Writing — log entries */}
      <section className="border-b border-border py-10">
        <h2 className="mb-6 font-display text-2xl uppercase tracking-wider text-fg-strong">
          [ Logs ]
        </h2>
        {posts.length === 0 ? (
          <p className="font-mono text-sm text-fg-muted">// no entries</p>
        ) : (
          <ul className="space-y-1.5 font-mono text-sm">
            {posts.map((post) => (
              <li
                key={post.id}
                className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-l-2 border-transparent pl-3 transition-colors hover:border-accent"
              >
                <span className="text-fg-subtle">
                  {post.publishedAt
                    ? `[${new Date(post.publishedAt).toISOString().slice(0, 19).replace('T', ' ')}]`
                    : '[----------]'}
                </span>
                <Link
                  href={`/blog/${post.slug}/`}
                  className="text-fg hover:text-accent"
                >
                  {post.title}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Contact */}
      <footer className="py-8">
        <p className="font-mono text-xs uppercase tracking-[0.3em] text-accent">
          &gt; locate ./me
        </p>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 font-mono text-sm">
          <Link
            href={githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-fg hover:text-accent"
          >
            ./github
          </Link>
          <Link
            href={linkedinUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-fg hover:text-accent"
          >
            ./linkedin
          </Link>
        </div>
      </footer>
    </div>
  );
}

export default CyberHomePage;
