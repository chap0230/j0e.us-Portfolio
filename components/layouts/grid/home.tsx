'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { apiClient } from '../../../src/lib/api-client';
import { SITE_OWNER, SITE_PROFILES } from '../../../src/lib/site-config';
import { useSiteProfile } from '../../../src/lib/use-site-profile';
import type { Post, Project, Series } from '../../../src/types/index';

/**
 * `grid` layout — bento dashboard.  Asymmetric tile grid: photo /
 * bio / projects / writing / series stacked into rectangles of
 * varying spans.  Hard corners, saturated sky-blue accent on the
 * highlighted tiles.
 *
 * The grid auto-flows on mobile (single column) and snaps into the
 * bento composition at `md`+.
 */

const DEFAULT_HERO_SUMMARY = `Cloud architecture, AI/ML, distributed systems.`;

export function GridHomePage(): JSX.Element {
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
        if (!cancelled) setProjects(list.slice(0, 3));
      })
      .catch(() => {});
    apiClient
      .getPosts({ page: 1, limit: 2 })
      .then((result) => {
        if (!cancelled) setPosts(result.items);
      })
      .catch(() => {});
    apiClient
      .getSeries()
      .then((list) => {
        if (!cancelled) setSeries(list.slice(0, 1));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const project0 = projects[0];
  const project1 = projects[1];
  const project2 = projects[2];
  const post0 = posts[0];
  const post1 = posts[1];
  const featuredSeries = series[0];

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4 md:grid-rows-[repeat(6,_minmax(0,_1fr))]">
        {/* Photo tile — top-left, tall */}
        <Tile className="md:row-span-2">
          {photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={photoUrl}
              alt={name}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full min-h-[10rem] items-center justify-center bg-accent text-5xl font-bold text-accent-fg">
              {name
                .split(' ')
                .map((p) => p[0])
                .join('')}
            </div>
          )}
        </Tile>

        {/* Bio tile — wide */}
        <Tile className="md:col-span-3 md:row-span-2 flex flex-col justify-center p-6">
          <h1 className="font-display text-3xl font-semibold text-fg-strong sm:text-4xl">
            {name}
          </h1>
          <p className="mt-1 text-base text-accent">{role}</p>
          <p className="mt-3 whitespace-pre-line text-fg leading-relaxed">
            {summary}
          </p>
          <div className="mt-4 flex flex-wrap gap-x-4 text-sm">
            <Link
              href={githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent hover:underline"
            >
              GitHub →
            </Link>
            <Link
              href={linkedinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent hover:underline"
            >
              LinkedIn →
            </Link>
          </div>
        </Tile>

        {/* Project tiles */}
        {project0 && (
          <ProjectTile project={project0} className="md:col-span-2 md:row-span-2" featured />
        )}
        {project1 && <ProjectTile project={project1} className="md:row-span-2" />}
        {project2 && <ProjectTile project={project2} className="md:row-span-2" />}

        {/* Writing tiles */}
        {post0 && <PostTile post={post0} className="md:col-span-2" />}
        {post1 && <PostTile post={post1} className="md:col-span-2" />}

        {/* Series tile (full width if present) */}
        {featuredSeries && (
          <SeriesTile series={featuredSeries} className="md:col-span-4" />
        )}
      </div>
    </div>
  );
}

function Tile({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}): JSX.Element {
  return (
    <div
      className={`overflow-hidden rounded border border-border bg-surface ${className}`}
    >
      {children}
    </div>
  );
}

function ProjectTile({
  project,
  className = '',
  featured = false,
}: {
  project: Project;
  className?: string;
  featured?: boolean;
}): JSX.Element {
  const link = project.liveDemoUrl ?? project.githubUrl;
  return (
    <Tile
      className={`flex flex-col p-5 ${className} ${featured ? 'border-accent' : ''}`}
    >
      <p className="text-xs font-semibold uppercase tracking-wider text-accent">
        Project
      </p>
      <h3
        className={`font-display ${featured ? 'mt-3 text-2xl' : 'mt-2 text-lg'} font-semibold text-fg-strong`}
      >
        {link ? (
          <Link
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-accent"
          >
            {project.title}
          </Link>
        ) : (
          project.title
        )}
      </h3>
      <p
        className={`mt-2 ${featured ? 'text-base' : 'text-sm'} leading-relaxed text-fg-muted ${featured ? '' : 'line-clamp-3'}`}
      >
        {project.description}
      </p>
      {featured && project.techStack && project.techStack.length > 0 && (
        <p className="mt-auto pt-4 text-xs font-mono text-fg-subtle">
          {project.techStack.join(' · ')}
        </p>
      )}
    </Tile>
  );
}

function PostTile({
  post,
  className = '',
}: {
  post: Post;
  className?: string;
}): JSX.Element {
  return (
    <Tile className={`flex flex-col p-5 ${className}`}>
      <p className="text-xs font-semibold uppercase tracking-wider text-accent">
        Writing
      </p>
      <h3 className="font-display mt-2 text-lg font-semibold text-fg-strong">
        <Link href={`/blog/${post.slug}/`} className="hover:text-accent">
          {post.title}
        </Link>
      </h3>
      {post.excerpt && (
        <p className="mt-2 line-clamp-2 text-sm text-fg-muted">
          {post.excerpt}
        </p>
      )}
      {post.publishedAt && (
        <p className="mt-auto pt-3 text-xs text-fg-subtle">
          {new Date(post.publishedAt).toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
          })}
        </p>
      )}
    </Tile>
  );
}

function SeriesTile({
  series,
  className = '',
}: {
  series: Series;
  className?: string;
}): JSX.Element {
  return (
    <Tile className={`p-5 ${className}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-accent">
            Series
          </p>
          <h3 className="font-display mt-2 text-xl font-semibold text-fg-strong">
            <Link
              href={`/series/${series.slug}/`}
              className="hover:text-accent"
            >
              {series.title}
            </Link>
          </h3>
          <p className="mt-1 line-clamp-2 text-sm text-fg-muted">
            {series.description}
          </p>
        </div>
        <p className="text-xs font-semibold uppercase tracking-wide text-accent">
          {series.status === 'active' ? 'In progress' : 'Complete'}
        </p>
      </div>
    </Tile>
  );
}

export default GridHomePage;
