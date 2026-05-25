// Validates: Requirements 5.6, 5.7
// Property 8: Publications Sort Order

import { describe, it } from 'vitest';
import * as fc from 'fast-check';

import { sortPublicationsByDateDesc } from '../lib/publications';
import type { Publication } from '../types/index';

/**
 * Property-based tests for the Writing-section ordering contract for
 * {@link Publication} entries.
 *
 *   sortPublicationsByDateDesc(publications)
 *
 * SHALL return a new array containing the same publications, ordered by
 * `publishedDate` descending. When two publications share the same
 * `publishedDate`, their relative order in the input SHALL be preserved
 * (stable sort) — this is what surfaces Requirement 5.7's "in the order
 * they were added to the Content_Store" rule on the client.
 *
 * Validates: Requirements 5.6, 5.7
 */

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

/**
 * Calendar-date arbitrary in the `YYYY-MM-DD` form used by `Publication.publishedDate`
 * (per the data model in design.md). Drawn from a small bag of dates so that
 * the generated arrays exercise the tie-preservation invariant — uniformly
 * sampling across years would leave nearly every date unique and Property 8's
 * stability check would never fire.
 */
const PUBLISHED_DATE_BAG = [
  '2020-01-01',
  '2021-06-15',
  '2022-03-30',
  '2023-09-09',
  '2024-03-15',
  '2024-12-31',
] as const;
const publishedDateArb = fc.constantFrom(...PUBLISHED_DATE_BAG);

const isoTimestampArb = fc
  .date({
    min: new Date('1970-01-01T00:00:00.000Z'),
    max: new Date('2100-01-01T00:00:00.000Z'),
    noInvalidDate: true,
  })
  .map((d) => d.toISOString());

/**
 * Single Publication arbitrary. Only `id` and `publishedDate` drive the
 * sort contract; the other fields are populated so the value is a
 * structurally valid Publication.
 */
const publicationArb: fc.Arbitrary<Publication> = fc
  .record({
    id: fc.uuid(),
    title: fc.string({ maxLength: 200 }),
    venue: fc.string({ maxLength: 100 }),
    publishedDate: publishedDateArb,
    externalUrl: fc.webUrl(),
    createdAt: isoTimestampArb,
    updatedAt: isoTimestampArb,
  })
  .map((fields): Publication => ({
    PK: `PUBLICATION#${fields.id}`,
    SK: `PUBLICATION#${fields.id}`,
    GSI1PK: 'PUBLICATION#all',
    GSI1SK: fields.publishedDate,
    id: fields.id,
    entityType: 'PUBLICATION',
    title: fields.title,
    venue: fields.venue,
    publishedDate: fields.publishedDate,
    externalUrl: fields.externalUrl,
    description: null,
    createdAt: fields.createdAt,
    updatedAt: fields.updatedAt,
  }));

/**
 * Up to 50 publications per case keeps each property run fast while still
 * generating enough collisions on `publishedDate` to exercise the stability
 * invariant.
 */
const publicationsArb = fc.uniqueArray(publicationArb, {
  maxLength: 50,
  selector: (p) => p.id,
});

// ---------------------------------------------------------------------------
// Property 8 — Publications Sort Order
// ---------------------------------------------------------------------------

describe('Publications ordering contract — property tests', () => {
  /**
   * Property 8: Publications Sort Order
   *
   * For any collection of publications:
   *   - The output length equals the input length (no insertions, no
   *     omissions).
   *   - Every input publication appears exactly once in the output.
   *   - The output is non-strictly descending by `publishedDate`.
   *   - Two publications sharing the same `publishedDate` appear in the
   *     output in the same relative order they appear in the input
   *     (stable sort) — this is the Requirement 5.7 tie-breaker.
   *   - The function does not mutate its input.
   *
   * Validates: Requirements 5.6, 5.7
   */
  it('Property 8: result is descending by publishedDate with stable ties (insertion order preserved)', () => {
    fc.assert(
      fc.property(publicationsArb, (publications) => {
        // Snapshot the input so we can verify the function did not mutate
        // it (the helper documents itself as pure).
        const inputSnapshot = publications.map((p) => p.id);

        const result = sortPublicationsByDateDesc(publications);

        // (a) Length preserved.
        if (result.length !== publications.length) return false;

        // (b) Same multiset of publications. `id` is unique by
        //     construction (uniqueArray selector).
        const inputIds = new Set(publications.map((p) => p.id));
        const resultIds = new Set(result.map((p) => p.id));
        if (inputIds.size !== resultIds.size) return false;
        for (const id of inputIds) {
          if (!resultIds.has(id)) return false;
        }

        // (c) Non-strictly descending by publishedDate.
        for (let i = 1; i < result.length; i += 1) {
          if (result[i - 1]!.publishedDate < result[i]!.publishedDate) {
            return false;
          }
        }

        // (d) Stable tie-breaker: for any two publications with the same
        //     publishedDate, their relative order in the result equals
        //     their relative order in the input.
        const inputIndex = new Map<string, number>();
        publications.forEach((p, i) => inputIndex.set(p.id, i));
        for (let i = 0; i < result.length; i += 1) {
          for (let j = i + 1; j < result.length; j += 1) {
            const a = result[i]!;
            const b = result[j]!;
            if (a.publishedDate === b.publishedDate) {
              const ai = inputIndex.get(a.id)!;
              const bi = inputIndex.get(b.id)!;
              if (ai > bi) return false;
            }
          }
        }

        // (e) Input untouched.
        if (publications.length !== inputSnapshot.length) return false;
        for (let i = 0; i < publications.length; i += 1) {
          if (publications[i]!.id !== inputSnapshot[i]) return false;
        }

        return true;
      }),
    );
  });
});
