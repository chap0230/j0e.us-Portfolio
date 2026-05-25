/**
 * Global Vitest setup.
 *
 * Audit finding 5.1: a handful of component test files were rendering
 * successive components into a shared happy-dom document without calling
 * `cleanup()` between tests, which leaks DOM nodes across cases and lets
 * one test's `getByText` accidentally match a previous test's leftover
 * markup. Hooking `cleanup()` globally via `afterEach` removes the
 * footgun for every test file at once instead of relying on each new
 * test author to remember the manual call.
 *
 * `cleanup()` is a no-op when no React Testing Library render has been
 * performed in the current test, so wiring it for non-DOM unit tests
 * (which run under the default `node` environment) costs nothing.
 */

import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

afterEach(() => {
  cleanup();
});
