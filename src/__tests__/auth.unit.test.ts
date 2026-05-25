import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getCurrentToken,
  isAuthenticated,
  signOut,
} from '../lib/auth';

/**
 * Unit tests for the Cognito auth service module (`src/lib/auth.ts`).
 *
 * Validates: Requirements 9.1, 9.2, 9.3
 *
 * Coverage:
 *  - `getCurrentToken` returns `null` in an SSR environment (no `window`).
 *  - `getCurrentToken` returns the stored ID token when running in a DOM
 *    environment with a populated `sessionStorage`.
 *  - `isAuthenticated` is `false` when no token is stored.
 *  - `isAuthenticated` is `false` when the stored token has already expired.
 *  - `isAuthenticated` is `true` when the stored token's `exp` claim is in
 *    the future.
 *  - `signOut` clears all three storage entries (`idToken` and `accessToken`
 *    in `sessionStorage`, `refreshToken` in `localStorage`).
 *
 * The Cognito SDK calls in `signIn`/`refreshToken` go through real network
 * calls and are integration-tested outside this suite. Here we focus on the
 * SSR-safe storage helpers and the JWT-expiry decoder, which together are
 * the unit-testable surface of this module. `auth.ts` reads
 * `process.env` and the storage globals lazily inside each function, so a
 * single static import works for every test — we just rewire the globals
 * in `beforeEach`/`afterEach`.
 */

interface MinimalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
}

interface BrowserGlobals {
  window?: unknown;
  sessionStorage?: MinimalStorage;
  localStorage?: MinimalStorage;
}

function createStorage(initial: Record<string, string> = {}): MinimalStorage {
  const store: Record<string, string> = { ...initial };
  return {
    getItem: (key) =>
      Object.prototype.hasOwnProperty.call(store, key) ? store[key]! : null,
    setItem: (key, value) => {
      store[key] = value;
    },
    removeItem: (key) => {
      delete store[key];
    },
    clear: () => {
      for (const k of Object.keys(store)) delete store[k];
    },
  };
}

function setBrowserGlobals(opts: {
  session?: MinimalStorage;
  local?: MinimalStorage;
}): { session: MinimalStorage; local: MinimalStorage } {
  const session = opts.session ?? createStorage();
  const local = opts.local ?? createStorage();
  const g = globalThis as BrowserGlobals;
  g.window = {};
  g.sessionStorage = session;
  g.localStorage = local;
  return { session, local };
}

function clearBrowserGlobals(): void {
  const g = globalThis as BrowserGlobals;
  delete g.window;
  delete g.sessionStorage;
  delete g.localStorage;
}

/**
 * Build a minimal HS256-shaped JWT (signature is ignored — the auth module
 * only decodes the payload). Returns a string of the form
 * `<header>.<payload>.<sig>` where each segment is base64url.
 */
function buildJwt(payload: Record<string, unknown>): string {
  const header = { alg: 'HS256', typ: 'JWT' };
  const encode = (obj: Record<string, unknown>): string =>
    Buffer.from(JSON.stringify(obj))
      .toString('base64')
      .replace(/=+$/, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  return `${encode(header)}.${encode(payload)}.signature`;
}

beforeEach(() => {
  clearBrowserGlobals();
});

afterEach(() => {
  clearBrowserGlobals();
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// getCurrentToken
// ---------------------------------------------------------------------------

describe('getCurrentToken', () => {
  it('returns null when running on the server (no window)', () => {
    // No browser globals set — simulates SSR / Lambda runtime.
    expect(getCurrentToken()).toBeNull();
  });

  it('returns the stored ID token when running in a DOM environment', () => {
    const session = createStorage({ idToken: 'stored-id-token' });
    setBrowserGlobals({ session });
    expect(getCurrentToken()).toBe('stored-id-token');
  });

  it('returns null when the DOM is present but no token is stored', () => {
    setBrowserGlobals({});
    expect(getCurrentToken()).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// isAuthenticated
// ---------------------------------------------------------------------------

describe('isAuthenticated', () => {
  it('returns false when no token is stored', () => {
    setBrowserGlobals({});
    expect(isAuthenticated()).toBe(false);
  });

  it('returns false on the server (no window)', () => {
    expect(isAuthenticated()).toBe(false);
  });

  it('returns false when the stored token has already expired', () => {
    // exp claim 1 hour in the past
    const past = Math.floor(Date.now() / 1000) - 3600;
    const expiredToken = buildJwt({
      sub: 'user-1',
      'cognito:username': 'joe',
      exp: past,
    });
    setBrowserGlobals({
      session: createStorage({ idToken: expiredToken }),
    });
    expect(isAuthenticated()).toBe(false);
  });

  it('returns true when the stored token has a future exp claim', () => {
    const future = Math.floor(Date.now() / 1000) + 3600;
    const freshToken = buildJwt({
      sub: 'user-1',
      'cognito:username': 'joe',
      exp: future,
    });
    setBrowserGlobals({
      session: createStorage({ idToken: freshToken }),
    });
    expect(isAuthenticated()).toBe(true);
  });

  it('returns false when the stored token is malformed', () => {
    setBrowserGlobals({
      session: createStorage({ idToken: 'not-a-jwt' }),
    });
    expect(isAuthenticated()).toBe(false);
  });

  it('returns false when the stored token has no exp claim', () => {
    const noExp = buildJwt({ sub: 'user-1' });
    setBrowserGlobals({
      session: createStorage({ idToken: noExp }),
    });
    expect(isAuthenticated()).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// signOut
// ---------------------------------------------------------------------------

describe('signOut', () => {
  it('clears idToken and accessToken from sessionStorage and refreshToken from localStorage', () => {
    const session = createStorage({
      idToken: 'id-1',
      accessToken: 'access-1',
    });
    const local = createStorage({ refreshToken: 'refresh-1' });
    setBrowserGlobals({ session, local });

    signOut();

    expect(session.getItem('idToken')).toBeNull();
    expect(session.getItem('accessToken')).toBeNull();
    expect(local.getItem('refreshToken')).toBeNull();
  });

  it('is a safe no-op on the server (no window)', () => {
    // No browser globals — should not throw.
    expect(() => signOut()).not.toThrow();
  });

  it('is safe to call repeatedly when no tokens are stored', () => {
    setBrowserGlobals({});
    expect(() => {
      signOut();
      signOut();
    }).not.toThrow();
  });
});
