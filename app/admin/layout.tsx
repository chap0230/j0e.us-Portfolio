'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

import { isAuthenticated, signOut } from '../../src/lib/auth';

/**
 * Admin layout — auth guard plus sidebar navigation.
 *
 * Wraps every page under `/admin` (except `/admin/login`) in a sidebar
 * navigation and an authentication guard:
 *
 *  - On mount, calls {@link isAuthenticated}. If the check fails (no token,
 *    expired token, or running during SSR), the layout immediately redirects
 *    to `/admin/login` via `router.replace` and renders nothing in the
 *    interim. This prevents a flash of admin content for unauthenticated
 *    visitors (Requirement 9.1).
 *  - The login page at `/admin/login` is rendered through this same layout,
 *    so we explicitly bypass the guard when `pathname === '/admin/login'`.
 *    Without this bypass the login page would redirect to itself in a loop.
 *
 * The sidebar (Requirement 9.11) presents the five admin sections — Posts,
 * Projects, Publications, Talks, Skills — and a "Sign out" control. The
 * active route is marked via `aria-current="page"` plus a stronger visual
 * style, mirroring the pattern used by the public {@link
 * '../../components/nav.tsx' Nav}. Every link/button gets a visible focus
 * ring (`focus-visible:ring-2`) for keyboard users (Requirement 13.3).
 *
 * Static export note: this site uses `next export` (see `next.config.mjs`),
 * so every page under `/admin` is pre-rendered as static HTML. The auth
 * guard therefore runs entirely on the client after hydration — there is no
 * server-side redirect, and the `'use client'` directive is required.
 *
 * Requirements: 9.1, 9.11
 */

interface AdminNavLink {
  href: string;
  label: string;
}

const ADMIN_NAV_LINKS: readonly AdminNavLink[] = [
  { href: '/admin/profile', label: 'Profile' },
  { href: '/admin/layouts', label: 'Layouts' },
  { href: '/admin/resume', label: 'Resume' },
  { href: '/admin', label: 'Posts' },
  { href: '/admin/series', label: 'Series' },
  { href: '/admin/projects', label: 'Projects' },
  { href: '/admin/publications', label: 'Publications' },
  { href: '/admin/talks', label: 'Talks' },
  { href: '/admin/skills', label: 'Skills' },
  { href: '/admin/about-build', label: 'About build' },
];

const LOGIN_PATH = '/admin/login';

/**
 * Normalises a pathname for equality checks. The site is configured with
 * `trailingSlash: true` (see `next.config.mjs`), which means the URL bar
 * shows `/admin/login/` and `usePathname` may return either form depending
 * on the navigation route. We strip a single trailing slash (except for
 * the root `/`) so comparisons are stable.
 */
function normalisePath(pathname: string | null): string | null {
  if (pathname == null) return null;
  if (pathname.length > 1 && pathname.endsWith('/')) {
    return pathname.slice(0, -1);
  }
  return pathname;
}

/**
 * Returns true when {@link pathname} is "owned" by the given admin nav link.
 *
 * - Posts (`/admin`) owns the dashboard route plus every `/admin/posts/*`
 *   sub-route (new post, edit post). This keeps the Posts entry highlighted
 *   while the admin is editing a post.
 * - Other links match either the exact path or any descendant path.
 */
function isActiveAdminLink(pathname: string | null, href: string): boolean {
  if (pathname == null) return false;
  if (href === '/admin') {
    return pathname === '/admin' || pathname.startsWith('/admin/posts');
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function AdminLayout({
  children,
}: {
  children: ReactNode;
}): JSX.Element | null {
  const router = useRouter();
  const pathname = normalisePath(usePathname());
  const isLoginRoute = pathname === LOGIN_PATH;

  // `null` until the client-side check completes; then `true`/`false`. We
  // render nothing while pending so admin content never flashes for an
  // unauthenticated visitor.
  const [authState, setAuthState] = useState<boolean | null>(null);

  useEffect(() => {
    // The login page is intentionally exempt from the guard — otherwise the
    // very page we redirect TO would redirect back to itself.
    if (isLoginRoute) return;

    if (isAuthenticated()) {
      setAuthState(true);
      return;
    }
    setAuthState(false);
    router.replace(LOGIN_PATH);
  }, [isLoginRoute, pathname, router]);

  // The login page renders bare (no sidebar / no guard).
  if (isLoginRoute) {
    return <>{children}</>;
  }

  // Pending or unauthenticated: render nothing. Once `authState` is `false`
  // the `router.replace` above will navigate away on the next tick.
  if (authState !== true) {
    return null;
  }

  const handleSignOut = (): void => {
    signOut();
    router.replace(LOGIN_PATH);
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 md:flex-row">
      <aside className="md:w-56 md:shrink-0">
        <nav
          aria-label="Admin"
          className="flex flex-col gap-1 rounded-md border border-slate-200 p-2 dark:border-slate-800"
        >
          <ul className="flex flex-col gap-1">
            {ADMIN_NAV_LINKS.map((link) => {
              const active = isActiveAdminLink(pathname, link.href);
              return (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    aria-current={active ? 'page' : undefined}
                    className={[
                      'block rounded-md px-3 py-2 text-sm transition-colors',
                      'hover:bg-black/5 dark:hover:bg-white/10',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
                      active
                        ? 'bg-black/5 font-semibold text-slate-900 dark:bg-white/10 dark:text-slate-50'
                        : 'text-slate-600 dark:text-slate-300',
                    ].join(' ')}
                  >
                    {link.label}
                  </Link>
                </li>
              );
            })}
          </ul>

          <div className="mt-2 border-t border-slate-200 pt-2 dark:border-slate-800">
            <button
              type="button"
              onClick={handleSignOut}
              className={[
                'w-full rounded-md px-3 py-2 text-left text-sm transition-colors',
                'text-slate-600 hover:bg-black/5 dark:text-slate-300 dark:hover:bg-white/10',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
              ].join(' ')}
            >
              Sign out
            </button>
          </div>
        </nav>
      </aside>

      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
