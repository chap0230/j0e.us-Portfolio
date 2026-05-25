'use client';

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';

import { apiClient, ApiError, ApiNotFoundError } from '../../../src/lib/api-client';
import type { LayoutId, SiteProfileInput } from '../../../src/types/index';

/**
 * Admin Profile page — edit the singleton site profile (hero blurb, about
 * body, social links, photo).  The public site (Hero + About + /about page)
 * fetches GET /api/profile at runtime and overlays the build-time defaults
 * from site-config.ts with whatever is saved here.
 *
 * Photo upload uses a presigned-URL round-trip: the form POSTs
 * /api/admin/uploads/presign, then PUTs the file directly to S3 from the
 * browser, then stores the returned publicUrl as `photoUrl` on save.  The
 * seed never goes through any third-party service.
 */

interface ProfileFormState {
  name: string;
  tagline: string;
  role: string;
  heroSummary: string;
  aboutBody: string;
  githubUrl: string;
  linkedinUrl: string;
  photoUrl: string;
  // Layout id is managed by the /admin/layouts page; we just round-trip it
  // here so a profile save doesn't clobber whatever layout is active.
  layoutId: LayoutId;
}

const EMPTY: ProfileFormState = {
  name: '',
  tagline: '',
  role: '',
  heroSummary: '',
  aboutBody: '',
  githubUrl: '',
  linkedinUrl: '',
  photoUrl: '',
  layoutId: 'modern',
};

const ALLOWED_PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_PHOTO_BYTES = 2_000_000;

const inputClass =
  'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50';
const labelClass = 'mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200';
const errorTextClass = 'mt-1 text-xs text-red-600 dark:text-red-400';

export default function AdminProfilePage(): JSX.Element {
  const [form, setForm] = useState<ProfileFormState>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof ProfileFormState, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const profile = await apiClient.getSiteProfile();
        if (cancelled) return;
        setForm({
          name: profile.name,
          tagline: profile.tagline,
          role: profile.role,
          heroSummary: profile.heroSummary,
          aboutBody: profile.aboutBody,
          githubUrl: profile.githubUrl,
          linkedinUrl: profile.linkedinUrl,
          photoUrl: profile.photoUrl ?? '',
          layoutId: profile.layoutId ?? 'modern',
        });
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiNotFoundError) {
          // First-time use — leave the form empty so the admin can fill
          // it in with their own values.
          setForm(EMPTY);
        } else {
          setLoadError(
            err instanceof ApiError ? err.message : 'Unable to load profile right now.',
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

  function validate(state: ProfileFormState): Partial<Record<keyof ProfileFormState, string>> {
    const errors: Partial<Record<keyof ProfileFormState, string>> = {};
    if (state.name.trim().length === 0) errors.name = 'Name is required';
    if (state.tagline.trim().length === 0) errors.tagline = 'Tagline is required';
    if (state.role.trim().length === 0) errors.role = 'Role is required';
    if (state.heroSummary.trim().length === 0) errors.heroSummary = 'Hero summary is required';
    if (state.aboutBody.trim().length === 0) errors.aboutBody = 'About body is required';

    const checkHttps = (field: keyof ProfileFormState, value: string): string | null => {
      if (value.trim().length === 0) return `${String(field)} is required`;
      try {
        const u = new URL(value);
        if (u.protocol !== 'https:') return `${String(field)} must use https://`;
      } catch {
        return `${String(field)} must be a valid URL`;
      }
      return null;
    };
    const gh = checkHttps('githubUrl', state.githubUrl);
    if (gh) errors.githubUrl = gh;
    const li = checkHttps('linkedinUrl', state.linkedinUrl);
    if (li) errors.linkedinUrl = li;

    // photoUrl is optional. If present must be /assets/... or https://...
    if (state.photoUrl.trim().length > 0) {
      if (!state.photoUrl.startsWith('/assets/')) {
        try {
          const u = new URL(state.photoUrl);
          if (u.protocol !== 'https:') errors.photoUrl = 'Photo URL must use https:// or be /assets/...';
        } catch {
          errors.photoUrl = 'Photo URL must be a valid URL or /assets/... path';
        }
      }
    }

    return errors;
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = ''; // allow re-selecting the same file
    if (!file) return;

    setUploadError(null);
    if (!ALLOWED_PHOTO_TYPES.has(file.type)) {
      setUploadError('Photo must be a JPEG, PNG, or WebP image');
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setUploadError(`Photo must be ${MAX_PHOTO_BYTES.toLocaleString()} bytes or smaller`);
      return;
    }

    setUploading(true);
    try {
      const presign = await apiClient.createPresignedUpload({
        kind: 'profile-photo',
        contentType: file.type,
        contentLength: file.size,
      });
      const res = await fetch(presign.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!res.ok) {
        throw new Error(`Upload failed: ${res.status} ${res.statusText}`);
      }
      // Cache-buster on the stored URL so the browser pulls the new photo
      // even when the key is identical to the previous one.
      const bust = Date.now();
      setForm((prev) => ({
        ...prev,
        photoUrl: `${presign.publicUrl}?v=${bust}`,
      }));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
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
      const input: SiteProfileInput = {
        name: form.name.trim(),
        tagline: form.tagline.trim(),
        role: form.role.trim(),
        heroSummary: form.heroSummary.trim(),
        aboutBody: form.aboutBody.trim(),
        githubUrl: form.githubUrl.trim(),
        linkedinUrl: form.linkedinUrl.trim(),
        photoUrl: form.photoUrl.trim() || null,
        layoutId: form.layoutId,
      };
      const saved = await apiClient.upsertSiteProfile(input);
      // Warm the public-site localStorage cache with the freshly-saved
      // profile so visiting `/`, `/about/`, etc. doesn't flash the
      // build-time defaults before the API refresh catches up.
      try {
        const g = globalThis as { localStorage?: Storage };
        g.localStorage?.setItem('site:profile', JSON.stringify(saved));
      } catch {
        // Ignore quota/private-mode errors — caching is best-effort.
      }
      setSubmitSuccess(true);
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : 'Save failed');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <p className="text-sm text-slate-600 dark:text-slate-400">Loading profile…</p>;
  }
  if (loadError) {
    return <p role="alert" className={errorTextClass}>{loadError}</p>;
  }

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">Profile</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Edits here appear on the public Home, About, and Resume pages within seconds of saving.
      </p>

      <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
        <div>
          <label htmlFor="profile-name" className={labelClass}>Name</label>
          <input
            id="profile-name"
            type="text"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            disabled={submitting}
            className={inputClass}
          />
          {fieldErrors.name && <p className={errorTextClass}>{fieldErrors.name}</p>}
        </div>

        <div>
          <label htmlFor="profile-tagline" className={labelClass}>Tagline</label>
          <input
            id="profile-tagline"
            type="text"
            value={form.tagline}
            onChange={(e) => setForm({ ...form, tagline: e.target.value })}
            disabled={submitting}
            className={inputClass}
          />
          {fieldErrors.tagline && <p className={errorTextClass}>{fieldErrors.tagline}</p>}
        </div>

        <div>
          <label htmlFor="profile-role" className={labelClass}>Role</label>
          <input
            id="profile-role"
            type="text"
            value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value })}
            disabled={submitting}
            className={inputClass}
          />
          {fieldErrors.role && <p className={errorTextClass}>{fieldErrors.role}</p>}
        </div>

        <div>
          <label htmlFor="profile-hero" className={labelClass}>
            Hero summary <span className="text-slate-400">(shown on Home + About)</span>
          </label>
          <textarea
            id="profile-hero"
            rows={4}
            value={form.heroSummary}
            onChange={(e) => setForm({ ...form, heroSummary: e.target.value })}
            disabled={submitting}
            className={inputClass}
          />
          {fieldErrors.heroSummary && <p className={errorTextClass}>{fieldErrors.heroSummary}</p>}
        </div>

        <div>
          <label htmlFor="profile-about" className={labelClass}>
            About body <span className="text-slate-400">(shown on /about — supports multiple paragraphs separated by blank lines)</span>
          </label>
          <textarea
            id="profile-about"
            rows={8}
            value={form.aboutBody}
            onChange={(e) => setForm({ ...form, aboutBody: e.target.value })}
            disabled={submitting}
            className={inputClass}
          />
          {fieldErrors.aboutBody && <p className={errorTextClass}>{fieldErrors.aboutBody}</p>}
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="profile-github" className={labelClass}>GitHub URL</label>
            <input
              id="profile-github"
              type="url"
              value={form.githubUrl}
              onChange={(e) => setForm({ ...form, githubUrl: e.target.value })}
              disabled={submitting}
              className={inputClass}
            />
            {fieldErrors.githubUrl && <p className={errorTextClass}>{fieldErrors.githubUrl}</p>}
          </div>
          <div>
            <label htmlFor="profile-linkedin" className={labelClass}>LinkedIn URL</label>
            <input
              id="profile-linkedin"
              type="url"
              value={form.linkedinUrl}
              onChange={(e) => setForm({ ...form, linkedinUrl: e.target.value })}
              disabled={submitting}
              className={inputClass}
            />
            {fieldErrors.linkedinUrl && <p className={errorTextClass}>{fieldErrors.linkedinUrl}</p>}
          </div>
        </div>

        <div>
          <p className={labelClass}>Photo</p>
          <div className="flex items-start gap-4">
            {form.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={form.photoUrl}
                alt="Profile preview"
                width={120}
                height={120}
                className="h-[120px] w-[120px] rounded-full object-cover ring-1 ring-slate-200 dark:ring-slate-800"
              />
            ) : (
              <div
                aria-label="No photo selected"
                className="flex h-[120px] w-[120px] items-center justify-center rounded-full bg-slate-100 text-xs text-slate-500 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700"
              >
                No photo
              </div>
            )}
            <div className="flex flex-col gap-2">
              <input
                ref={fileInputRef}
                id="profile-photo-file"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                disabled={uploading || submitting}
                className="block text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-900 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-white hover:file:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60 dark:text-slate-300 dark:file:bg-slate-50 dark:file:text-slate-900 dark:hover:file:bg-slate-200"
              />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                JPEG, PNG, or WebP. Max 2 MB. Replaces any existing photo.
              </p>
              {uploading && <p className="text-xs text-slate-600 dark:text-slate-300">Uploading…</p>}
              {uploadError && <p className={errorTextClass}>{uploadError}</p>}
              {form.photoUrl && (
                <button
                  type="button"
                  onClick={() => setForm({ ...form, photoUrl: '' })}
                  disabled={submitting || uploading}
                  className="self-start text-xs text-red-600 underline hover:no-underline dark:text-red-400"
                >
                  Remove photo
                </button>
              )}
            </div>
          </div>
          {fieldErrors.photoUrl && <p className={errorTextClass}>{fieldErrors.photoUrl}</p>}
        </div>

        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={submitting || uploading}
            className="inline-flex items-center rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-50 dark:text-slate-900 dark:hover:bg-slate-200"
          >
            {submitting ? 'Saving…' : 'Save profile'}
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
