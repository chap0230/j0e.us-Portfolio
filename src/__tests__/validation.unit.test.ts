/**
 * Unit tests for the input validation layer (`src/lib/validation.ts`).
 *
 * Covers happy paths and at least one rejection per field constraint declared
 * in the data models / requirements (sections 9.5, 9.14, 10.2, 10.3, 10.4,
 * 6.9). These complement the property tests in task 7.5.
 */

import { describe, expect, it } from 'vitest';

import { ValidationError } from '../lib/errors';
import {
  validatePost,
  validateProject,
  validatePublication,
  validateSkillGroup,
  validateSeries,
  validateTalk,
} from '../lib/validation';
import type {
  CreatePostInput,
  CreateProjectInput,
  CreatePublicationInput,
  CreateSeriesInput,
  CreateTalkInput,
  SkillGroupInput,
} from '../types/index';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function expectFieldError(
  fn: () => void,
  field: string,
): void {
  try {
    fn();
    throw new Error(`expected ValidationError but none was thrown`);
  } catch (err) {
    expect(err).toBeInstanceOf(ValidationError);
    const ve = err as ValidationError;
    expect(ve.fieldErrors).toBeDefined();
    expect(Object.keys(ve.fieldErrors!)).toContain(field);
  }
}

const validPost: CreatePostInput = {
  title: 'Hello World',
  body: 'This is the body of the post.',
  category: 'AI',
  status: 'draft',
};

const validProject: CreateProjectInput = {
  title: 'Example Project',
  description: 'An example serverless application.',
  techStack: ['AWS', 'TypeScript', 'Bedrock'],
  githubUrl: 'https://github.com/example/example-project',
  liveDemoUrl: null,
};

const validPublication: CreatePublicationInput = {
  title: 'Multi-Region Architecture on AWS',
  venue: 'AWS Documentation',
  publishedDate: '2024-01-15',
  externalUrl: 'https://docs.aws.amazon.com/whitepapers/latest/multi-region.html',
};

const validTalk: CreateTalkInput = {
  eventName: 'AWS re:Invent',
  sessionTitle: 'Building multi-region architectures',
  year: 2024,
  description: 'A deep dive into multi-region patterns.',
  recordingUrl: null,
  sessionPageUrl: null,
};

const validSkillGroup: SkillGroupInput = {
  groupName: 'Cloud Architecture',
  skills: ['AWS', 'Multi-Region', 'CDK'],
  sortOrder: 1,
};

// ---------------------------------------------------------------------------
// validatePost
// ---------------------------------------------------------------------------

describe('validatePost', () => {
  it('accepts a well-formed create input', () => {
    expect(() => validatePost(validPost)).not.toThrow();
  });

  it('accepts an optional valid slug override', () => {
    expect(() =>
      validatePost({ ...validPost, slug: 'hello-world' }),
    ).not.toThrow();
  });

  it('accepts an empty update', () => {
    expect(() => validatePost({})).not.toThrow();
  });

  it('rejects an empty title on create', () => {
    expectFieldError(
      () => validatePost({ ...validPost, title: '' }),
      'title',
    );
  });

  it('rejects a title longer than 200 characters', () => {
    expectFieldError(
      () => validatePost({ ...validPost, title: 'a'.repeat(201) }),
      'title',
    );
  });

  it('rejects an empty body on create', () => {
    expectFieldError(
      () => validatePost({ ...validPost, body: '' }),
      'body',
    );
  });

  it('rejects a body longer than 100,000 characters', () => {
    expectFieldError(
      () => validatePost({ ...validPost, body: 'a'.repeat(100_001) }),
      'body',
    );
  });

  it('rejects an unknown category', () => {
    expectFieldError(
      () =>
        validatePost({
          ...validPost,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          category: 'Bogus' as any,
        }),
      'category',
    );
  });

  it('rejects an unknown status', () => {
    expectFieldError(
      () =>
        validatePost({
          ...validPost,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          status: 'archived' as any,
        }),
      'status',
    );
  });

  it('rejects a slug containing invalid characters', () => {
    expectFieldError(
      () => validatePost({ ...validPost, slug: 'Hello World' }),
      'slug',
    );
  });

  it('rejects a slug longer than 200 characters', () => {
    expectFieldError(
      () => validatePost({ ...validPost, slug: 'a'.repeat(201) }),
      'slug',
    );
  });

  it('rejects a featuredImageUrl that is not https', () => {
    expectFieldError(
      () =>
        validatePost({
          ...validPost,
          featuredImageUrl: 'http://example.com/image.png',
        }),
      'featuredImageUrl',
    );
  });

  it('reports multiple field errors at once', () => {
    try {
      validatePost({ ...validPost, title: '', body: '' });
      throw new Error('expected ValidationError');
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
      const ve = err as ValidationError;
      expect(Object.keys(ve.fieldErrors!).sort()).toEqual(['body', 'title']);
    }
  });
});

// ---------------------------------------------------------------------------
// validateProject
// ---------------------------------------------------------------------------

describe('validateProject', () => {
  it('accepts a well-formed create input', () => {
    expect(() => validateProject(validProject)).not.toThrow();
  });

  it('accepts a project with a live demo URL', () => {
    expect(() =>
      validateProject({
        ...validProject,
        liveDemoUrl: 'https://demo.example.com',
      }),
    ).not.toThrow();
  });

  it('rejects an empty title', () => {
    expectFieldError(
      () => validateProject({ ...validProject, title: '' }),
      'title',
    );
  });

  it('rejects a title longer than 200 characters', () => {
    expectFieldError(
      () => validateProject({ ...validProject, title: 'a'.repeat(201) }),
      'title',
    );
  });

  it('rejects a description longer than 500 characters', () => {
    expectFieldError(
      () =>
        validateProject({ ...validProject, description: 'a'.repeat(501) }),
      'description',
    );
  });

  it('rejects an empty techStack', () => {
    expectFieldError(
      () => validateProject({ ...validProject, techStack: [] }),
      'techStack',
    );
  });

  it('rejects a techStack with more than 8 items', () => {
    expectFieldError(
      () =>
        validateProject({
          ...validProject,
          techStack: Array.from({ length: 9 }, (_, i) => `tag${i}`),
        }),
      'techStack',
    );
  });

  it('rejects a techStack item longer than 50 characters', () => {
    expectFieldError(
      () =>
        validateProject({
          ...validProject,
          techStack: ['ok', 'a'.repeat(51)],
        }),
      'techStack[1]',
    );
  });

  it('rejects a missing githubUrl', () => {
    expectFieldError(
      () => validateProject({ ...validProject, githubUrl: '' }),
      'githubUrl',
    );
  });

  it('rejects an http githubUrl', () => {
    expectFieldError(
      () =>
        validateProject({
          ...validProject,
          githubUrl: 'http://github.com/example/example-project',
        }),
      'githubUrl',
    );
  });

  it('rejects a malformed githubUrl', () => {
    expectFieldError(
      () => validateProject({ ...validProject, githubUrl: 'not a url' }),
      'githubUrl',
    );
  });

  it('rejects a non-https liveDemoUrl', () => {
    expectFieldError(
      () =>
        validateProject({
          ...validProject,
          liveDemoUrl: 'http://example.com',
        }),
      'liveDemoUrl',
    );
  });
});

// ---------------------------------------------------------------------------
// validatePublication
// ---------------------------------------------------------------------------

describe('validatePublication', () => {
  it('accepts a well-formed create input', () => {
    expect(() => validatePublication(validPublication)).not.toThrow();
  });

  it('rejects an empty title', () => {
    expectFieldError(
      () => validatePublication({ ...validPublication, title: '' }),
      'title',
    );
  });

  it('rejects a title longer than 200 characters', () => {
    expectFieldError(
      () =>
        validatePublication({ ...validPublication, title: 'a'.repeat(201) }),
      'title',
    );
  });

  it('rejects an empty venue', () => {
    expectFieldError(
      () => validatePublication({ ...validPublication, venue: '' }),
      'venue',
    );
  });

  it('rejects a venue longer than 100 characters', () => {
    expectFieldError(
      () =>
        validatePublication({ ...validPublication, venue: 'a'.repeat(101) }),
      'venue',
    );
  });

  it('rejects a publishedDate not in YYYY-MM-DD format', () => {
    expectFieldError(
      () =>
        validatePublication({
          ...validPublication,
          publishedDate: '2024/01/15',
        }),
      'publishedDate',
    );
  });

  it('rejects an invalid calendar date', () => {
    expectFieldError(
      () =>
        validatePublication({
          ...validPublication,
          publishedDate: '2024-02-30',
        }),
      'publishedDate',
    );
  });

  it('rejects a non-https externalUrl', () => {
    expectFieldError(
      () =>
        validatePublication({
          ...validPublication,
          externalUrl: 'http://example.com',
        }),
      'externalUrl',
    );
  });

  it('accepts an explicit null description', () => {
    expect(() =>
      validatePublication({ ...validPublication, description: null }),
    ).not.toThrow();
  });

  it('accepts a short description', () => {
    expect(() =>
      validatePublication({
        ...validPublication,
        description: 'A short abstract.',
      }),
    ).not.toThrow();
  });

  it('rejects a description over 2000 chars', () => {
    expectFieldError(
      () =>
        validatePublication({
          ...validPublication,
          description: 'a'.repeat(2001),
        }),
      'description',
    );
  });
});

// ---------------------------------------------------------------------------
// validateTalk
// ---------------------------------------------------------------------------

describe('validateTalk', () => {
  it('accepts a well-formed create input', () => {
    expect(() => validateTalk(validTalk)).not.toThrow();
  });

  it('accepts a talk with optional URLs', () => {
    expect(() =>
      validateTalk({
        ...validTalk,
        recordingUrl: 'https://example.com/recording',
        sessionPageUrl: 'https://example.com/session',
      }),
    ).not.toThrow();
  });

  it('accepts a talk with no description (description is optional)', () => {
    const { description: _omit, ...rest } = validTalk;
    expect(() => validateTalk(rest)).not.toThrow();
    expect(() => validateTalk({ ...rest, description: null })).not.toThrow();
  });

  it('accepts admin-only metadata fields when provided', () => {
    expect(() =>
      validateTalk({
        ...validTalk,
        sessionId: 'ARC304',
        sessionType: 'Workshop',
        contentCsat: 4.55,
        speakerCsat: 4.74,
      }),
    ).not.toThrow();
  });

  it('rejects an empty eventName (Requirement 6.9)', () => {
    expectFieldError(
      () => validateTalk({ ...validTalk, eventName: '' }),
      'eventName',
    );
  });

  it('rejects an empty sessionTitle (Requirement 6.9)', () => {
    expectFieldError(
      () => validateTalk({ ...validTalk, sessionTitle: '' }),
      'sessionTitle',
    );
  });

  it('rejects a year below 2000', () => {
    expectFieldError(() => validateTalk({ ...validTalk, year: 1999 }), 'year');
  });

  it('rejects a year above 2099', () => {
    expectFieldError(() => validateTalk({ ...validTalk, year: 2100 }), 'year');
  });

  it('rejects a non-integer year', () => {
    expectFieldError(
      () => validateTalk({ ...validTalk, year: 2024.5 }),
      'year',
    );
  });

  it('rejects an eventName longer than 200 characters', () => {
    expectFieldError(
      () => validateTalk({ ...validTalk, eventName: 'a'.repeat(201) }),
      'eventName',
    );
  });

  it('rejects a sessionTitle longer than 200 characters', () => {
    expectFieldError(
      () => validateTalk({ ...validTalk, sessionTitle: 'a'.repeat(201) }),
      'sessionTitle',
    );
  });

  it('rejects a description longer than 300 characters when provided', () => {
    expectFieldError(
      () => validateTalk({ ...validTalk, description: 'a'.repeat(301) }),
      'description',
    );
  });

  it('rejects a non-https recordingUrl', () => {
    expectFieldError(
      () =>
        validateTalk({
          ...validTalk,
          recordingUrl: 'http://example.com/recording',
        }),
      'recordingUrl',
    );
  });

  it('rejects a non-https sessionPageUrl', () => {
    expectFieldError(
      () =>
        validateTalk({
          ...validTalk,
          sessionPageUrl: 'ftp://example.com/session',
        }),
      'sessionPageUrl',
    );
  });

  it('rejects a contentCsat outside 0..5', () => {
    expectFieldError(
      () => validateTalk({ ...validTalk, contentCsat: 5.1 }),
      'contentCsat',
    );
    expectFieldError(
      () => validateTalk({ ...validTalk, contentCsat: -0.5 }),
      'contentCsat',
    );
  });

  it('rejects a speakerCsat outside 0..5', () => {
    expectFieldError(
      () => validateTalk({ ...validTalk, speakerCsat: 10 }),
      'speakerCsat',
    );
  });

  it('rejects a sessionId longer than 50 characters', () => {
    expectFieldError(
      () => validateTalk({ ...validTalk, sessionId: 'a'.repeat(51) }),
      'sessionId',
    );
  });
});

// ---------------------------------------------------------------------------
// validateSkillGroup
// ---------------------------------------------------------------------------

describe('validateSkillGroup', () => {
  it('accepts a well-formed input', () => {
    expect(() => validateSkillGroup(validSkillGroup)).not.toThrow();
  });

  it('rejects an empty groupName', () => {
    expectFieldError(
      () => validateSkillGroup({ ...validSkillGroup, groupName: '' }),
      'groupName',
    );
  });

  it('rejects a groupName longer than 100 characters', () => {
    expectFieldError(
      () =>
        validateSkillGroup({
          ...validSkillGroup,
          groupName: 'a'.repeat(101),
        }),
      'groupName',
    );
  });

  it('rejects an empty skills array', () => {
    expectFieldError(
      () => validateSkillGroup({ ...validSkillGroup, skills: [] }),
      'skills',
    );
  });

  it('rejects a skills array with more than 50 items', () => {
    expectFieldError(
      () =>
        validateSkillGroup({
          ...validSkillGroup,
          skills: Array.from({ length: 51 }, (_, i) => `s${i}`),
        }),
      'skills',
    );
  });

  it('rejects a skill name longer than 50 characters', () => {
    expectFieldError(
      () =>
        validateSkillGroup({
          ...validSkillGroup,
          skills: ['ok', 'a'.repeat(51)],
        }),
      'skills[1]',
    );
  });

  it('rejects a non-integer sortOrder', () => {
    expectFieldError(
      () => validateSkillGroup({ ...validSkillGroup, sortOrder: 1.5 }),
      'sortOrder',
    );
  });
});

// ---------------------------------------------------------------------------
// Non-object input
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// validateSeries
// ---------------------------------------------------------------------------

const VALID_SERIES_CREATE: CreateSeriesInput = {
  title: 'Studying for the AWS SAA',
  description: 'Daily posts tracking my exam preparation journey.',
  status: 'active',
};

describe('validateSeries', () => {
  it('accepts a well-formed create input', () => {
    expect(() => validateSeries(VALID_SERIES_CREATE)).not.toThrow();
  });

  it('accepts a create input with optional slug and coverImageUrl', () => {
    expect(() =>
      validateSeries({
        ...VALID_SERIES_CREATE,
        slug: 'aws-saa-study',
        coverImageUrl: 'https://example.com/cover.jpg',
      }),
    ).not.toThrow();
  });

  it('accepts an empty update (all fields optional)', () => {
    expect(() => validateSeries({})).not.toThrow();
  });

  it('rejects an empty title', () => {
    expect(() =>
      validateSeries({ ...VALID_SERIES_CREATE, title: '' }),
    ).toThrow(ValidationError);
  });

  it('rejects a title longer than 200 characters', () => {
    expect(() =>
      validateSeries({ ...VALID_SERIES_CREATE, title: 'x'.repeat(201) }),
    ).toThrow(ValidationError);
  });

  it('rejects an empty description', () => {
    expect(() =>
      validateSeries({ ...VALID_SERIES_CREATE, description: '' }),
    ).toThrow(ValidationError);
  });

  it('rejects a description longer than 1000 characters', () => {
    expect(() =>
      validateSeries({ ...VALID_SERIES_CREATE, description: 'x'.repeat(1001) }),
    ).toThrow(ValidationError);
  });

  it('rejects an unknown status', () => {
    expect(() =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      validateSeries({ ...VALID_SERIES_CREATE, status: 'published' as any }),
    ).toThrow(ValidationError);
  });

  it('rejects a slug containing invalid characters', () => {
    expect(() =>
      validateSeries({ ...VALID_SERIES_CREATE, slug: 'My Series!' }),
    ).toThrow(ValidationError);
  });

  it('rejects a slug longer than 200 characters', () => {
    expect(() =>
      validateSeries({ ...VALID_SERIES_CREATE, slug: 'a'.repeat(201) }),
    ).toThrow(ValidationError);
  });

  it('rejects a non-https coverImageUrl', () => {
    expect(() =>
      validateSeries({
        ...VALID_SERIES_CREATE,
        coverImageUrl: 'http://example.com/cover.jpg',
      }),
    ).toThrow(ValidationError);
  });

  it('accepts a null coverImageUrl', () => {
    expect(() =>
      validateSeries({ ...VALID_SERIES_CREATE, coverImageUrl: null }),
    ).not.toThrow();
  });
});

describe('validators reject non-object input', () => {
  it.each([
    ['validatePost', validatePost],
    ['validateProject', validateProject],
    ['validatePublication', validatePublication],
    ['validateTalk', validateTalk],
    ['validateSkillGroup', validateSkillGroup],
    ['validateSeries', validateSeries],
  ] as const)('%s rejects null and arrays', (_name, fn) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(() => fn(null as any)).toThrow(ValidationError);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(() => fn([] as any)).toThrow(ValidationError);
  });
});
