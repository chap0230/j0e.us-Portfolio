/**
 * Client-side validators for the admin CRUD forms.
 *
 * These mirror the server-side rules in `src/lib/validation.ts` so that
 * common input mistakes are caught before a network round trip — the server
 * remains the source of truth and re-validates every payload.
 *
 * Each validator returns the human-readable error message for the field
 * (rendered next to the input), or `null` when the value passes.
 *
 * Requirements: 10.2 (project URL), 10.3 (publication URL), 10.4 (Talk year),
 * 6.9 (required Talk fields).
 */

const TITLE_MAX = 200;
const PROJECT_DESCRIPTION_MAX = 500;
const PUBLICATION_VENUE_MAX = 100;
const PUBLICATION_DESCRIPTION_MAX = 2000;
const TALK_DESCRIPTION_MAX = 300;
const TALK_SESSION_ID_MAX = 50;
const TALK_SESSION_TYPE_MAX = 80;
const TALK_CSAT_MIN = 0;
const TALK_CSAT_MAX = 5;
const SKILL_GROUP_NAME_MAX = 100;
const SKILL_NAME_MAX = 50;
const TECH_STACK_TAG_MAX = 50;
const TECH_STACK_MIN_ITEMS = 1;
const TECH_STACK_MAX_ITEMS = 8;
const SKILLS_MIN_ITEMS = 1;
const SKILLS_MAX_ITEMS = 50;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const TALK_YEAR_MIN = 2000;
export const TALK_YEAR_MAX = 2099;

export {
  TITLE_MAX,
  PROJECT_DESCRIPTION_MAX,
  PUBLICATION_VENUE_MAX,
  PUBLICATION_DESCRIPTION_MAX,
  TALK_DESCRIPTION_MAX,
  TALK_SESSION_ID_MAX,
  TALK_SESSION_TYPE_MAX,
  TALK_CSAT_MIN,
  TALK_CSAT_MAX,
  SKILL_GROUP_NAME_MAX,
  SKILL_NAME_MAX,
  TECH_STACK_TAG_MAX,
  TECH_STACK_MIN_ITEMS,
  TECH_STACK_MAX_ITEMS,
  SKILLS_MIN_ITEMS,
  SKILLS_MAX_ITEMS,
};

/**
 * Validate a required, length-bounded string (trimmed). Returns an error
 * message if empty or too long, or `null` when the value is acceptable.
 */
export function validateRequiredString(
  value: string,
  fieldLabel: string,
  maxLength: number,
): string | null {
  if (value.trim().length === 0) {
    return `${fieldLabel} is required`;
  }
  if (value.length > maxLength) {
    return `${fieldLabel} must be ${maxLength} characters or fewer`;
  }
  return null;
}

/**
 * Validate an optional, length-bounded string. Empty is OK; only the upper
 * bound is enforced.
 */
export function validateBoundedString(
  value: string,
  fieldLabel: string,
  maxLength: number,
): string | null {
  if (value.length > maxLength) {
    return `${fieldLabel} must be ${maxLength} characters or fewer`;
  }
  return null;
}

/**
 * Validate that `value` is a syntactically valid `https://` URL. Returns an
 * error message when the value is empty, parses as a non-URL, or uses a
 * non-HTTPS scheme. Use this for required URL fields.
 */
export function validateHttpsUrl(
  value: string,
  fieldLabel: string,
): string | null {
  if (value.trim().length === 0) {
    return `${fieldLabel} is required`;
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return `${fieldLabel} must be a valid URL`;
  }
  if (parsed.protocol !== 'https:') {
    return `${fieldLabel} must use the https:// scheme`;
  }
  return null;
}

/**
 * Same as {@link validateHttpsUrl} but treats an empty string as valid. Use
 * for optional URL inputs (e.g. `liveDemoUrl`, `recordingUrl`).
 */
export function validateOptionalHttpsUrl(
  value: string,
  fieldLabel: string,
): string | null {
  if (value.trim().length === 0) return null;
  return validateHttpsUrl(value, fieldLabel);
}

/**
 * Validate that `value` parses as a 4-digit calendar year between
 * {@link TALK_YEAR_MIN} and {@link TALK_YEAR_MAX} inclusive.
 *
 * Accepts both string (raw input) and number forms; an empty string is
 * treated as "missing" and returns the required-field error so the same
 * function can be used for the create path.
 */
export function validateTalkYear(value: string | number): string | null {
  if (typeof value === 'string' && value.trim().length === 0) {
    return 'Year is required';
  }
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    return 'Year must be a whole number';
  }
  if (n < TALK_YEAR_MIN || n > TALK_YEAR_MAX) {
    return `Year must be between ${TALK_YEAR_MIN} and ${TALK_YEAR_MAX}`;
  }
  return null;
}

/**
 * Validate an optional Customer Satisfaction (CSAT) score input on the
 * Talks form.  Empty string is treated as "not scored" and passes; a
 * non-empty value must parse to a finite number in [{@link TALK_CSAT_MIN},
 * {@link TALK_CSAT_MAX}].
 */
export function validateOptionalCsat(
  value: string,
  fieldLabel: string,
): string | null {
  if (value.trim().length === 0) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) {
    return `${fieldLabel} must be a number`;
  }
  if (n < TALK_CSAT_MIN || n > TALK_CSAT_MAX) {
    return `${fieldLabel} must be between ${TALK_CSAT_MIN} and ${TALK_CSAT_MAX}`;
  }
  return null;
}

/**
 * Validate an ISO `YYYY-MM-DD` date string. Both an empty string and a
 * non-matching pattern return errors; otherwise returns `null`.
 */
export function validateIsoDate(
  value: string,
  fieldLabel: string,
): string | null {
  if (value.trim().length === 0) {
    return `${fieldLabel} is required`;
  }
  if (!ISO_DATE_PATTERN.test(value)) {
    return `${fieldLabel} must be in YYYY-MM-DD format`;
  }
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number.parseInt(yearStr, 10);
  const month = Number.parseInt(monthStr, 10);
  const day = Number.parseInt(dayStr, 10);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return `${fieldLabel} must be a valid calendar date`;
  }
  return null;
}

/**
 * Split a comma-separated input into a trimmed, non-empty array of items.
 * Used for tech-stack / skills inputs where the user types
 * "TypeScript, AWS CDK, DynamoDB".
 */
export function splitCommaList(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Validate a tech-stack array (1–8 items, each ≤ 50 chars).
 */
export function validateTechStack(items: string[]): string | null {
  if (items.length < TECH_STACK_MIN_ITEMS) {
    return 'At least one tech stack tag is required';
  }
  if (items.length > TECH_STACK_MAX_ITEMS) {
    return `No more than ${TECH_STACK_MAX_ITEMS} tech stack tags`;
  }
  for (const item of items) {
    if (item.length > TECH_STACK_TAG_MAX) {
      return `Each tag must be ${TECH_STACK_TAG_MAX} characters or fewer`;
    }
  }
  return null;
}

/**
 * Validate a skill-list array (1–50 items, each ≤ 50 chars).
 */
export function validateSkillList(items: string[]): string | null {
  if (items.length < SKILLS_MIN_ITEMS) {
    return 'At least one skill is required';
  }
  if (items.length > SKILLS_MAX_ITEMS) {
    return `No more than ${SKILLS_MAX_ITEMS} skills`;
  }
  for (const item of items) {
    if (item.length > SKILL_NAME_MAX) {
      return `Each skill must be ${SKILL_NAME_MAX} characters or fewer`;
    }
  }
  return null;
}

/**
 * Validate a `sortOrder` integer (any safe integer is permitted; non-numeric
 * input is rejected).
 */
export function validateSortOrder(value: string | number): string | null {
  if (typeof value === 'string' && value.trim().length === 0) {
    return 'Sort order is required';
  }
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    return 'Sort order must be a whole number';
  }
  return null;
}
