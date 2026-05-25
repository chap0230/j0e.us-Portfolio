import { SITE_OWNER } from '../src/lib/site-config';

/**
 * Footer — minimal placeholder used by the root layout.
 *
 * Renders the semantic <footer> element required by Requirement 12.6 and
 * displays the site owner's copyright.  The owner name comes from
 * `src/lib/site-config.ts`; forks change one constant there to update
 * every page on the site.
 */
export function Footer(): JSX.Element {
  const year = new Date().getFullYear();
  return (
    <footer className="border-t border-border">
      <div className="mx-auto max-w-5xl px-4 py-6 text-sm text-slate-600 dark:text-slate-400">
        © {year} {SITE_OWNER.name}
      </div>
    </footer>
  );
}
