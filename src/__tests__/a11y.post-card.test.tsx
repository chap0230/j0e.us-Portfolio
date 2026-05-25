// @vitest-environment happy-dom
//
// Component accessibility tests for `PostCard` (`components/post-card.tsx`).
//
// The task description in tasks.md (15.3) lists these tests under
// `src/components/__tests__/`, but every other test in this project lives in
// `src/__tests__/` (which is the directory included by `vitest.config.ts`).
// The tests are placed here to match the project convention.
//
// Validates: Requirements 13.1

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import axe from 'axe-core';

import { PostCard } from '../../components/post-card';
import type { Post } from '../types/index';

const SAMPLE_POST: Pick<
  Post,
  'title' | 'slug' | 'category' | 'publishedAt' | 'excerpt'
> = {
  title: 'Bridging Cloud and AI Workloads',
  slug: 'bridging-cloud-and-ai-workloads',
  category: 'AI',
  publishedAt: '2024-01-15T12:00:00.000Z',
  excerpt:
    'A practical look at where AI workloads belong in a modern AWS architecture and how to evaluate the tradeoffs between managed services and self-hosted models.',
};

afterEach(() => {
  cleanup();
});

describe('PostCard — axe-core accessibility', () => {
  it('renders with no axe violations', async () => {
    const { container } = render(<PostCard post={SAMPLE_POST} />);

    const results = await axe.run(container, {
      // Color-contrast requires the full Tailwind stylesheet to evaluate.
      // Region is a page-level landmark check; PostCard is mounted in
      // isolation here so disabling it avoids a false positive.
      rules: {
        'color-contrast': { enabled: false },
        region: { enabled: false },
      },
    });

    expect(results.violations).toEqual([]);
  });
});
