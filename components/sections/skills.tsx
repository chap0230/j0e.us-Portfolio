'use client';

import { useEffect, useState } from 'react';

import { apiClient } from '../../src/lib/api-client';
import type { SkillGroup } from '../../src/types/index';

/**
 * SkillsSection — visual, scannable summary of Joe's core competencies.
 *
 * Fetches grouped skills from the Content API on mount (the API returns
 * groups already sorted by `sortOrder`, so the component preserves that
 * order) and renders each group as a sub-heading followed by inline tag
 * chips for the skills inside it. When the API returns an empty list, a
 * placeholder message is rendered instead of an empty section.
 *
 * The component is intentionally a Client Component:
 * - Skills are dynamic content edited via the Admin UI, so the static shell
 *   needs to hydrate fresh data on the client (per the design's
 *   client-side hydration model).
 * - `useEffect` is required to fire the fetch after mount, which is only
 *   available in Client Components.
 *
 * Requirements:
 * - 7.1 Display Joe's core competencies in a visually scannable format
 *   (grouped tag chips).
 * - 7.2 Cover the seeded competency domains (sourced from the Content
 *   Store; the component renders whatever the API returns).
 * - 7.3 SHALL NOT display proficiency ratings, percentage bars, or other
 *   subjective self-assessments — this component renders skill names as
 *   plain text chips only.
 * - 7.4 Authoring is handled by the Admin UI; this section is read-only.
 * - 7.5 When no skill entries exist, render a placeholder message instead
 *   of an empty section.
 */
export function SkillsSection(): JSX.Element {
  const [groups, setGroups] = useState<SkillGroup[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const result = await apiClient.getSkills();
        if (cancelled) return;
        setGroups(result);
      } catch {
        if (cancelled) return;
        // Surface a neutral empty-state on failure rather than leaking the
        // error to visitors. The same UI satisfies Req 7.5.
        setGroups([]);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section
      id="skills"
      aria-labelledby="skills-heading"
      className="mx-auto max-w-5xl px-4 py-16"
    >
      <h2
        id="skills-heading"
        className="text-2xl font-semibold sm:text-3xl"
      >
        Skills
      </h2>

      {isLoading ? (
        <p
          aria-live="polite"
          className="mt-4 text-slate-600 dark:text-slate-400"
        >
          Loading skills…
        </p>
      ) : groups.length === 0 ? (
        // Both the empty-store case (Req 7.5) and the network-failure case
        // surface the same neutral placeholder so visitors never see a raw
        // error or a blank section.
        <p className="mt-4 text-slate-600 dark:text-slate-400">
          Skills will be listed here.
        </p>
      ) : (
        <div className="mt-6 space-y-6">
          {groups.map((group) => (
            <div key={group.id}>
              <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                {group.groupName}
              </h3>
              {group.skills.length === 0 ? null : (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {group.skills.map((skill) => (
                    <li
                      key={`${group.id}-${skill}`}
                      className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-sm font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      {skill}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
