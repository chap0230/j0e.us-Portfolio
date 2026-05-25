// @vitest-environment happy-dom
//
// Unit tests for the admin login page (`app/admin/login/page.tsx`) and the
// `LoginForm` Client Component it renders.
//
// Validates: Requirements 9.2, 9.3
//
// Coverage:
//  - Successful submission: `signIn(username, password)` is called with the
//    exact values typed into the form and, on resolution, the router is
//    navigated to `/admin` (Requirement 9.2). The implementation uses
//    `router.replace` rather than `router.push` so the login page is not
//    left in the browser back-stack — both methods are inspected so the
//    test does not lock in either choice.
//  - Failed submission: a generic error message is rendered and the router
//    is NOT navigated (Requirement 9.3). The error text MUST NOT mention
//    "username" vs "password" exclusively in a way that reveals which field
//    was wrong; we assert the form surfaces a single message regardless of
//    the underlying `AuthError`.
//  - The submit button is disabled while the request is in-flight, which
//    prevents accidental double submissions and is part of the same UX
//    requirement (9.2).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

// ---------------------------------------------------------------------------
// Mocks. These must be installed before the page module is imported (which
// happens dynamically inside each test) so the component under test picks
// up the mocked implementations.
// ---------------------------------------------------------------------------

const replaceMock = vi.fn();
const pushMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: replaceMock,
    push: pushMock,
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => '/admin/login',
}));

const signInMock = vi.fn<[string, string], Promise<{ kind: 'success' } | { kind: 'totp'; cognitoUser: unknown } | { kind: 'mfa_setup'; cognitoUser: unknown; secretCode: string }>>();

vi.mock('../lib/auth', () => ({
  signIn: (username: string, password: string) =>
    signInMock(username, password),
  // The page itself does not call any other auth helpers, but the layout
  // (which is not rendered here) does. Keeping these stubbed makes the mock
  // resilient if the page is ever wrapped in a test that also pulls the
  // layout in.
  isAuthenticated: () => false,
  signOut: vi.fn(),
}));

async function importPage(): Promise<() => JSX.Element> {
  const mod = await import('../../app/admin/login/page');
  return mod.default;
}

beforeEach(() => {
  replaceMock.mockReset();
  pushMock.mockReset();
  signInMock.mockReset();
});

afterEach(() => {
  cleanup();
});

describe('AdminLoginPage', () => {
  it('renders a username/password form with associated labels', async () => {
    const Page = await importPage();
    render(<Page />);

    // Each input has an explicitly associated <label> (Requirement 13.5)
    // so screen-reader users can identify each field.
    expect(screen.getByLabelText('Username')).toBeTruthy();
    expect(screen.getByLabelText('Password')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();

    // No error is shown until the user attempts a sign-in.
    const errorRegion = screen.getByRole('alert');
    expect(errorRegion.textContent).toBe('');
  });

  it('calls auth.signIn with the typed credentials and navigates to /admin on success', async () => {
    signInMock.mockResolvedValueOnce({ kind: 'success' });

    const Page = await importPage();
    render(<Page />);

    const username = screen.getByLabelText('Username') as HTMLInputElement;
    const password = screen.getByLabelText('Password') as HTMLInputElement;
    const submit = screen.getByRole('button', { name: 'Sign in' });

    // Drive the inputs directly. happy-dom's `dispatchEvent` for `input`
    // does not propagate through React's synthetic event system reliably;
    // setting the value and firing a native input event via the testing
    // library `fireEvent` keeps the onChange handler in sync.
    const { fireEvent } = await import('@testing-library/react');
    fireEvent.change(username, { target: { value: 'joe' } });
    fireEvent.change(password, { target: { value: 'hunter2' } });

    fireEvent.click(submit);

    await waitFor(() => {
      expect(signInMock).toHaveBeenCalledTimes(1);
    });
    expect(signInMock).toHaveBeenCalledWith('joe', 'hunter2');

    // On a successful sign-in the user is taken to the admin dashboard
    // (Req 9.2). The implementation uses `router.replace` so the login
    // page is not left in the back-stack; we accept either replace or
    // push so the test does not lock in either choice.
    await waitFor(() => {
      expect(replaceMock.mock.calls.length + pushMock.mock.calls.length).toBe(
        1,
      );
    });
    const navTarget =
      replaceMock.mock.calls[0]?.[0] ?? pushMock.mock.calls[0]?.[0];
    expect(navTarget).toBe('/admin');
  });

  it('shows a generic error message and does not navigate when sign-in fails', async () => {
    // Reject with a typed error whose `.message` happens to mention
    // "password" — the form MUST NOT surface the underlying message.
    signInMock.mockRejectedValueOnce(
      Object.assign(new Error('Incorrect password for user joe'), {
        name: 'AuthError',
        code: 'AUTH_ERROR',
      }),
    );

    const Page = await importPage();
    render(<Page />);

    const { fireEvent } = await import('@testing-library/react');
    fireEvent.change(screen.getByLabelText('Username'), {
      target: { value: 'joe' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'wrong' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(signInMock).toHaveBeenCalledTimes(1);
    });

    const alert = await waitFor(() => {
      const region = screen.getByRole('alert');
      if (!region.textContent || region.textContent.trim() === '') {
        throw new Error('error region not yet populated');
      }
      return region;
    });

    // Per Req 9.3, the generic message MUST NOT include the underlying
    // error text (which mentions "Incorrect password for user joe" and
    // would leak that the username was correct).
    const text = alert.textContent ?? '';
    expect(text.length).toBeGreaterThan(0);
    expect(text).not.toContain('Incorrect password for user joe');
    expect(text.toLowerCase()).not.toContain('user joe');

    // No navigation occurred.
    expect(replaceMock).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('disables the submit button while the sign-in request is in-flight', async () => {
    // Hold the promise open so the form stays in the "submitting" state.
    let resolveSignIn: ((value: { kind: 'success' }) => void) | null = null;
    signInMock.mockImplementationOnce(
      () =>
        new Promise<{ kind: 'success' }>((resolve) => {
          resolveSignIn = resolve;
        }),
    );

    const Page = await importPage();
    render(<Page />);

    const { fireEvent } = await import('@testing-library/react');
    fireEvent.change(screen.getByLabelText('Username'), {
      target: { value: 'joe' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'hunter2' },
    });
    const submit = screen.getByRole('button', {
      name: 'Sign in',
    }) as HTMLButtonElement;
    fireEvent.click(submit);

    await waitFor(() => {
      // The label flips to the in-flight state and the button is disabled.
      expect(submit.disabled).toBe(true);
    });

    // Clean up: resolve the pending promise so React's effects settle.
    resolveSignIn?.({ kind: 'success' });
    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/admin');
    });
  });
});
