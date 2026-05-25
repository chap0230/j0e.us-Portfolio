// @vitest-environment happy-dom
//
// Component accessibility tests for `HeroSection` (`components/sections/hero.tsx`).
//
// The task description in tasks.md (15.3) lists these tests under
// `src/components/__tests__/`, but every other test in this project lives in
// `src/__tests__/` (which is the directory included by `vitest.config.ts`).
// The tests are placed here to match the project convention; the file name
// prefix `a11y.` makes the intent clear.
//
// Validates: Requirements 13.1

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import axe from 'axe-core';

import { HeroSection } from '../../components/sections/hero';

afterEach(() => {
  cleanup();
});

describe('HeroSection — axe-core accessibility', () => {
  it('renders with no axe violations', async () => {
    const { container } = render(<HeroSection />);

    const results = await axe.run(container, {
      // Color-contrast and region rules require a fully-styled page (CSS
      // applied + full landmark layout). Disable them at the component
      // level; full-page accessibility is exercised separately via task
      // 15.2's manual audit pass.
      rules: {
        'color-contrast': { enabled: false },
        region: { enabled: false },
      },
    });

    expect(results.violations).toEqual([]);
  });
});
