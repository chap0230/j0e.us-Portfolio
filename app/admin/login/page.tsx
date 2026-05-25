import type { Metadata } from 'next';

import { LoginForm } from './login-form';

/**
 * `/admin/login` — admin sign-in page.
 *
 * The page itself is a Server Component so it can export route-level metadata
 * (Next.js disallows `export const metadata` from `'use client'` modules).
 * The interactive form is delegated to {@link LoginForm}, a Client Component
 * that handles state, submit, and post-success navigation.
 *
 * Implements:
 * - Requirement 9.2: render a credentials form whose successful submission
 *   transitions Joe into the authenticated Admin_UI.
 * - Requirement 9.3: on failure, surface a generic error that does NOT reveal
 *   whether the username or password was wrong (handled inside `LoginForm`).
 */

export const metadata: Metadata = {
  title: 'Sign in',
  description: 'Admin sign-in',
  // Login pages should never be indexed.
  robots: { index: false, follow: false },
};

export default function AdminLoginPage(): JSX.Element {
  return <LoginForm />;
}
