'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { apiClient } from '../../../src/lib/api-client';
import { SITE_OWNER, SITE_PROFILES } from '../../../src/lib/site-config';
import { useSiteProfile } from '../../../src/lib/use-site-profile';
import type { Post, Project } from '../../../src/types/index';

/**
 * `letter` layout — a typed correspondence.  Letterhead-style address
 * block at the top, "Dear visitor," opening, justified body
 * paragraphs, numbered project list, and a signature line at the
 * bottom.  IBM Plex Serif throughout; IBM Plex Mono for the address
 * block.
 */

const DEFAULT_HERO_SUMMARY = `I help organizations design and operate large-scale cloud
architectures on AWS, with a focus on resilience, performance, and
cost efficiency. My work spans distributed systems, multi-region
patterns, and applied AI/ML — from foundation models to retrieval
and agent workflows.`;

export function LetterHomePage(): JSX.Element {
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
        if (!cancelled) setProjects(list.slice(0, 5));
      })
      .catch(() => {});
    apiClient
      .getPosts({ page: 1, limit: 3 })
      .then((result) => {
        if (!cancelled) setPosts(result.items);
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

  const githubHost = stripScheme(githubUrl);
  const linkedinHost = stripScheme(linkedinUrl);

  return (
    <article className="mx-auto max-w-2xl px-4 py-16">
      {/* Letterhead — address block */}
      <header className="font-mono text-xs uppercase leading-relaxed text-fg-muted">
        <p>{name}</p>
        <p>{role}</p>
        <p className="mt-2">{today}</p>
      </header>

      {/* Salutation */}
      <p className="mt-12 text-xl text-fg-strong">Dear visitor,</p>

      {/* Body paragraphs — justified for the typewriter feel */}
      <section
        className="mt-6 whitespace-pre-line text-lg leading-loose text-fg"
        style={{ textAlign: 'justify' }}
      >
        {summary}
      </section>

      {/* "Enclosed, please find a list of work" */}
      {projects.length > 0 && (
        <section className="mt-10">
          <p className="text-lg text-fg-strong">
            Enclosed below, a brief list of work I&apos;d be happy to discuss:
          </p>
          <ol className="mt-4 list-inside space-y-3 text-lg text-fg">
            {projects.map((p, idx) => (
              <li
                key={p.id}
                className="leading-relaxed"
                style={{ listStyleType: 'decimal' }}
              >
                <span className="font-semibold text-fg-strong">
                  {p.liveDemoUrl || p.githubUrl ? (
                    <Link
                      href={p.liveDemoUrl ?? p.githubUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline-offset-4 hover:underline"
                    >
                      {p.title}
                    </Link>
                  ) : (
                    p.title
                  )}
                </span>
                {p.description ? ` — ${p.description}` : null}
                {idx === projects.length - 1 ? '.' : ';'}
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Writing — phrased as references */}
      {posts.length > 0 && (
        <section className="mt-10">
          <p className="text-lg text-fg-strong">
            For further reading, you may consult the following recent notes:
          </p>
          <ul className="mt-4 space-y-2 text-lg text-fg">
            {posts.map((post) => (
              <li key={post.id} className="leading-relaxed">
                &mdash;{' '}
                <Link
                  href={`/blog/${post.slug}/`}
                  className="font-semibold text-fg-strong underline-offset-4 hover:underline"
                >
                  {post.title}
                </Link>
                {post.publishedAt
                  ? `, ${new Date(post.publishedAt).toLocaleDateString('en-US', {
                      year: 'numeric',
                      month: 'long',
                    })}`
                  : ''}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Closing */}
      <section className="mt-12 text-lg leading-loose text-fg">
        <p>
          I appreciate your time and the attention you&apos;ve given these
          notes. Correspondence is always welcome at the addresses below.
        </p>
        <p className="mt-6">Sincerely,</p>
        <p className="mt-8 font-display text-3xl text-fg-strong">{name}</p>
      </section>

      {/* P.S. footer with contact */}
      <footer className="mt-12 border-t border-border pt-6 font-mono text-xs uppercase leading-relaxed text-fg-muted">
        <p>P.S. —</p>
        <p>
          <Link
            href={githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline-offset-4 hover:underline"
          >
            {githubHost}
          </Link>
        </p>
        <p>
          <Link
            href={linkedinUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline-offset-4 hover:underline"
          >
            {linkedinHost}
          </Link>
        </p>
      </footer>
    </article>
  );
}

function stripScheme(url: string): string {
  return url.replace(/^https?:\/\//, '');
}

export default LetterHomePage;
