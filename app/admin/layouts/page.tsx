'use client';

import { useEffect, useState } from 'react';

import { LAYOUTS, LAYOUT_ORDER } from '../../../components/layouts/registry';
import { apiClient, ApiError, ApiNotFoundError } from '../../../src/lib/api-client';
import type { LayoutId, SiteProfile } from '../../../src/types/index';

/**
 * Admin Layouts page — pick the active sitewide layout.
 *
 * Every layout in the registry is rendered as a card.  Each card has
 * its SVG mockup, name, one-line description, "Preview live" link
 * (opens `/?preview-layout=<id>` in a new tab — preview-only, no
 * commit), and "Use this layout" button that writes the chosen id
 * onto the SiteProfile via the existing upsert endpoint.
 *
 * The currently-active layout has a highlighted ring + "Active" badge.
 * Layouts in `themed-only` status get a small note clarifying that
 * the sitewide theme applies but the homepage composition is still
 * the modern one (Phase 2 will replace these with bespoke compositions).
 */

const CACHE_KEY = 'site:profile';

export default function AdminLayoutsPage(): JSX.Element {
  const [profile, setProfile] = useState<SiteProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [pendingId, setPendingId] = useState<LayoutId | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccessId, setSubmitSuccessId] = useState<LayoutId | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const p = await apiClient.getSiteProfile();
        if (!cancelled) setProfile(p);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiNotFoundError) {
          // No profile yet — leave null; admin needs to fill out
          // /admin/profile first before picking a layout would have
          // visible effect, but we still let them browse.
          setProfile(null);
        } else {
          setLoadError(
            err instanceof ApiError ? err.message : 'Unable to load current layout.',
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

  async function applyLayout(layoutId: LayoutId): Promise<void> {
    if (!profile) {
      setSubmitError(
        'Save your /admin/profile first — the layout choice is stored on the profile record.',
      );
      return;
    }
    setSubmitError(null);
    setSubmitSuccessId(null);
    setPendingId(layoutId);
    try {
      const saved = await apiClient.upsertSiteProfile({
        name: profile.name,
        tagline: profile.tagline,
        role: profile.role,
        heroSummary: profile.heroSummary,
        aboutBody: profile.aboutBody,
        githubUrl: profile.githubUrl,
        linkedinUrl: profile.linkedinUrl,
        photoUrl: profile.photoUrl,
        layoutId,
      });
      setProfile(saved);
      // Warm the public-site localStorage cache so the home tab the
      // admin has open elsewhere repaints on next navigation.
      try {
        const g = globalThis as { localStorage?: Storage };
        g.localStorage?.setItem(CACHE_KEY, JSON.stringify(saved));
      } catch {
        // best effort
      }
      setSubmitSuccessId(layoutId);
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : 'Save failed');
    } finally {
      setPendingId(null);
    }
  }

  function previewLayout(layoutId: LayoutId): void {
    const url = `/?preview-layout=${encodeURIComponent(layoutId)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  if (loading) {
    return <p className="text-sm text-slate-600 dark:text-slate-400">Loading layouts…</p>;
  }
  if (loadError) {
    return <p role="alert" className="text-sm text-red-600 dark:text-red-400">{loadError}</p>;
  }

  const activeLayoutId: LayoutId = profile?.layoutId ?? 'modern';

  return (
    <div className="max-w-5xl">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">Layouts</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Pick the sitewide layout for the public site. The active layout determines the homepage
          composition and the theme (colors / typography / spacing) applied to every public page.
          Preview any layout against your real content before committing.
        </p>
        {!profile && (
          <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">
            No saved profile yet. Save your <a className="underline" href="/admin/profile">profile</a>{' '}
            first, then come back here.
          </p>
        )}
        {submitError && (
          <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{submitError}</p>
        )}
      </header>

      <ul
        role="list"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
      >
        {LAYOUT_ORDER.map((id) => {
          const layout = LAYOUTS[id];
          const isActive = id === activeLayoutId;
          const isPending = pendingId === id;
          const justSaved = submitSuccessId === id;
          const Thumbnail = layout.Thumbnail;
          return (
            <li
              key={id}
              className={[
                'flex flex-col overflow-hidden rounded-lg border bg-white shadow-sm transition dark:bg-slate-900',
                isActive
                  ? 'border-slate-900 ring-2 ring-slate-900 dark:border-slate-50 dark:ring-slate-50'
                  : 'border-slate-200 dark:border-slate-800',
              ].join(' ')}
            >
              <div className="aspect-[16/10] bg-slate-100 dark:bg-slate-950">
                <Thumbnail />
              </div>
              <div className="flex flex-1 flex-col gap-3 p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                    {layout.name}
                  </h2>
                  {isActive && (
                    <span className="inline-flex items-center rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white dark:bg-slate-50 dark:text-slate-900">
                      Active
                    </span>
                  )}
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-400">{layout.description}</p>
                {layout.status === 'themed-only' && (
                  <p className="text-[11px] italic text-slate-500 dark:text-slate-500">
                    Phase 1: theme applies sitewide; homepage composition matches Modern. Bespoke
                    homepage layout coming in Phase 2.
                  </p>
                )}
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => previewLayout(id)}
                    className="inline-flex items-center rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Preview live ↗
                  </button>
                  {!isActive && (
                    <button
                      type="button"
                      onClick={() => applyLayout(id)}
                      disabled={isPending || !profile}
                      className="inline-flex items-center rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-50 dark:text-slate-900 dark:hover:bg-slate-200"
                    >
                      {isPending ? 'Saving…' : 'Use this layout'}
                    </button>
                  )}
                  {justSaved && (
                    <span role="status" className="text-xs text-green-600 dark:text-green-400">
                      Layout updated.
                    </span>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
