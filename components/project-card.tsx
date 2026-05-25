import Link from 'next/link';

import type { Project } from '../src/types/index';

/**
 * ProjectCard — summary tile for a featured Project.
 *
 * Renders the project's title (`<h3>`), description, tech-stack tags, and
 * outbound links. The "Live Demo" link is rendered conditionally — only when
 * `liveDemoUrl` is a non-null, non-empty string (per Req 4.5). The component
 * is intentionally a Server Component (no `'use client'`) so it ships zero
 * client-side JavaScript and can be reused by the homepage Projects grid as
 * well as any future detail page.
 *
 * Accessibility & SEO:
 * - The semantic `<article>` wrapper satisfies Requirement 12.6.
 * - External links open in a new tab with `rel="noopener noreferrer"` so the
 *   new tab cannot reach back into this page via `window.opener`.
 * - Tech-stack chips are wrapped in a `<ul role="list">` with screen-reader
 *   only label so assistive technologies announce the group as the project's
 *   technology stack rather than as decorative text.
 *
 * Data shape note:
 * - The component reads only the domain fields of `Project` (`title`,
 *   `description`, `techStack`, `githubUrl`, `liveDemoUrl`). DynamoDB key
 *   fields (`PK`, `SK`, `GSI1PK`, …) are part of the type but are ignored
 *   here. Validation of field bounds (description ≤ 500, techStack 1–8 tags)
 *   is performed by the WriteHandler in `src/lib/validation.ts`; the card
 *   simply renders whatever the API returns.
 *
 * Note for content authoring:
 * - Project entries are created via the Admin UI as normal Project rows —
 *   there is no hard-coded project markup in this component.
 *
 * Requirements: 4.1, 4.2, 4.5, 4.6
 */

export interface ProjectCardProps {
  /**
   * Accept the full Project shape so callers don't need to project fields,
   * but only the domain fields below are rendered.
   */
  project: Pick<
    Project,
    'title' | 'description' | 'techStack' | 'githubUrl' | 'liveDemoUrl'
  >;
}

export function ProjectCard({ project }: ProjectCardProps): JSX.Element {
  const { title, description, techStack, githubUrl, liveDemoUrl } = project;
  const hasLiveDemo =
    typeof liveDemoUrl === 'string' && liveDemoUrl.trim().length > 0;

  return (
    <article className="flex h-full flex-col rounded-lg border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700">
      <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-50">
        {title}
      </h3>

      <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        {description}
      </p>

      {techStack.length > 0 ? (
        <>
          <span id={`tech-stack-${slugId(title)}`} className="sr-only">
            Technology stack
          </span>
          <ul
            role="list"
            aria-labelledby={`tech-stack-${slugId(title)}`}
            className="mt-4 flex flex-wrap gap-2"
          >
            {techStack.map((tech) => (
              <li key={tech}>
                <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  {tech}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <div className="mt-auto flex flex-wrap gap-3 pt-4">
        <Link
          href={githubUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[44px] items-center rounded-md border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800 dark:focus-visible:ring-slate-300"
        >
          GitHub
        </Link>
        {hasLiveDemo ? (
          <Link
            href={liveDemoUrl as string}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200 dark:focus-visible:ring-slate-300"
          >
            Live Demo
          </Link>
        ) : null}
      </div>
    </article>
  );
}

/**
 * Build a stable, DOM-safe id fragment from the project title so each card's
 * tech-stack list can be associated with its own `aria-labelledby` target.
 * Falls back to a generic suffix when the title produces no usable chars.
 */
function slugId(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return slug.length > 0 ? slug : 'project';
}
