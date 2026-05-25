// SPDX-License-Identifier: Apache-2.0
//
// Unit tests for the admin client-side form validators
// (`components/admin/validators.ts`).
//
// Validates: Requirements 9.14, 10.2, 10.3, 6.9
//
// Coverage:
//  - `validateRequiredString` rejects empty / whitespace-only values and
//    values that exceed the configured maximum length (Post title > 200,
//    required Talk fields).
//  - `validateBoundedString` enforces the upper bound on long-form fields
//    (Post body > 100,000 characters).
//  - `validateHttpsUrl` rejects malformed URLs and non-HTTPS schemes
//    (project GitHub URL, publication external URL).
//  - `validateOptionalHttpsUrl` treats empty input as valid but otherwise
//    delegates to `validateHttpsUrl`.
//  - `validateTalkYear` rejects empty input, non-integer input, and values
//    outside the 2000–2099 inclusive range, accepts in-range integers.
//  - Required Talk fields (event name, session title) reject empty strings
//    via `validateRequiredString`.
//
// These tests only exercise pure validator functions and require neither a
// DOM nor a network — the server remains the source of truth and is tested
// separately under `src/__tests__/repository.write.unit.test.ts`.

import { describe, expect, it } from 'vitest';

import {
  TALK_YEAR_MAX,
  TALK_YEAR_MIN,
  TITLE_MAX,
  validateBoundedString,
  validateHttpsUrl,
  validateOptionalHttpsUrl,
  validateRequiredString,
  validateTalkYear,
} from '../../components/admin/validators';

const POST_BODY_MAX = 100_000;

describe('validateRequiredString', () => {
  it('rejects an empty title (Requirement 9.14)', () => {
    expect(validateRequiredString('', 'Title', TITLE_MAX)).toBe(
      'Title is required',
    );
  });

  it('rejects a whitespace-only title (Requirement 9.14)', () => {
    expect(validateRequiredString('   \t\n', 'Title', TITLE_MAX)).toBe(
      'Title is required',
    );
  });

  it('rejects a title longer than 200 characters (Requirement 9.14)', () => {
    const tooLong = 'a'.repeat(TITLE_MAX + 1);
    expect(validateRequiredString(tooLong, 'Title', TITLE_MAX)).toBe(
      `Title must be ${TITLE_MAX} characters or fewer`,
    );
  });

  it('accepts a title at exactly the maximum length (Requirement 9.14)', () => {
    const exact = 'a'.repeat(TITLE_MAX);
    expect(validateRequiredString(exact, 'Title', TITLE_MAX)).toBeNull();
  });

  it('accepts a typical Post title (Requirement 9.14)', () => {
    expect(
      validateRequiredString('Hello world', 'Title', TITLE_MAX),
    ).toBeNull();
  });

  it('rejects an empty Post body and identifies the field (Requirement 9.14)', () => {
    expect(validateRequiredString('', 'Body', POST_BODY_MAX)).toBe(
      'Body is required',
    );
  });

  it('rejects empty required Talk fields (Requirement 6.9)', () => {
    expect(validateRequiredString('', 'Event name', 200)).toBe(
      'Event name is required',
    );
    expect(validateRequiredString('', 'Session title', TITLE_MAX)).toBe(
      'Session title is required',
    );
  });
});

describe('validateBoundedString', () => {
  it('rejects a Post body longer than 100,000 characters (Requirement 9.14)', () => {
    const tooLong = 'a'.repeat(POST_BODY_MAX + 1);
    expect(validateBoundedString(tooLong, 'Body', POST_BODY_MAX)).toBe(
      `Body must be ${POST_BODY_MAX} characters or fewer`,
    );
  });

  it('accepts a Post body at exactly 100,000 characters', () => {
    const exact = 'a'.repeat(POST_BODY_MAX);
    expect(validateBoundedString(exact, 'Body', POST_BODY_MAX)).toBeNull();
  });

  it('accepts an empty bounded string (optional fields are allowed to be blank)', () => {
    expect(validateBoundedString('', 'Body', POST_BODY_MAX)).toBeNull();
  });
});

describe('validateHttpsUrl', () => {
  it('rejects an invalid GitHub URL (Requirement 10.2)', () => {
    expect(validateHttpsUrl('not a url', 'GitHub URL')).toBe(
      'GitHub URL must be a valid URL',
    );
  });

  it('rejects a non-HTTPS GitHub URL (Requirement 10.2)', () => {
    expect(validateHttpsUrl('http://github.com/x/y', 'GitHub URL')).toBe(
      'GitHub URL must use the https:// scheme',
    );
  });

  it('rejects an empty GitHub URL (Requirement 10.2)', () => {
    expect(validateHttpsUrl('', 'GitHub URL')).toBe('GitHub URL is required');
  });

  it('accepts a valid HTTPS GitHub URL (Requirement 10.2)', () => {
    expect(
      validateHttpsUrl('https://github.com/joe/repo', 'GitHub URL'),
    ).toBeNull();
  });

  it('rejects an invalid publication external URL (Requirement 10.3)', () => {
    expect(validateHttpsUrl('://broken', 'External URL')).toBe(
      'External URL must be a valid URL',
    );
  });

  it('rejects a non-HTTPS publication external URL (Requirement 10.3)', () => {
    expect(validateHttpsUrl('http://example.com/paper', 'External URL')).toBe(
      'External URL must use the https:// scheme',
    );
  });

  it('accepts a valid HTTPS publication external URL (Requirement 10.3)', () => {
    expect(
      validateHttpsUrl('https://example.com/paper', 'External URL'),
    ).toBeNull();
  });
});

describe('validateOptionalHttpsUrl', () => {
  it('treats an empty optional URL as valid', () => {
    expect(validateOptionalHttpsUrl('', 'Live demo URL')).toBeNull();
  });

  it('treats whitespace-only optional URL as valid', () => {
    expect(validateOptionalHttpsUrl('   ', 'Live demo URL')).toBeNull();
  });

  it('still rejects a malformed optional URL when one is provided', () => {
    expect(validateOptionalHttpsUrl('not a url', 'Live demo URL')).toBe(
      'Live demo URL must be a valid URL',
    );
  });

  it('still rejects a non-HTTPS optional URL when one is provided', () => {
    expect(validateOptionalHttpsUrl('http://demo.example', 'Live demo URL')).toBe(
      'Live demo URL must use the https:// scheme',
    );
  });
});

describe('validateTalkYear', () => {
  it('rejects an empty year (Requirement 6.9)', () => {
    expect(validateTalkYear('')).toBe('Year is required');
  });

  it('rejects a year below the lower bound (Requirement 10 / Talk year range)', () => {
    expect(validateTalkYear(TALK_YEAR_MIN - 1)).toBe(
      `Year must be between ${TALK_YEAR_MIN} and ${TALK_YEAR_MAX}`,
    );
  });

  it('rejects a year above the upper bound (Requirement 10 / Talk year range)', () => {
    expect(validateTalkYear(TALK_YEAR_MAX + 1)).toBe(
      `Year must be between ${TALK_YEAR_MIN} and ${TALK_YEAR_MAX}`,
    );
  });

  it('rejects a non-integer year', () => {
    expect(validateTalkYear('twenty-twenty-four')).toBe(
      'Year must be a whole number',
    );
    expect(validateTalkYear(2024.5)).toBe('Year must be a whole number');
  });

  it('accepts the lower-bound year', () => {
    expect(validateTalkYear(TALK_YEAR_MIN)).toBeNull();
  });

  it('accepts the upper-bound year', () => {
    expect(validateTalkYear(TALK_YEAR_MAX)).toBeNull();
  });

  it('accepts a typical in-range year, both as a number and as a string', () => {
    expect(validateTalkYear(2024)).toBeNull();
    expect(validateTalkYear('2024')).toBeNull();
  });
});
