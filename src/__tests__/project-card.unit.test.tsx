// @vitest-environment happy-dom
//
// Unit tests for the `ProjectCard` component (`components/project-card.tsx`).
//
// Validates: Requirements 4.1, 4.2, 4.5

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';

import { ProjectCard } from '../../components/project-card';
import type { Project } from '../types/index';

const SAMPLE_PROJECT: Pick<
  Project,
  'title' | 'description' | 'techStack' | 'githubUrl' | 'liveDemoUrl'
> = {
  title: 'Example Project',
  description:
    'Serverless example application demonstrating Lambda + DynamoDB + Bedrock integration.',
  techStack: ['AWS Lambda', 'DynamoDB', 'Amazon Bedrock', 'Claude'],
  githubUrl: 'https://github.com/example/example-project',
  liveDemoUrl: null,
};

describe('ProjectCard', () => {
  it('renders the project title as a heading', () => {
    render(<ProjectCard project={SAMPLE_PROJECT} />);
    const heading = screen.getByRole('heading', {
      name: SAMPLE_PROJECT.title,
    });
    expect(heading.tagName).toBe('H3');
  });

  it('renders the project description', () => {
    render(<ProjectCard project={SAMPLE_PROJECT} />);
    expect(screen.getByText(SAMPLE_PROJECT.description)).toBeTruthy();
  });

  it('renders all tech-stack tags', () => {
    render(<ProjectCard project={SAMPLE_PROJECT} />);
    for (const tech of SAMPLE_PROJECT.techStack) {
      expect(screen.getByText(tech)).toBeTruthy();
    }
  });

  it('renders a GitHub link that opens in a new tab with rel="noopener noreferrer"', () => {
    render(<ProjectCard project={SAMPLE_PROJECT} />);
    const link = screen.getByRole('link', { name: 'GitHub' });
    expect(link.getAttribute('href')).toBe(SAMPLE_PROJECT.githubUrl);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(link.getAttribute('rel')).toContain('noreferrer');
  });

  it('does not render a "Live Demo" link when liveDemoUrl is null', () => {
    render(<ProjectCard project={SAMPLE_PROJECT} />);
    expect(screen.queryByRole('link', { name: 'Live Demo' })).toBeNull();
  });

  it('does not render a "Live Demo" link when liveDemoUrl is an empty string', () => {
    render(
      <ProjectCard
        project={{ ...SAMPLE_PROJECT, liveDemoUrl: '   ' }}
      />,
    );
    expect(screen.queryByRole('link', { name: 'Live Demo' })).toBeNull();
  });

  it('renders a "Live Demo" link when liveDemoUrl is a non-empty string', () => {
    const liveDemoUrl = 'https://demo.example.com';
    render(
      <ProjectCard
        project={{ ...SAMPLE_PROJECT, liveDemoUrl }}
      />,
    );
    const link = screen.getByRole('link', { name: 'Live Demo' });
    expect(link.getAttribute('href')).toBe(liveDemoUrl);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });

  it('renders inside a semantic <article> wrapper', () => {
    const { container } = render(<ProjectCard project={SAMPLE_PROJECT} />);
    expect(container.querySelector('article')).not.toBeNull();
  });
});
