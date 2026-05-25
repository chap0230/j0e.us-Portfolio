// @vitest-environment happy-dom
//
// Component accessibility tests for `ThemeToggle` (`components/theme-toggle.tsx`).
//
// The task description in tasks.md (15.3) lists these tests under
// `src/components/__tests__/`, but every other test in this project lives in
// `src/__tests__/` (which is the directory included by `vitest.config.ts`).
// The tests are placed here to match the project convention.
//
// `ThemeToggle` reads its theme through `next-themes`' `useTheme` hook. We
// mock the hook so the component renders deterministically without needing
// a `<ThemeProvider>` wrapper.
//
// Validates: Requirements 13.1

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import axe from 'axe-core';

vi.mock('next-themes', () => ({
  useTheme: () => ({
    resolvedTheme: 'dark',
    setTheme: vi.fn(),
  }),
}));

import { ThemeToggle } from '../../components/theme-toggle';

afterEach(() => {
  cleanup();
});

describe('ThemeToggle — axe-core accessibility', () => {
  it('renders with no axe violations', async () => {
    const { container } = render(<ThemeToggle />);

    const results = await axe.run(container, {
      // Color-contrast is excluded — it requires a fully-styled page.
      // Region is excluded — landmark checks are page-level concerns and
      // not relevant for a stand-alone button.
      rules: {
        'color-contrast': { enabled: false },
        region: { enabled: false },
      },
    });

    expect(results.violations).toEqual([]);
  });
});
