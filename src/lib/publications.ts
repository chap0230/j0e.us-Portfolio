/**
 * Pure helpers describing the public Writing-section contract for the
 * {@link Publication} entity: ordering by `publishedDate` descending with a
 * stable tie-breaker.
 *
 * The DynamoDB GSI1 design (see design.md "Access Patterns") returns
 * publications ordered by `publishedDate` descending at query time. This
 * module captures the same contract as a plain in-memory function so we
 * can:
 *
 *   1. Property-test the contract independently of DynamoDB
 *      (see src/__tests__/publications.property.test.ts).
 *   2. Re-sort defensively on the client (see components/sections/writing.tsx)
 *      so the section is correct even if the API order ever drifts.
 *
 * Framework-agnostic — no Node.js or DOM imports.
 *
 * Requirements: 5.6, 5.7
 */

import type { Publication } from '../types/index';

/**
 * Returns a new array of `publications` ordered by `publishedDate`
 * descending. ECMAScript 2019+ specifies `Array.prototype.sort` as stable,
 * so two publications sharing the same `publishedDate` retain their
 * relative input order — satisfying Requirement 5.7 (same-date publications
 * display in the order they were added to the Content_Store) without
 * threading an explicit secondary key through the API response.
 *
 * Pure: does not mutate the input array.
 */
export function sortPublicationsByDateDesc(
  publications: readonly Publication[],
): Publication[] {
  return [...publications].sort((a, b) => {
    if (a.publishedDate < b.publishedDate) return 1;
    if (a.publishedDate > b.publishedDate) return -1;
    return 0;
  });
}
