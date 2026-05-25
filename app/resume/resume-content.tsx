'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { apiClient, ApiError, ApiNotFoundError } from '../../src/lib/api-client';
import type { Resume } from '../../src/types/index';

/**
 * /resume content — fetches the structured resume singleton from
 * GET /api/resume and renders the sections (summary, experience,
 * education, skills, certifications).
 *
 * Client-rendered so admin edits propagate without a rebuild — the
 * resume isn't crawled for first-paint SEO (no canonical text exists
 * yet on a fresh deploy), so a hydration-time render is fine here.
 */

function fmtMonth(s: string | null): string {
  if (!s) return '';
  const [y, m] = s.split('-');
  if (!y || !m) return s;
  const date = new Date(Number.parseInt(y, 10), Number.parseInt(m, 10) - 1, 1);
  return date.toLocaleString('en-US', { month: 'short', year: 'numeric' });
}

function formatRange(start: string | null, end: string | null): string {
  const startStr = fmtMonth(start);
  // "Present" only makes sense as a sibling to a start date; if neither
  // bound is known we render nothing.
  const endStr = end ? fmtMonth(end) : startStr ? 'Present' : '';
  if (!startStr && !endStr) return '';
  if (!startStr) return endStr;
  if (!endStr) return startStr;
  return `${startStr} — ${endStr}`;
}

export function ResumeContent(): JSX.Element {
  const [resume, setResume] = useState<Resume | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await apiClient.getResume();
        if (!cancelled) setResume(r);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiNotFoundError) {
          setResume(null);
        } else {
          setError(err instanceof ApiError ? err.message : 'Unable to load resume.');
        }
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!loaded) {
    return <p className="text-sm text-slate-600 dark:text-slate-400">Loading resume…</p>;
  }
  if (error) {
    return <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>;
  }
  if (!resume) {
    return (
      <p className="text-sm text-slate-600 dark:text-slate-400">
        No resume content yet. Sign in to /admin/resume to add one.
      </p>
    );
  }

  const hasJobs = resume.jobs.length > 0;
  const hasEducation = resume.education.length > 0;
  const hasSkills = resume.skillGroups.length > 0;
  const hasCerts = resume.certifications.length > 0;

  return (
    <article className="space-y-10">
      <header>
        <h1 className="text-3xl font-semibold text-slate-900 dark:text-slate-50">Resume</h1>
        {resume.summary.length > 0 && (
          <p className="mt-3 whitespace-pre-line text-slate-700 dark:text-slate-300">
            {resume.summary}
          </p>
        )}
      </header>

      {hasJobs && (
        <section>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-50">Experience</h2>
          <ol className="mt-4 space-y-6">
            {resume.jobs.map((job, idx) => (
              <li key={idx} className="border-l-2 border-slate-200 pl-4 dark:border-slate-700">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                    {job.title}
                    <span className="font-normal text-slate-600 dark:text-slate-300">
                      {' · '}
                      {job.company}
                    </span>
                  </h3>
                  <span className="text-sm text-slate-500 dark:text-slate-400">
                    {formatRange(job.startDate, job.endDate)}
                  </span>
                </div>
                {job.location.length > 0 && (
                  <p className="text-sm text-slate-500 dark:text-slate-400">{job.location}</p>
                )}
                {job.bullets.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700 dark:text-slate-300">
                    {job.bullets.map((bullet, bi) => (
                      <li key={bi}>{bullet}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      {hasEducation && (
        <section>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-50">Education</h2>
          <ol className="mt-4 space-y-4">
            {resume.education.map((edu, idx) => {
              const range = formatRange(edu.startDate, edu.endDate);
              return (
              <li key={idx} className="border-l-2 border-slate-200 pl-4 dark:border-slate-700">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                    {edu.degree}
                    <span className="font-normal text-slate-600 dark:text-slate-300">
                      {' · '}
                      {edu.school}
                    </span>
                  </h3>
                  {range && (
                    <span className="text-sm text-slate-500 dark:text-slate-400">{range}</span>
                  )}
                </div>
                {edu.location.length > 0 && (
                  <p className="text-sm text-slate-500 dark:text-slate-400">{edu.location}</p>
                )}
                {edu.notes.length > 0 && (
                  <p className="mt-1 text-slate-700 dark:text-slate-300">{edu.notes}</p>
                )}
              </li>
              );
            })}
          </ol>
        </section>
      )}

      {hasSkills && (
        <section>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-50">Skills</h2>
          <dl className="mt-4 space-y-3">
            {resume.skillGroups.map((group, idx) => (
              <div key={idx} className="flex flex-col gap-1 sm:flex-row sm:gap-4">
                <dt className="font-medium text-slate-900 dark:text-slate-50 sm:w-48">
                  {group.category}
                </dt>
                <dd className="text-slate-700 dark:text-slate-300">
                  {group.items.join(' · ')}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {hasCerts && (
        <section>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-50">Certifications</h2>
          <ul className="mt-4 space-y-2">
            {resume.certifications.map((cert, idx) => {
              const dateStr = fmtMonth(cert.date);
              return (
                <li key={idx} className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <span className="font-medium text-slate-900 dark:text-slate-50">
                      {cert.url ? (
                        <Link
                          href={cert.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:underline"
                        >
                          {cert.name}
                        </Link>
                      ) : (
                        cert.name
                      )}
                    </span>
                    <span className="text-slate-600 dark:text-slate-300"> · {cert.issuer}</span>
                  </div>
                  {dateStr && (
                    <span className="text-sm text-slate-500 dark:text-slate-400">{dateStr}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </article>
  );
}
