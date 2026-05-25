'use client';

import { useEffect, useState, type FormEvent } from 'react';

import { apiClient, ApiError, ApiNotFoundError } from '../../../src/lib/api-client';
import type {
  ResumeCertification,
  ResumeEducation,
  ResumeInput,
  ResumeJob,
  ResumeSkillGroupBlock,
} from '../../../src/types/index';

/**
 * Admin Resume page — edit the singleton structured resume.
 *
 * Sections (each independently add/remove/reorder):
 *   - Summary
 *   - Experience (jobs)
 *   - Education
 *   - Skill groups
 *   - Certifications
 *
 * Public /resume page reads GET /api/resume and renders these sections.
 */

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

const inputClass =
  'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50';
const labelClass = 'mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200';
const errorTextClass = 'mt-1 text-xs text-red-600 dark:text-red-400';
const sectionClass =
  'rounded-md border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900';
const subSectionHeading = 'text-lg font-semibold text-slate-900 dark:text-slate-50';
const subEntryClass =
  'rounded-md border border-slate-200 p-3 dark:border-slate-800';
const removeButtonClass =
  'text-xs text-red-600 underline hover:no-underline dark:text-red-400';
const addButtonClass =
  'mt-2 inline-flex items-center rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800';

function emptyJob(): ResumeJob {
  return {
    title: '',
    company: '',
    location: '',
    startDate: '',
    endDate: null,
    bullets: [''],
  };
}
function emptyEducation(): ResumeEducation {
  return {
    degree: '',
    school: '',
    location: '',
    startDate: null,
    endDate: null,
    notes: '',
  };
}
function emptySkillGroup(): ResumeSkillGroupBlock {
  return { category: '', items: [''] };
}
function emptyCert(): ResumeCertification {
  return { name: '', issuer: '', date: null, url: null };
}

interface FormState {
  summary: string;
  jobs: ResumeJob[];
  education: ResumeEducation[];
  skillGroups: ResumeSkillGroupBlock[];
  certifications: ResumeCertification[];
}

const EMPTY_FORM: FormState = {
  summary: '',
  jobs: [],
  education: [],
  skillGroups: [],
  certifications: [],
};

function checkMonth(value: string, required: boolean): string | null {
  if (value === '' || value === null) return required ? 'YYYY-MM required' : null;
  if (!MONTH_PATTERN.test(value)) return 'Use YYYY-MM format';
  return null;
}

export default function AdminResumePage(): JSX.Element {
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const resume = await apiClient.getResume();
        if (cancelled) return;
        setForm({
          summary: resume.summary,
          jobs: resume.jobs.map((j) => ({ ...j, bullets: [...j.bullets] })),
          education: resume.education.map((e) => ({ ...e })),
          skillGroups: resume.skillGroups.map((s) => ({ ...s, items: [...s.items] })),
          certifications: resume.certifications.map((c) => ({ ...c })),
        });
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiNotFoundError) {
          setForm(EMPTY_FORM);
        } else {
          setLoadError(
            err instanceof ApiError ? err.message : 'Unable to load resume right now.',
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function validate(state: FormState): Record<string, string> {
    const errors: Record<string, string> = {};
    state.jobs.forEach((j, i) => {
      if (!j.title.trim()) errors[`jobs[${i}].title`] = 'Title required';
      if (!j.company.trim()) errors[`jobs[${i}].company`] = 'Company required';
      const s = checkMonth(j.startDate, true);
      if (s) errors[`jobs[${i}].startDate`] = s;
      if (j.endDate !== null && j.endDate.length > 0) {
        const e = checkMonth(j.endDate, false);
        if (e) errors[`jobs[${i}].endDate`] = e;
      }
      j.bullets.forEach((b, bi) => {
        if (!b.trim()) errors[`jobs[${i}].bullets[${bi}]`] = 'Bullet cannot be empty';
      });
    });
    state.education.forEach((edu, i) => {
      if (!edu.degree.trim()) errors[`education[${i}].degree`] = 'Degree required';
      if (!edu.school.trim()) errors[`education[${i}].school`] = 'School required';
      if (edu.startDate && edu.startDate.length > 0) {
        const s = checkMonth(edu.startDate, false);
        if (s) errors[`education[${i}].startDate`] = s;
      }
      if (edu.endDate !== null && edu.endDate.length > 0) {
        const e = checkMonth(edu.endDate, false);
        if (e) errors[`education[${i}].endDate`] = e;
      }
    });
    state.skillGroups.forEach((g, i) => {
      if (!g.category.trim()) errors[`skillGroups[${i}].category`] = 'Category required';
      if (g.items.length === 0) errors[`skillGroups[${i}].items`] = 'At least one skill';
      g.items.forEach((it, ii) => {
        if (!it.trim()) errors[`skillGroups[${i}].items[${ii}]`] = 'Skill cannot be empty';
      });
    });
    state.certifications.forEach((c, i) => {
      if (!c.name.trim()) errors[`certifications[${i}].name`] = 'Name required';
      if (!c.issuer.trim()) errors[`certifications[${i}].issuer`] = 'Issuer required';
      if (c.date && c.date.length > 0) {
        const d = checkMonth(c.date, false);
        if (d) errors[`certifications[${i}].date`] = d;
      }
      if (c.url && c.url.length > 0) {
        try {
          const u = new URL(c.url);
          if (u.protocol !== 'https:') errors[`certifications[${i}].url`] = 'Must use https://';
        } catch {
          errors[`certifications[${i}].url`] = 'Invalid URL';
        }
      }
    });
    return errors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (submitting) return;
    setSubmitError(null);
    setSubmitSuccess(false);

    const errors = validate(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      const input: ResumeInput = {
        summary: form.summary.trim(),
        jobs: form.jobs.map((j) => ({
          ...j,
          title: j.title.trim(),
          company: j.company.trim(),
          location: j.location.trim(),
          startDate: j.startDate,
          endDate: j.endDate && j.endDate.length > 0 ? j.endDate : null,
          bullets: j.bullets.map((b) => b.trim()).filter((b) => b.length > 0),
        })),
        education: form.education.map((e) => ({
          ...e,
          degree: e.degree.trim(),
          school: e.school.trim(),
          location: e.location.trim(),
          startDate: e.startDate && e.startDate.length > 0 ? e.startDate : null,
          endDate: e.endDate && e.endDate.length > 0 ? e.endDate : null,
          notes: e.notes.trim(),
        })),
        skillGroups: form.skillGroups.map((g) => ({
          category: g.category.trim(),
          items: g.items.map((i) => i.trim()).filter((i) => i.length > 0),
        })),
        certifications: form.certifications.map((c) => ({
          ...c,
          name: c.name.trim(),
          issuer: c.issuer.trim(),
          date: c.date && c.date.length > 0 ? c.date : null,
          url: c.url && c.url.length > 0 ? c.url : null,
        })),
      };
      await apiClient.upsertResume(input);
      setSubmitSuccess(true);
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : 'Save failed');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <p className="text-sm text-slate-600 dark:text-slate-400">Loading resume…</p>;
  if (loadError) return <p role="alert" className={errorTextClass}>{loadError}</p>;

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">Resume</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Edits appear on the public /resume page within seconds of saving.
      </p>

      <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-6">
        <section className={sectionClass}>
          <label htmlFor="resume-summary" className={labelClass}>Summary</label>
          <textarea
            id="resume-summary"
            rows={4}
            value={form.summary}
            onChange={(e) => setForm({ ...form, summary: e.target.value })}
            disabled={submitting}
            className={inputClass}
          />
        </section>

        <section className={sectionClass}>
          <h2 className={subSectionHeading}>Experience</h2>
          <div className="mt-3 space-y-3">
            {form.jobs.map((job, idx) => (
              <div key={idx} className={subEntryClass}>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className={labelClass}>Title</label>
                    <input
                      className={inputClass}
                      value={job.title}
                      onChange={(e) => {
                        const next = [...form.jobs];
                        next[idx] = { ...job, title: e.target.value };
                        setForm({ ...form, jobs: next });
                      }}
                      disabled={submitting}
                    />
                    {fieldErrors[`jobs[${idx}].title`] && (
                      <p className={errorTextClass}>{fieldErrors[`jobs[${idx}].title`]}</p>
                    )}
                  </div>
                  <div>
                    <label className={labelClass}>Company</label>
                    <input
                      className={inputClass}
                      value={job.company}
                      onChange={(e) => {
                        const next = [...form.jobs];
                        next[idx] = { ...job, company: e.target.value };
                        setForm({ ...form, jobs: next });
                      }}
                      disabled={submitting}
                    />
                    {fieldErrors[`jobs[${idx}].company`] && (
                      <p className={errorTextClass}>{fieldErrors[`jobs[${idx}].company`]}</p>
                    )}
                  </div>
                  <div>
                    <label className={labelClass}>Location</label>
                    <input
                      className={inputClass}
                      value={job.location}
                      onChange={(e) => {
                        const next = [...form.jobs];
                        next[idx] = { ...job, location: e.target.value };
                        setForm({ ...form, jobs: next });
                      }}
                      disabled={submitting}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className={labelClass}>Start (YYYY-MM)</label>
                      <input
                        className={inputClass}
                        placeholder="2022-01"
                        value={job.startDate}
                        onChange={(e) => {
                          const next = [...form.jobs];
                          next[idx] = { ...job, startDate: e.target.value };
                          setForm({ ...form, jobs: next });
                        }}
                        disabled={submitting}
                      />
                      {fieldErrors[`jobs[${idx}].startDate`] && (
                        <p className={errorTextClass}>{fieldErrors[`jobs[${idx}].startDate`]}</p>
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>End (blank = present)</label>
                      <input
                        className={inputClass}
                        placeholder="2024-05"
                        value={job.endDate ?? ''}
                        onChange={(e) => {
                          const next = [...form.jobs];
                          next[idx] = { ...job, endDate: e.target.value || null };
                          setForm({ ...form, jobs: next });
                        }}
                        disabled={submitting}
                      />
                      {fieldErrors[`jobs[${idx}].endDate`] && (
                        <p className={errorTextClass}>{fieldErrors[`jobs[${idx}].endDate`]}</p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-3">
                  <label className={labelClass}>Bullets</label>
                  <div className="space-y-2">
                    {job.bullets.map((bullet, bi) => (
                      <div key={bi} className="flex gap-2">
                        <textarea
                          className={inputClass}
                          rows={2}
                          value={bullet}
                          onChange={(e) => {
                            const next = [...form.jobs];
                            const bullets = [...job.bullets];
                            bullets[bi] = e.target.value;
                            next[idx] = { ...job, bullets };
                            setForm({ ...form, jobs: next });
                          }}
                          disabled={submitting}
                        />
                        <button
                          type="button"
                          className={removeButtonClass}
                          onClick={() => {
                            const next = [...form.jobs];
                            const bullets = job.bullets.filter((_, i) => i !== bi);
                            next[idx] = { ...job, bullets: bullets.length ? bullets : [''] };
                            setForm({ ...form, jobs: next });
                          }}
                          disabled={submitting}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                    {Object.keys(fieldErrors)
                      .filter((k) => k.startsWith(`jobs[${idx}].bullets`))
                      .slice(0, 1)
                      .map((k) => (
                        <p key={k} className={errorTextClass}>{fieldErrors[k]}</p>
                      ))}
                  </div>
                  <button
                    type="button"
                    className={addButtonClass}
                    onClick={() => {
                      const next = [...form.jobs];
                      next[idx] = { ...job, bullets: [...job.bullets, ''] };
                      setForm({ ...form, jobs: next });
                    }}
                    disabled={submitting}
                  >
                    + Add bullet
                  </button>
                </div>

                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    className={removeButtonClass}
                    onClick={() => setForm({ ...form, jobs: form.jobs.filter((_, i) => i !== idx) })}
                    disabled={submitting}
                  >
                    Remove job
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            className={addButtonClass}
            onClick={() => setForm({ ...form, jobs: [...form.jobs, emptyJob()] })}
            disabled={submitting}
          >
            + Add job
          </button>
        </section>

        <section className={sectionClass}>
          <h2 className={subSectionHeading}>Education</h2>
          <div className="mt-3 space-y-3">
            {form.education.map((edu, idx) => (
              <div key={idx} className={subEntryClass}>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className={labelClass}>Degree</label>
                    <input
                      className={inputClass}
                      value={edu.degree}
                      onChange={(e) => {
                        const next = [...form.education];
                        next[idx] = { ...edu, degree: e.target.value };
                        setForm({ ...form, education: next });
                      }}
                      disabled={submitting}
                    />
                    {fieldErrors[`education[${idx}].degree`] && (
                      <p className={errorTextClass}>{fieldErrors[`education[${idx}].degree`]}</p>
                    )}
                  </div>
                  <div>
                    <label className={labelClass}>School</label>
                    <input
                      className={inputClass}
                      value={edu.school}
                      onChange={(e) => {
                        const next = [...form.education];
                        next[idx] = { ...edu, school: e.target.value };
                        setForm({ ...form, education: next });
                      }}
                      disabled={submitting}
                    />
                    {fieldErrors[`education[${idx}].school`] && (
                      <p className={errorTextClass}>{fieldErrors[`education[${idx}].school`]}</p>
                    )}
                  </div>
                  <div>
                    <label className={labelClass}>Location</label>
                    <input
                      className={inputClass}
                      value={edu.location}
                      onChange={(e) => {
                        const next = [...form.education];
                        next[idx] = { ...edu, location: e.target.value };
                        setForm({ ...form, education: next });
                      }}
                      disabled={submitting}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className={labelClass}>Start (optional)</label>
                      <input
                        className={inputClass}
                        placeholder="2018-09"
                        value={edu.startDate ?? ''}
                        onChange={(e) => {
                          const next = [...form.education];
                          next[idx] = { ...edu, startDate: e.target.value || null };
                          setForm({ ...form, education: next });
                        }}
                        disabled={submitting}
                      />
                      {fieldErrors[`education[${idx}].startDate`] && (
                        <p className={errorTextClass}>{fieldErrors[`education[${idx}].startDate`]}</p>
                      )}
                    </div>
                    <div>
                      <label className={labelClass}>End (optional)</label>
                      <input
                        className={inputClass}
                        placeholder="2022-05"
                        value={edu.endDate ?? ''}
                        onChange={(e) => {
                          const next = [...form.education];
                          next[idx] = { ...edu, endDate: e.target.value || null };
                          setForm({ ...form, education: next });
                        }}
                        disabled={submitting}
                      />
                    </div>
                  </div>
                </div>
                <div className="mt-3">
                  <label className={labelClass}>Notes</label>
                  <textarea
                    className={inputClass}
                    rows={2}
                    value={edu.notes}
                    onChange={(e) => {
                      const next = [...form.education];
                      next[idx] = { ...edu, notes: e.target.value };
                      setForm({ ...form, education: next });
                    }}
                    disabled={submitting}
                  />
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    className={removeButtonClass}
                    onClick={() =>
                      setForm({ ...form, education: form.education.filter((_, i) => i !== idx) })
                    }
                    disabled={submitting}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            className={addButtonClass}
            onClick={() =>
              setForm({ ...form, education: [...form.education, emptyEducation()] })
            }
            disabled={submitting}
          >
            + Add education
          </button>
        </section>

        <section className={sectionClass}>
          <h2 className={subSectionHeading}>Skills</h2>
          <div className="mt-3 space-y-3">
            {form.skillGroups.map((group, idx) => (
              <div key={idx} className={subEntryClass}>
                <div>
                  <label className={labelClass}>Category</label>
                  <input
                    className={inputClass}
                    value={group.category}
                    onChange={(e) => {
                      const next = [...form.skillGroups];
                      next[idx] = { ...group, category: e.target.value };
                      setForm({ ...form, skillGroups: next });
                    }}
                    disabled={submitting}
                  />
                  {fieldErrors[`skillGroups[${idx}].category`] && (
                    <p className={errorTextClass}>{fieldErrors[`skillGroups[${idx}].category`]}</p>
                  )}
                </div>
                <div className="mt-3">
                  <label className={labelClass}>Skills (one per line)</label>
                  <textarea
                    className={inputClass}
                    rows={4}
                    value={group.items.join('\n')}
                    onChange={(e) => {
                      const next = [...form.skillGroups];
                      next[idx] = {
                        ...group,
                        items: e.target.value.split('\n').map((s) => s),
                      };
                      setForm({ ...form, skillGroups: next });
                    }}
                    disabled={submitting}
                  />
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    className={removeButtonClass}
                    onClick={() =>
                      setForm({
                        ...form,
                        skillGroups: form.skillGroups.filter((_, i) => i !== idx),
                      })
                    }
                    disabled={submitting}
                  >
                    Remove group
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            className={addButtonClass}
            onClick={() =>
              setForm({ ...form, skillGroups: [...form.skillGroups, emptySkillGroup()] })
            }
            disabled={submitting}
          >
            + Add skill group
          </button>
        </section>

        <section className={sectionClass}>
          <h2 className={subSectionHeading}>Certifications</h2>
          <div className="mt-3 space-y-3">
            {form.certifications.map((cert, idx) => (
              <div key={idx} className={subEntryClass}>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className={labelClass}>Name</label>
                    <input
                      className={inputClass}
                      value={cert.name}
                      onChange={(e) => {
                        const next = [...form.certifications];
                        next[idx] = { ...cert, name: e.target.value };
                        setForm({ ...form, certifications: next });
                      }}
                      disabled={submitting}
                    />
                    {fieldErrors[`certifications[${idx}].name`] && (
                      <p className={errorTextClass}>{fieldErrors[`certifications[${idx}].name`]}</p>
                    )}
                  </div>
                  <div>
                    <label className={labelClass}>Issuer</label>
                    <input
                      className={inputClass}
                      value={cert.issuer}
                      onChange={(e) => {
                        const next = [...form.certifications];
                        next[idx] = { ...cert, issuer: e.target.value };
                        setForm({ ...form, certifications: next });
                      }}
                      disabled={submitting}
                    />
                    {fieldErrors[`certifications[${idx}].issuer`] && (
                      <p className={errorTextClass}>{fieldErrors[`certifications[${idx}].issuer`]}</p>
                    )}
                  </div>
                  <div>
                    <label className={labelClass}>Date (optional)</label>
                    <input
                      className={inputClass}
                      placeholder="2024-03"
                      value={cert.date ?? ''}
                      onChange={(e) => {
                        const next = [...form.certifications];
                        next[idx] = { ...cert, date: e.target.value || null };
                        setForm({ ...form, certifications: next });
                      }}
                      disabled={submitting}
                    />
                    {fieldErrors[`certifications[${idx}].date`] && (
                      <p className={errorTextClass}>{fieldErrors[`certifications[${idx}].date`]}</p>
                    )}
                  </div>
                  <div>
                    <label className={labelClass}>URL (optional)</label>
                    <input
                      className={inputClass}
                      type="url"
                      value={cert.url ?? ''}
                      onChange={(e) => {
                        const next = [...form.certifications];
                        next[idx] = { ...cert, url: e.target.value || null };
                        setForm({ ...form, certifications: next });
                      }}
                      disabled={submitting}
                    />
                    {fieldErrors[`certifications[${idx}].url`] && (
                      <p className={errorTextClass}>{fieldErrors[`certifications[${idx}].url`]}</p>
                    )}
                  </div>
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    className={removeButtonClass}
                    onClick={() =>
                      setForm({
                        ...form,
                        certifications: form.certifications.filter((_, i) => i !== idx),
                      })
                    }
                    disabled={submitting}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            className={addButtonClass}
            onClick={() =>
              setForm({ ...form, certifications: [...form.certifications, emptyCert()] })
            }
            disabled={submitting}
          >
            + Add certification
          </button>
        </section>

        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-50 dark:text-slate-900 dark:hover:bg-slate-200"
          >
            {submitting ? 'Saving…' : 'Save resume'}
          </button>
          {submitSuccess && (
            <span role="status" className="text-sm text-green-600 dark:text-green-400">
              Saved.
            </span>
          )}
        </div>
        {submitError && (
          <p role="alert" className={errorTextClass}>{submitError}</p>
        )}
      </form>
    </div>
  );
}
