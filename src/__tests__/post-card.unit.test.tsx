// @vitest-environment happy-dom
//
// Unit tests for the `PostCard` component (`components/post-card.tsx`).
//
// Validates: Requirements 8.2

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';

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

describe('PostCard', () => {
  it('renders the post title as a link to the post detail page', () => {
    render(<PostCard post={SAMPLE_POST} />);

    const link = screen.getByRole('link', { name: SAMPLE_POST.title });
    expect(link).toBeTruthy();
    // Match `/blog/<slug>` with an optional trailing slash so the test is
    // robust against `trailingSlash: true` in next.config.mjs.
    expect(link.getAttribute('href')).toMatch(
      new RegExp(`^/blog/${SAMPLE_POST.slug}/?$`),
    );
  });

  it('renders the post category', () => {
    render(<PostCard post={SAMPLE_POST} />);
    expect(screen.getByText(SAMPLE_POST.category)).toBeTruthy();
  });

  it('renders the publication date formatted as "MMM D, YYYY"', () => {
    render(<PostCard post={SAMPLE_POST} />);
    expect(screen.getByText('Jan 15, 2024')).toBeTruthy();
  });

  it('exposes the publication date in a machine-readable <time dateTime>', () => {
    const { container } = render(<PostCard post={SAMPLE_POST} />);
    const timeEl = container.querySelector('time');
    expect(timeEl).not.toBeNull();
    expect(timeEl?.getAttribute('datetime')).toBe(SAMPLE_POST.publishedAt);
  });

  it('renders the full excerpt', () => {
    render(<PostCard post={SAMPLE_POST} />);
    expect(screen.getByText(SAMPLE_POST.excerpt)).toBeTruthy();
  });

  it('renders inside a semantic <article> wrapper', () => {
    const { container } = render(<PostCard post={SAMPLE_POST} />);
    expect(container.querySelector('article')).not.toBeNull();
  });
});
