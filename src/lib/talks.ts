/**
 * Pure helpers describing the public Speaking-section contract for the
 * {@link Talk} entity: ordering by `year` descending.
 *
 * The DynamoDB GSI1 design (see design.md "Access Patterns") returns
 * talks ordered by zero-padded year descending at query time. This module
 * captures the same contract as a plain in-memory function so we can:
 *
 *   1. Property-test the contract independently of DynamoDB
 *      (see src/__tests__/talks.property.test.ts).
 *   2. Re-sort defensively on the client (see components/sections/speaking.tsx)
 *      so the section is correct even if the API order ever drifts.
 *
 * Framework-agnostic — no Node.js or DOM imports.
 *
 * Requirements: 6.7
 */

import type { Talk } from '../types/index';

/**
 * Returns a new array of `talks` ordered by `year` descending. The sort is
 * stable, so two talks sharing the same year retain their relative input
 * order; the design doesn't define a public tie-breaker for talks the way
 * it does for publications, so callers must not rely on the within-year
 * ordering.
 *
 * Pure: does not mutate the input array.
 */
export function sortTalksByYearDesc(talks: readonly Talk[]): Talk[] {
  return [...talks].sort((a, b) => b.year - a.year);
}
