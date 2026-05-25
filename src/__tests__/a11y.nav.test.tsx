// @vitest-environment happy-dom
//
// Component accessibility tests for `Nav` (`components/nav.tsx`).
//
// The task description in tasks.md (15.3) lists these tests under
// `src/components/__tests__/`, but every other test in this project lives in
// `src/__tests__/` (which is the directory included by `vitest.config.ts`).
// The tests are placed here to match the project convention.
//
// `Nav` is a Client Component that calls `usePathname()` from `next/navigation`
// and renders `ThemeToggle`, which calls `useTheme()` from `next-themes`. Both
// hooks are stubbed below so the component renders deterministically inside a
// happy-dom test without pulling in the full Next.js runtime.
//
// Validates: Requirements 13.1

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import axe from 'axe-core';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
}));

vi.mock('next-themes', () => ({
  useTheme: () => ({
    resolvedTheme: 'dark',
    setTheme: vi.fn(),
  }),
}));

import { Nav } from '../../components/nav';

afterEach(() => {
  cleanup();
});

describe('Nav — axe-core accessibility', () => {
  it('renders with no axe violations', async () => {
    const { container } = render(<Nav />);

    const results = await axe.run(container, {
      // Color-contrast requires the full Tailwind stylesheet, and region
      // is a page-level landmark check that does not apply when only the
      // <nav> is mounted.
      rules: {
        'color-contrast': { enabled: false },
        region: { enabled: false },
      },
    });

    expect(results.violations).toEqual([]);
  });
});
