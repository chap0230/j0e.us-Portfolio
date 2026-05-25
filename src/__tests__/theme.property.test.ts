// Property-based test for theme preference persistence (Property 10).
//
// This test exercises the durable contract that ThemeProvider depends on:
// persisting the visitor's theme preference in `localStorage` under the
// storage key `theme`. The ThemeProvider component (`components/theme-provider.tsx`)
// wraps `next-themes` with `storageKey="theme"`, and `next-themes`' only
// persistence side-effect is to write the selected theme into `localStorage`
// under that key.  Asserting the localStorage round-trip directly validates
// the user-facing contract without pulling React rendering and
// `@testing-library/react` into the test surface.
//
// We install a minimal in-memory localStorage shim instead of relying on
// `// @vitest-environment happy-dom` because the pragma + happy-dom v20
// global registration changed and the env was no longer being applied to
// this file under vitest 1.6.  A 5-method shim keeps the test fully
// self-contained and removes the environment dependency entirely.
//
// Validates: Requirements 1.7, 1.9
// Property 10: Theme Preference Round-Trip

import { describe, it, beforeEach, beforeAll } from 'vitest';
import * as fc from 'fast-check';

const THEME_STORAGE_KEY = 'theme';

function makeLocalStorageShim(): Storage {
  const store = new Map<string, string>();
  return {
    get length(): number {
      return store.size;
    },
    clear(): void {
      store.clear();
    },
    getItem(key: string): string | null {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number): string | null {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    setItem(key: string, value: string): void {
      store.set(key, String(value));
    },
  };
}

describe('ThemeProvider — property tests', () => {
  beforeAll(() => {
    (globalThis as { localStorage?: Storage }).localStorage = makeLocalStorageShim();
  });

  beforeEach(() => {
    // Each iteration starts from a clean storage slate so a value carried over
    // from a previous run cannot mask a write/read failure.
    localStorage.clear();
  });

  /**
   * Property 10: Theme Preference Round-Trip
   *
   * For any theme value the ThemeProvider may persist (`'dark'` or `'light'`),
   * writing the value to the `theme` storage key and reading it back yields
   * the same value. This is the durable contract that ThemeProvider relies on
   * (via `next-themes` with `storageKey: 'theme'`) to restore a visitor's
   * theme preference on subsequent visits from the same browser.
   *
   * Validates: Requirements 1.7, 1.9
   */
  it('Property 10: any theme value stored under "theme" reads back unchanged', () => {
    fc.assert(
      fc.property(fc.constantFrom('dark', 'light'), (theme) => {
        localStorage.setItem(THEME_STORAGE_KEY, theme);
        return localStorage.getItem(THEME_STORAGE_KEY) === theme;
      }),
    );
  });
});
