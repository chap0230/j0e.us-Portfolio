'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { ThemeToggle } from './theme-toggle';
import { SITE_BRAND } from '../src/lib/site-config';

/**
 * Nav — top-level site navigation.
 *
 * Renders the site brand, public navigation links, and the theme toggle.
 *
 * Implements:
 * - Requirement 1.8: site navigation includes a visible theme toggle control,
 *   displayed at all times regardless of the active theme. The {@link ThemeToggle}
 *   button is rendered inside the same `<nav>` and is not hidden by any breakpoint
 *   or theme-conditional class.
 * - Requirement 12.6: uses the semantic `<nav>` element (with `aria-label="Primary"`
 *   to distinguish it from any other navigation landmarks added later, e.g. an
 *   admin sidebar).
 * - Requirement 13.3: every interactive element (each `<Link>` and the embedded
 *   `<ThemeToggle>` button) renders a visible focus ring via Tailwind's
 *   `focus-visible:ring-2 focus-visible:ring-offset-2` utilities, giving keyboard
 *   users a clear focus indicator with sufficient contrast.
 *
 * Marked `'use client'` so we can read the active route via `usePathname` and
 * apply an `aria-current="page"` attribute plus a stronger visual style to the
 * matching link. The embedded `ThemeToggle` is also a client component, so the
 * extra cost of marking this as a client component is negligible.
 */

interface NavLink {
  href: string;
  label: string;
}

const NAV_LINKS: readonly NavLink[] = [
  { href: '/about', label: 'About' },
  { href: '/resume', label: 'Resume' },
  { href: '/blog', label: 'Blog' },
  { href: '/series', label: 'Series' },
];

/**
 * Returns true when {@link pathname} is "owned" by the given nav link.
 * Matches either the exact path or any descendant path (e.g. `/blog/foo`
 * keeps the Blog link active).  The brand link `/` is handled separately.
 */
function isActiveLink(pathname: string | null, href: string): boolean {
  if (pathname == null) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function Nav(): JSX.Element {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Primary"
      className="border-b border-border"
    >
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4">
        {/* Brand / home shortcut. Reuses the same focus-ring utilities as the
            other links so keyboard users see a consistent indicator
            (Requirement 13.3). The `inline-flex min-h-[44px] items-center`
            stack guarantees a ≥44×44 CSS-pixel touch target on mobile, per
            Requirement 1.5. */}
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center rounded-md px-2 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
        >
          {SITE_BRAND.short}
        </Link>

        <div className="flex items-center gap-2 sm:gap-4">
          <ul className="flex items-center gap-1 sm:gap-2">
            {NAV_LINKS.map((link) => {
              const active = isActiveLink(pathname, link.href);
              return (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    aria-current={active ? 'page' : undefined}
                    className={[
                      'inline-flex min-h-[44px] items-center rounded-md px-3 py-2 text-sm transition-colors',
                      'hover:bg-black/5 dark:hover:bg-white/10',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
                      active
                        ? 'font-semibold text-fg'
                        : 'text-fg-muted',
                    ].join(' ')}
                  >
                    {link.label}
                  </Link>
                </li>
              );
            })}
          </ul>

          {/* Theme toggle is always rendered (Requirement 1.8). */}
          <ThemeToggle />
        </div>
      </div>
    </nav>
  );
}
