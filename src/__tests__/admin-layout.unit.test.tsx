// @vitest-environment happy-dom
//
// Unit tests for the admin layout (`app/admin/layout.tsx`).
//
// Validates: Requirements 9.1, 9.11

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

// ---------------------------------------------------------------------------
// Mocks for next/navigation and the auth module. These must be set up before
// the layout is imported (each test imports it dynamically below) so the
// component receives the mocked implementations.
// ---------------------------------------------------------------------------

const replaceMock = vi.fn();
let pathnameValue: string = '/admin';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: replaceMock,
    push: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => pathnameValue,
}));

const isAuthenticatedMock = vi.fn<[], boolean>();
const signOutMock = vi.fn<[], void>();

vi.mock('../lib/auth', () => ({
  isAuthenticated: () => isAuthenticatedMock(),
  signOut: () => signOutMock(),
}));

async function importLayout(): Promise<
  (props: { children: React.ReactNode }) => JSX.Element | null
> {
  const mod = await import('../../app/admin/layout');
  return mod.default;
}

beforeEach(() => {
  replaceMock.mockReset();
  isAuthenticatedMock.mockReset();
  signOutMock.mockReset();
  pathnameValue = '/admin';
});

afterEach(() => {
  cleanup();
});

describe('AdminLayout', () => {
  it('redirects to /admin/login when no valid session exists', async () => {
    isAuthenticatedMock.mockReturnValue(false);
    pathnameValue = '/admin';

    const AdminLayout = await importLayout();
    const { container } = render(
      <AdminLayout>
        <p>secret content</p>
      </AdminLayout>,
    );

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/admin/login');
    });
    // Nothing — including the protected children — is rendered while
    // unauthenticated. No flash of admin content (Requirement 9.1).
    expect(container.textContent).toBe('');
  });

  it('renders the sidebar nav and children once authenticated', async () => {
    isAuthenticatedMock.mockReturnValue(true);
    pathnameValue = '/admin';

    const AdminLayout = await importLayout();
    render(
      <AdminLayout>
        <p>dashboard content</p>
      </AdminLayout>,
    );

    await waitFor(() => {
      expect(screen.getByText('dashboard content')).toBeTruthy();
    });

    // No redirect when authenticated.
    expect(replaceMock).not.toHaveBeenCalled();

    // Sidebar landmark with all five admin sections (Requirement 9.11).
    const adminNav = screen.getByRole('navigation', { name: 'Admin' });
    expect(adminNav).toBeTruthy();
    for (const label of [
      'Posts',
      'Projects',
      'Publications',
      'Talks',
      'Skills',
    ]) {
      expect(screen.getByRole('link', { name: label })).toBeTruthy();
    }

    // Sign-out control is rendered.
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });

  it('marks the active admin route with aria-current="page"', async () => {
    isAuthenticatedMock.mockReturnValue(true);
    pathnameValue = '/admin/projects';

    const AdminLayout = await importLayout();
    render(
      <AdminLayout>
        <p />
      </AdminLayout>,
    );

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Projects' })).toBeTruthy();
    });

    const projectsLink = screen.getByRole('link', { name: 'Projects' });
    expect(projectsLink.getAttribute('aria-current')).toBe('page');

    const postsLink = screen.getByRole('link', { name: 'Posts' });
    expect(postsLink.getAttribute('aria-current')).toBeNull();
  });

  it('keeps Posts active while editing a post under /admin/posts/*', async () => {
    isAuthenticatedMock.mockReturnValue(true);
    pathnameValue = '/admin/posts/new';

    const AdminLayout = await importLayout();
    render(
      <AdminLayout>
        <p />
      </AdminLayout>,
    );

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Posts' })).toBeTruthy();
    });

    expect(
      screen.getByRole('link', { name: 'Posts' }).getAttribute('aria-current'),
    ).toBe('page');
  });

  it('bypasses the auth guard on /admin/login to avoid a redirect loop', async () => {
    isAuthenticatedMock.mockReturnValue(false);
    pathnameValue = '/admin/login';

    const AdminLayout = await importLayout();
    render(
      <AdminLayout>
        <p>login form</p>
      </AdminLayout>,
    );

    // Login page renders without sidebar and without redirecting.
    expect(screen.getByText('login form')).toBeTruthy();
    expect(replaceMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('navigation', { name: 'Admin' })).toBeNull();
    expect(isAuthenticatedMock).not.toHaveBeenCalled();
  });

  it('treats the trailing-slash form of /admin/login as the login route', async () => {
    isAuthenticatedMock.mockReturnValue(false);
    pathnameValue = '/admin/login/';

    const AdminLayout = await importLayout();
    render(
      <AdminLayout>
        <p>login form</p>
      </AdminLayout>,
    );

    expect(screen.getByText('login form')).toBeTruthy();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('signs out and redirects to /admin/login when Sign out is clicked', async () => {
    isAuthenticatedMock.mockReturnValue(true);
    pathnameValue = '/admin';

    const AdminLayout = await importLayout();
    render(
      <AdminLayout>
        <p />
      </AdminLayout>,
    );

    const signOutButton = await waitFor(() =>
      screen.getByRole('button', { name: 'Sign out' }),
    );
    (signOutButton as HTMLButtonElement).click();

    expect(signOutMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).toHaveBeenLastCalledWith('/admin/login');
  });
});
