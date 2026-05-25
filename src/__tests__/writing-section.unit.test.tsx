// @vitest-environment happy-dom
//
// Unit tests for the `WritingSection` component
// (`components/sections/writing.tsx`).
//
// Validates: Requirements 5.1, 5.2, 5.4, 5.6

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

import type { Publication } from '../types/index';

// `api-client` reaches into `process.env` and `fetch` at module-eval time, so
// we mock it before importing the component under test. The mock keeps the
// surface narrow — only `getPublications` — and lets each test plug in its
// own implementation via `mockGetPublications`.
const mockGetPublications = vi.fn<[], Promise<Publication[]>>();
vi.mock('../lib/api-client', () => ({
  apiClient: {
    getPublications: () => mockGetPublications(),
  },
}));

// Imported lazily after the mock is registered.
import { WritingSection } from '../../components/sections/writing';

function makePublication(overrides: Partial<Publication>): Publication {
  return {
    PK: `PUBLICATION#${overrides.id ?? 'placeholder'}`,
    SK: `PUBLICATION#${overrides.id ?? 'placeholder'}`,
    GSI1PK: 'PUBLICATION#all',
    GSI1SK: overrides.publishedDate ?? '2024-01-01',
    id: 'placeholder',
    entityType: 'PUBLICATION',
    title: 'Placeholder Title',
    venue: 'AWS Documentation',
    publishedDate: '2024-01-01',
    externalUrl: 'https://example.com/publication',
    description: null,
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('WritingSection', () => {
  beforeEach(() => {
    mockGetPublications.mockReset();
  });

  it('renders the section heading and aria-labelledby wiring', async () => {
    mockGetPublications.mockResolvedValue([]);
    const { container } = render(<WritingSection />);

    const section = container.querySelector('section#writing');
    expect(section).not.toBeNull();
    expect(section?.getAttribute('aria-labelledby')).toBe('writing-heading');

    const heading = screen.getByRole('heading', { name: 'Writing', level: 2 });
    expect(heading.id).toBe('writing-heading');

    // Wait for the loading → empty transition so the trailing setState
    // doesn't escape the test boundary and trigger an act() warning.
    await waitFor(() => {
      expect(screen.getByText('No publications yet.')).toBeTruthy();
    });
  });

  it('shows the empty placeholder when no publications exist', async () => {
    mockGetPublications.mockResolvedValue([]);
    render(<WritingSection />);

    await waitFor(() => {
      expect(screen.getByText('No publications yet.')).toBeTruthy();
    });
  });

  it('renders publications with title, venue, date, and external link', async () => {
    const publication = makePublication({
      id: 'pub-1',
      title: 'Multi-Region Architecture on AWS',
      venue: 'AWS Blog',
      publishedDate: '2024-03-15',
      externalUrl: 'https://aws.example.com/multi-region',
    });
    mockGetPublications.mockResolvedValue([publication]);

    render(<WritingSection />);

    const link = await screen.findByRole('link', {
      name: 'Multi-Region Architecture on AWS',
    });
    expect(link.getAttribute('href')).toBe(
      'https://aws.example.com/multi-region',
    );
    // Requirement 5.4: opens in a new browser tab, with rel guarding
    // against window.opener tampering.
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');

    expect(screen.getByText('AWS Blog')).toBeTruthy();
    expect(screen.getByText('Mar 15, 2024')).toBeTruthy();
  });

  it('exposes the publication date in a machine-readable <time dateTime>', async () => {
    const publication = makePublication({
      id: 'pub-2',
      publishedDate: '2023-11-28',
    });
    mockGetPublications.mockResolvedValue([publication]);

    const { container } = render(<WritingSection />);

    await waitFor(() => {
      const timeEl = container.querySelector('time');
      expect(timeEl).not.toBeNull();
      expect(timeEl?.getAttribute('datetime')).toBe('2023-11-28');
    });
  });

  it('sorts publications by publishedDate descending', async () => {
    const older = makePublication({
      id: 'older',
      title: 'Older Publication',
      publishedDate: '2022-05-01',
    });
    const newer = makePublication({
      id: 'newer',
      title: 'Newer Publication',
      publishedDate: '2024-09-10',
    });
    const middle = makePublication({
      id: 'middle',
      title: 'Middle Publication',
      publishedDate: '2023-07-15',
    });
    // Intentionally pass in scrambled order to confirm the component
    // re-sorts defensively.
    mockGetPublications.mockResolvedValue([older, newer, middle]);

    const { container } = render(<WritingSection />);

    await waitFor(() => {
      expect(container.querySelectorAll('li').length).toBe(3);
    });

    const titles = Array.from(container.querySelectorAll('li h3')).map(
      (h) => h.textContent ?? '',
    );
    expect(titles).toEqual([
      'Newer Publication',
      'Middle Publication',
      'Older Publication',
    ]);
  });

  it('preserves API order when publications share a publishedDate (stable sort)', async () => {
    const first = makePublication({
      id: 'first',
      title: 'First Same-Date Publication',
      publishedDate: '2024-01-15',
    });
    const second = makePublication({
      id: 'second',
      title: 'Second Same-Date Publication',
      publishedDate: '2024-01-15',
    });
    mockGetPublications.mockResolvedValue([first, second]);

    const { container } = render(<WritingSection />);

    await waitFor(() => {
      expect(container.querySelectorAll('li').length).toBe(2);
    });

    const titles = Array.from(container.querySelectorAll('li h3')).map(
      (h) => h.textContent ?? '',
    );
    expect(titles).toEqual([
      'First Same-Date Publication',
      'Second Same-Date Publication',
    ]);
  });

  it('renders a friendly error message when the API call fails', async () => {
    mockGetPublications.mockRejectedValue(new Error('boom'));

    render(<WritingSection />);

    await waitFor(() => {
      expect(
        screen.getByText(/Couldn’t load publications right now/),
      ).toBeTruthy();
    });
  });
});
