'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { apiClient, ApiError } from '../../../src/lib/api-client';
import { SITE_OWNER, SITE_PROFILES } from '../../../src/lib/site-config';
import { useSiteProfile } from '../../../src/lib/use-site-profile';
import type { Post, Project } from '../../../src/types/index';

/**
 * `mono` layout — engineer's terminal aesthetic.  Black background,
 * monospace everywhere, content rendered as the output of mock shell
 * commands (`whoami`, `ls -la projects/`, etc.).
 *
 * Fetches the same data the modern layout does (profile, projects,
 * posts) but renders it as terminal-style text.
 */

const DEFAULT_HERO_SUMMARY = `I help organizations design and operate large-scale cloud
architectures on AWS, with a focus on resilience, performance, and
cost efficiency. My work spans distributed systems, multi-region
patterns, and applied AI/ML.`;

function Prompt({ children }: { children: string }): JSX.Element {
  return (
    <p className="font-mono text-[color:var(--color-accent)]">
      <span className="text-[color:var(--color-accent)]">$</span> {children}
    </p>
  );
}

export function MonoHomePage(): JSX.Element {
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
        if (!cancelled) setProjects(list);
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError) {
          // Quietly skip — the section just renders empty.
        }
      });
    apiClient
      .getPosts({ page: 1, limit: 10 })
      .then((result) => {
        if (!cancelled) setPosts(result.items);
      })
      .catch(() => {
        // ditto
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="mx-auto max-w-3xl px-4 py-12 font-mono text-sm leading-relaxed">
      <Prompt>whoami</Prompt>
      <p className="mt-1">{name}</p>
      <p className="text-fg-muted">{role}</p>

      <Prompt>cat about.txt</Prompt>
      <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-fg">{summary}</pre>

      <Prompt>ls -la ~/projects/</Prompt>
      {projects.length === 0 ? (
        <p className="mt-1 text-fg-subtle"># no projects yet</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {projects.map((p) => (
            <li key={p.id}>
              <Link
                href={p.liveDemoUrl ?? p.githubUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[color:var(--color-accent)] hover:underline"
              >
                {p.title}
              </Link>
              <span className="text-fg-muted"> — {p.description}</span>
            </li>
          ))}
        </ul>
      )}

      <Prompt>tail -n 10 ~/blog/posts.log</Prompt>
      {posts.length === 0 ? (
        <p className="mt-1 text-fg-subtle"># no posts yet</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {posts.map((post) => (
            <li key={post.id} className="flex flex-wrap gap-x-3">
              <span className="text-fg-subtle">
                {post.publishedAt ? new Date(post.publishedAt).toISOString().slice(0, 10) : '----------'}
              </span>
              <Link
                href={`/blog/${post.slug}/`}
                className="text-[color:var(--color-accent)] hover:underline"
              >
                {post.title}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Prompt>links</Prompt>
      <p className="mt-1">
        <Link
          href={githubUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[color:var(--color-accent)] hover:underline"
        >
          github
        </Link>
        <span className="text-fg-muted"> · </span>
        <Link
          href={linkedinUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[color:var(--color-accent)] hover:underline"
        >
          linkedin
        </Link>
      </p>

      <Prompt>_</Prompt>
    </div>
  );
}

export default MonoHomePage;
