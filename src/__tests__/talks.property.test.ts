// Validates: Requirements 6.7
// Property 9: Talks Sort Order

import { describe, it } from 'vitest';
import * as fc from 'fast-check';

import { sortTalksByYearDesc } from '../lib/talks';
import type { Talk } from '../types/index';

/**
 * Property-based tests for the Speaking-section ordering contract for
 * {@link Talk} entries.
 *
 *   sortTalksByYearDesc(talks)
 *
 * SHALL return a new array containing the same talks, ordered by `year`
 * descending. Requirement 6.7 only requires year-descending ordering; it
 * does not define a tie-breaker for talks sharing a year, so this property
 * intentionally does NOT assert anything about within-year ordering.
 *
 * Validates: Requirements 6.7
 */

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

/**
 * Year arbitrary constrained to the 2000–2099 range from the data model
 * (see design.md / Requirement 6.2). Drawn from a small bag rather than a
 * uniform integer so generated arrays produce ties on `year` and exercise
 * the "non-strictly descending" branch of the assertion.
 */
const YEAR_BAG = [2018, 2019, 2020, 2021, 2022, 2023, 2024] as const;
const yearArb = fc.constantFrom(...YEAR_BAG);

const isoTimestampArb = fc
  .date({
    min: new Date('1970-01-01T00:00:00.000Z'),
    max: new Date('2100-01-01T00:00:00.000Z'),
    noInvalidDate: true,
  })
  .map((d) => d.toISOString());

/**
 * Single Talk arbitrary. Only `id` and `year` drive the sort contract; the
 * other fields are populated so the value is a structurally valid Talk.
 */
const talkArb: fc.Arbitrary<Talk> = fc
  .record({
    id: fc.uuid(),
    eventName: fc.string({ maxLength: 200 }),
    sessionTitle: fc.string({ maxLength: 200 }),
    year: yearArb,
    description: fc.oneof(fc.string({ maxLength: 300 }), fc.constant(null)),
    recordingUrl: fc.oneof(fc.webUrl(), fc.constant(null)),
    sessionPageUrl: fc.oneof(fc.webUrl(), fc.constant(null)),
    sessionId: fc.oneof(fc.string({ maxLength: 50 }), fc.constant(null)),
    sessionType: fc.oneof(fc.string({ maxLength: 80 }), fc.constant(null)),
    contentCsat: fc.oneof(fc.double({ min: 0, max: 5 }), fc.constant(null)),
    speakerCsat: fc.oneof(fc.double({ min: 0, max: 5 }), fc.constant(null)),
    createdAt: isoTimestampArb,
    updatedAt: isoTimestampArb,
  })
  .map((fields): Talk => ({
    PK: `TALK#${fields.id}`,
    SK: `TALK#${fields.id}`,
    GSI1PK: 'TALK#all',
    GSI1SK: String(fields.year).padStart(4, '0'),
    id: fields.id,
    entityType: 'TALK',
    eventName: fields.eventName,
    sessionTitle: fields.sessionTitle,
    year: fields.year,
    description: fields.description,
    recordingUrl: fields.recordingUrl,
    sessionPageUrl: fields.sessionPageUrl,
    sessionId: fields.sessionId,
    sessionType: fields.sessionType,
    contentCsat: fields.contentCsat,
    speakerCsat: fields.speakerCsat,
    createdAt: fields.createdAt,
    updatedAt: fields.updatedAt,
  }));

/**
 * Up to 50 talks per case keeps each property run fast while exercising
 * collections large enough to force ties given the 7-element year bag.
 */
const talksArb = fc.uniqueArray(talkArb, {
  maxLength: 50,
  selector: (t) => t.id,
});

// ---------------------------------------------------------------------------
// Property 9 — Talks Sort Order
// ---------------------------------------------------------------------------

describe('Talks ordering contract — property tests', () => {
  /**
   * Property 9: Talks Sort Order
   *
   * For any collection of talks:
   *   - The output length equals the input length.
   *   - Every input talk appears exactly once in the output.
   *   - The output is non-strictly descending by `year`.
   *   - The function does not mutate its input.
   *
   * Validates: Requirements 6.7
   */
  it('Property 9: result is non-strictly descending by year and contains the same talks as the input', () => {
    fc.assert(
      fc.property(talksArb, (talks) => {
        // Snapshot the input so we can verify the function did not mutate
        // it (the helper documents itself as pure).
        const inputSnapshot = talks.map((t) => t.id);

        const result = sortTalksByYearDesc(talks);

        // (a) Length preserved.
        if (result.length !== talks.length) return false;

        // (b) Same multiset of talks. `id` is unique by construction
        //     (uniqueArray selector).
        const inputIds = new Set(talks.map((t) => t.id));
        const resultIds = new Set(result.map((t) => t.id));
        if (inputIds.size !== resultIds.size) return false;
        for (const id of inputIds) {
          if (!resultIds.has(id)) return false;
        }

        // (c) Non-strictly descending by year.
        for (let i = 1; i < result.length; i += 1) {
          if (result[i - 1]!.year < result[i]!.year) return false;
        }

        // (d) Input untouched.
        if (talks.length !== inputSnapshot.length) return false;
        for (let i = 0; i < talks.length; i += 1) {
          if (talks[i]!.id !== inputSnapshot[i]) return false;
        }

        return true;
      }),
    );
  });
});
