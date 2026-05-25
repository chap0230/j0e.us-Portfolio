// @vitest-environment happy-dom
//
// Unit tests for the `SpeakingSection` component
// (`components/sections/speaking.tsx`).
//
// Validates: Requirements 6.1, 6.2, 6.4, 6.7, 6.8

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';

import type { Talk } from '../types/index';

// Mock the singleton api-client module before importing the component so
// the component picks up the stubbed `getTalks` implementation. The mock
// factory is hoisted, so we declare the spy via `vi.hoisted` to keep it
// available both inside the factory and in the test bodies below.
const { getTalksMock } = vi.hoisted(() => ({
  getTalksMock: vi.fn(),
}));

vi.mock('../lib/api-client', async () => {
  // We still need the real `ApiError` export so the component's
  // `instanceof` check has the same class identity in tests.
  const actual =
    await vi.importActual<typeof import('../lib/api-client')>(
      '../lib/api-client',
    );
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      getTalks: getTalksMock,
    },
  };
});

import { SpeakingSection } from '../../components/sections/speaking';

function makeTalk(overrides: Partial<Talk> = {}): Talk {
  return {
    PK: `TALK#${overrides.id ?? 'id-1'}`,
    SK: `TALK#${overrides.id ?? 'id-1'}`,
    GSI1PK: 'TALK#all',
    GSI1SK: '2024',
    id: 'id-1',
    entityType: 'TALK',
    eventName: 'AWS re:Invent',
    sessionTitle: 'Multi-Region Architectures',
    year: 2024,
    description: 'Patterns for resilient multi-region applications on AWS.',
    recordingUrl: null,
    sessionPageUrl: null,
    sessionId: null,
    sessionType: null,
    contentCsat: null,
    speakerCsat: null,
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  getTalksMock.mockReset();
});

afterEach(() => {
  cleanup();
});

describe('SpeakingSection', () => {
  it('renders the placeholder message when no talks exist', async () => {
    getTalksMock.mockResolvedValueOnce([]);

    render(<SpeakingSection />);

    await waitFor(() => {
      expect(
        screen.getByText('Speaking engagements will be listed here.'),
      ).toBeTruthy();
    });
  });

  it('renders a "Watch Recording" link when a talk has a recording URL', async () => {
    getTalksMock.mockResolvedValueOnce([
      makeTalk({
        id: 'recorded',
        recordingUrl: 'https://example.com/recording',
        sessionPageUrl: 'https://example.com/session',
      }),
    ]);

    render(<SpeakingSection />);

    const link = await screen.findByRole('link', { name: 'Watch Recording' });
    expect(link.getAttribute('href')).toBe('https://example.com/recording');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(
      screen.queryByRole('link', { name: 'Session Details' }),
    ).toBeNull();
  });

  it('renders a "Session Details" link when only a session page URL is present', async () => {
    getTalksMock.mockResolvedValueOnce([
      makeTalk({
        id: 'session-only',
        recordingUrl: null,
        sessionPageUrl: 'https://example.com/session',
      }),
    ]);

    render(<SpeakingSection />);

    const link = await screen.findByRole('link', { name: 'Session Details' });
    expect(link.getAttribute('href')).toBe('https://example.com/session');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('renders no link when a talk has neither URL', async () => {
    getTalksMock.mockResolvedValueOnce([
      makeTalk({
        id: 'no-link',
        sessionTitle: 'Quiet Talk',
        recordingUrl: null,
        sessionPageUrl: null,
      }),
    ]);

    render(<SpeakingSection />);

    await screen.findByText('Quiet Talk');
    expect(
      screen.queryByRole('link', { name: 'Watch Recording' }),
    ).toBeNull();
    expect(
      screen.queryByRole('link', { name: 'Session Details' }),
    ).toBeNull();
  });

  it('sorts talks by year descending defensively', async () => {
    getTalksMock.mockResolvedValueOnce([
      makeTalk({ id: 'old', sessionTitle: 'Older Talk', year: 2022 }),
      makeTalk({ id: 'new', sessionTitle: 'Newer Talk', year: 2024 }),
      makeTalk({ id: 'mid', sessionTitle: 'Mid Talk', year: 2023 }),
    ]);

    render(<SpeakingSection />);

    await screen.findByText('Newer Talk');
    const headings = screen
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent);
    expect(headings).toEqual(['Newer Talk', 'Mid Talk', 'Older Talk']);
  });

  it('renders event name, session title, year, and description for each talk', async () => {
    getTalksMock.mockResolvedValueOnce([
      makeTalk({
        id: 'reinvent-2024',
        eventName: 'AWS re:Invent 2024',
        sessionTitle: 'Multi-Region Patterns',
        year: 2024,
        description: 'Lessons from running multi-region workloads at scale.',
      }),
    ]);

    render(<SpeakingSection />);

    expect(await screen.findByText('AWS re:Invent 2024')).toBeTruthy();
    expect(screen.getByText('Multi-Region Patterns')).toBeTruthy();
    expect(screen.getByText('2024')).toBeTruthy();
    expect(
      screen.getByText('Lessons from running multi-region workloads at scale.'),
    ).toBeTruthy();
  });

  it('falls back to the placeholder when the API call fails', async () => {
    getTalksMock.mockRejectedValueOnce(new Error('boom'));

    render(<SpeakingSection />);

    await waitFor(() => {
      // The component sets `talks` to `[]` on error, so the placeholder
      // takes over (with the error message replacing the default copy).
      expect(screen.queryByRole('list')).toBeNull();
    });
  });

  it('uses a section landmark labeled "Speaking"', async () => {
    getTalksMock.mockResolvedValueOnce([]);

    const { container } = render(<SpeakingSection />);

    const section = container.querySelector('section#speaking');
    expect(section).not.toBeNull();
    expect(section?.getAttribute('aria-labelledby')).toBe('speaking-heading');
    expect(screen.getByRole('heading', { name: 'Speaking' })).toBeTruthy();
  });
});
