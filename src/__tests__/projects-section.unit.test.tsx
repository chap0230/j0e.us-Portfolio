// @vitest-environment happy-dom
//
// Unit tests for the `ProjectsSection` component
// (`components/sections/projects.tsx`).
//
// Validates: Requirements 4.1, 4.6

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';

import type { Project } from '../types/index';

/**
 * Build a synthetic Project with the minimum fields required by the
 * component. The DynamoDB key fields are present on the type but ignored
 * by the UI; we populate them with deterministic strings so the type checks.
 */
function makeProject(i: number): Project {
  const id = `project-${i}`;
  return {
    PK: `PROJECT#${id}`,
    SK: `PROJECT#${id}`,
    GSI1PK: 'PROJECT#all',
    GSI1SK: `2024-01-${String((i % 28) + 1).padStart(2, '0')}T00:00:00Z`,
    id,
    entityType: 'PROJECT',
    title: `Project ${i}`,
    description: `Description for project ${i}.`,
    techStack: ['AWS Lambda', 'DynamoDB'],
    githubUrl: `https://github.com/example/project-${i}`,
    liveDemoUrl: null,
    createdAt: `2024-01-${String((i % 28) + 1).padStart(2, '0')}T00:00:00Z`,
    updatedAt: `2024-01-${String((i % 28) + 1).padStart(2, '0')}T00:00:00Z`,
  };
}

const getProjectsMock = vi.fn<[], Promise<Project[]>>();

vi.mock('../../src/lib/api-client', () => ({
  apiClient: {
    getProjects: () => getProjectsMock(),
  },
}));

describe('ProjectsSection', () => {
  beforeEach(() => {
    getProjectsMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders a heading associated to the section via aria-labelledby', async () => {
    getProjectsMock.mockResolvedValueOnce([]);
    const { ProjectsSection } = await import(
      '../../components/sections/projects'
    );
    const { container } = render(<ProjectsSection />);

    const section = container.querySelector('section#projects');
    expect(section).not.toBeNull();
    expect(section?.getAttribute('aria-labelledby')).toBe('projects-heading');

    const heading = screen.getByRole('heading', { name: 'Projects' });
    expect(heading.id).toBe('projects-heading');
  });

  it('shows a placeholder message when the API returns no projects', async () => {
    getProjectsMock.mockResolvedValueOnce([]);
    const { ProjectsSection } = await import(
      '../../components/sections/projects'
    );
    render(<ProjectsSection />);

    await waitFor(() => {
      expect(
        screen.getByText('Featured projects are coming soon.'),
      ).toBeTruthy();
    });
  });

  it('renders a card for each returned project', async () => {
    const projects = [makeProject(1), makeProject(2), makeProject(3)];
    getProjectsMock.mockResolvedValueOnce(projects);
    const { ProjectsSection } = await import(
      '../../components/sections/projects'
    );
    render(<ProjectsSection />);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Project 1' }),
      ).toBeTruthy();
    });
    expect(screen.getByRole('heading', { name: 'Project 2' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Project 3' })).toBeTruthy();
  });

  it('caps rendered cards at 12 even if the API returns more', async () => {
    const projects = Array.from({ length: 20 }, (_, i) => makeProject(i + 1));
    getProjectsMock.mockResolvedValueOnce(projects);
    const { ProjectsSection } = await import(
      '../../components/sections/projects'
    );
    render(<ProjectsSection />);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Project 1' }),
      ).toBeTruthy();
    });

    // First 12 are present.
    for (let i = 1; i <= 12; i += 1) {
      expect(
        screen.getByRole('heading', { name: `Project ${i}` }),
      ).toBeTruthy();
    }
    // 13th onwards are not rendered.
    expect(
      screen.queryByRole('heading', { name: 'Project 13' }),
    ).toBeNull();
    expect(
      screen.queryByRole('heading', { name: 'Project 20' }),
    ).toBeNull();
  });

  it('shows an error placeholder when the API call rejects', async () => {
    getProjectsMock.mockRejectedValueOnce(new Error('boom'));
    const { ProjectsSection } = await import(
      '../../components/sections/projects'
    );
    render(<ProjectsSection />);

    await waitFor(() => {
      expect(
        screen.getByText('Unable to load projects right now.'),
      ).toBeTruthy();
    });
  });
});
