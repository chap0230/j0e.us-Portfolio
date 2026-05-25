'use client';

import { useEffect, useState } from 'react';

import { CompactToggle, useCompactMode } from '../compact-toggle';
import { apiClient } from '../../src/lib/api-client';
import type { Project } from '../../src/types/index';
import { ProjectCard } from '../project-card';

/**
 * ProjectsSection — homepage section listing featured Projects.
 *
 * Implemented as a Client Component because the section fetches Projects
 * from the Content API on mount (per design "static shell + client fetch"
 * caching strategy) and tracks loading state. The static HTML shell is
 * served from S3+CloudFront; this component hydrates fresh data so visitors
 * always see the current set of Projects within the 60-second freshness
 * window dictated by Requirement 10.5.
 *
 * Layout: a responsive CSS grid (1 / 2 / 3 columns at sm / lg breakpoints)
 * with a fixed gutter. The grid keeps up to 12 cards laid out cleanly
 * without overflow or overlap (per Requirement 4.6) — each card is in its
 * own grid cell so cards never truncate siblings or escape the section.
 *
 * Requirements:
 * - 4.1 Display a Projects section listing one or more featured Projects.
 * - 4.2 Each Project displays title, description, tech stack, and an
 *   external link (delegated to `ProjectCard`).
 * - 4.5 "Live Demo" link is conditional (delegated to `ProjectCard`).
 * - 4.6 Up to 12 cards render without overflow or overlap.
 *
 * Note for content authoring:
 * - Project entries are normal data rows added through the Admin UI —
 *   there is no hard-coded project markup in this component.
 */

const MAX_VISIBLE_PROJECTS = 12;

export function ProjectsSection(): JSX.Element {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [compact, setCompact] = useCompactMode('projects');

  useEffect(() => {
    let cancelled = false;
    setError(null);

    apiClient
      .getProjects()
      .then((data) => {
        if (cancelled) return;
        setProjects(data);
      })
      .catch(() => {
        if (cancelled) return;
        // The API client wraps fetch failures into typed `ApiError` instances,
        // so we surface a generic, user-safe message and never expose raw
        // error details (per Requirement 15.5).
        setError('Unable to load projects right now.');
        setProjects([]);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const isLoading = projects === null;
  const visibleProjects = (projects ?? []).slice(0, MAX_VISIBLE_PROJECTS);

  return (
    <section
      id="projects"
      aria-labelledby="projects-heading"
      className="mx-auto max-w-5xl px-4 py-16"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2
          id="projects-heading"
          className="text-2xl font-semibold sm:text-3xl"
        >
          Projects
        </h2>
        {visibleProjects.length > 0 ? (
          <CompactToggle
            compact={compact}
            onToggle={setCompact}
            sectionLabel="projects"
          />
        ) : null}
      </div>

      {isLoading ? (
        <p
          role="status"
          aria-live="polite"
          className="mt-4 text-slate-600 dark:text-slate-400"
        >
          Loading projects…
        </p>
      ) : error !== null ? (
        <p
          role="status"
          aria-live="polite"
          className="mt-4 text-slate-600 dark:text-slate-400"
        >
          {error}
        </p>
      ) : visibleProjects.length === 0 ? (
        <p className="mt-4 text-slate-600 dark:text-slate-400">
          Featured projects are coming soon.
        </p>
      ) : compact ? (
        <ul
          role="list"
          className="mt-6 divide-y divide-slate-200 dark:divide-slate-800"
        >
          {visibleProjects.map((project) => (
            <li
              key={project.id}
              className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-sm"
            >
              <a
                href={project.githubUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-slate-900 hover:underline dark:text-slate-100"
              >
                {project.title}
              </a>
              <span
                className="text-slate-400 dark:text-slate-600"
                aria-hidden="true"
              >
                ·
              </span>
              <span className="text-slate-600 dark:text-slate-400">
                {project.techStack.join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <ul
          role="list"
          className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3"
        >
          {visibleProjects.map((project) => (
            <li key={project.id} className="h-full">
              <ProjectCard project={project} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
