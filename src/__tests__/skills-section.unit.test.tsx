// @vitest-environment happy-dom
//
// Unit tests for the `SkillsSection` component
// (`components/sections/skills.tsx`).
//
// Validates: Requirements 7.1, 7.3, 7.5

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

import type { SkillGroup } from '../types/index';

// Mock the API client BEFORE importing the component so the mocked module
// is the one wired into `SkillsSection`.
vi.mock('../../src/lib/api-client', () => {
  return {
    apiClient: {
      getSkills: vi.fn(),
    },
  };
});

import { apiClient } from '../../src/lib/api-client';
import { SkillsSection } from '../../components/sections/skills';

const getSkillsMock = apiClient.getSkills as unknown as ReturnType<
  typeof vi.fn
>;

function makeGroup(overrides: Partial<SkillGroup> = {}): SkillGroup {
  return {
    PK: `SKILL_GROUP#${overrides.id ?? 'g1'}`,
    SK: `SKILL_GROUP#${overrides.id ?? 'g1'}`,
    GSI1PK: 'SKILL_GROUP#all',
    GSI1SK: '001',
    id: 'g1',
    entityType: 'SKILL_GROUP',
    groupName: 'Cloud Architecture',
    skills: ['AWS', 'Multi-Region', 'Reliability'],
    sortOrder: 1,
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('SkillsSection', () => {
  beforeEach(() => {
    getSkillsMock.mockReset();
  });

  it('renders the Skills heading inside a labelled <section>', async () => {
    getSkillsMock.mockResolvedValueOnce([]);

    const { container } = render(<SkillsSection />);

    const sectionEl = container.querySelector('section#skills');
    expect(sectionEl).not.toBeNull();
    expect(sectionEl?.getAttribute('aria-labelledby')).toBe('skills-heading');

    const heading = await screen.findByRole('heading', {
      level: 2,
      name: 'Skills',
    });
    expect(heading.id).toBe('skills-heading');
  });

  it('renders the placeholder when the API returns no skill groups', async () => {
    getSkillsMock.mockResolvedValueOnce([]);

    render(<SkillsSection />);

    expect(
      await screen.findByText('Skills will be listed here.'),
    ).toBeTruthy();
  });

  it('renders the placeholder when the API call fails', async () => {
    getSkillsMock.mockRejectedValueOnce(new Error('boom'));

    render(<SkillsSection />);

    expect(
      await screen.findByText('Skills will be listed here.'),
    ).toBeTruthy();
  });

  it('renders each group name and its skill chips when groups are returned', async () => {
    getSkillsMock.mockResolvedValueOnce([
      makeGroup({
        id: 'g1',
        groupName: 'Cloud Architecture',
        skills: ['AWS', 'Multi-Region'],
        sortOrder: 1,
        GSI1SK: '001',
      }),
      makeGroup({
        id: 'g2',
        groupName: 'AI/ML',
        skills: ['LLMs', 'RAG'],
        sortOrder: 2,
        GSI1SK: '002',
      }),
    ]);

    render(<SkillsSection />);

    await waitFor(() => {
      expect(
        screen.queryByText('Skills will be listed here.'),
      ).toBeNull();
    });

    expect(screen.getByText('Cloud Architecture')).toBeTruthy();
    expect(screen.getByText('AI/ML')).toBeTruthy();
    expect(screen.getByText('AWS')).toBeTruthy();
    expect(screen.getByText('Multi-Region')).toBeTruthy();
    expect(screen.getByText('LLMs')).toBeTruthy();
    expect(screen.getByText('RAG')).toBeTruthy();
  });

  it('preserves the order returned by the API (already sorted by sortOrder)', async () => {
    getSkillsMock.mockResolvedValueOnce([
      makeGroup({
        id: 'g1',
        groupName: 'Cloud Architecture',
        skills: [],
        sortOrder: 1,
        GSI1SK: '001',
      }),
      makeGroup({
        id: 'g2',
        groupName: 'AI/ML',
        skills: [],
        sortOrder: 2,
        GSI1SK: '002',
      }),
      makeGroup({
        id: 'g3',
        groupName: 'Leadership',
        skills: [],
        sortOrder: 3,
        GSI1SK: '003',
      }),
    ]);

    render(<SkillsSection />);

    const headings = await screen.findAllByRole('heading', { level: 3 });
    expect(headings.map((h) => h.textContent)).toEqual([
      'Cloud Architecture',
      'AI/ML',
      'Leadership',
    ]);
  });

  it('does not render proficiency bars, percentages, or star ratings', async () => {
    getSkillsMock.mockResolvedValueOnce([
      makeGroup({
        id: 'g1',
        groupName: 'Cloud Architecture',
        skills: ['AWS', 'Networking'],
      }),
    ]);

    const { container } = render(<SkillsSection />);

    await screen.findByText('Cloud Architecture');

    // No <progress> or <meter> elements
    expect(container.querySelector('progress')).toBeNull();
    expect(container.querySelector('meter')).toBeNull();
    // No ARIA progressbar role
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    // No percentage strings rendered alongside skills
    expect(container.textContent ?? '').not.toMatch(/\d+\s*%/);
    // No star characters used as ratings
    expect(container.textContent ?? '').not.toMatch(/[★☆]/);
  });
});
