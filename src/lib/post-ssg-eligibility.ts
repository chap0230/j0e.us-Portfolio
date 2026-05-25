import type { Post } from '../types/index';

/**
 * How long a post must sit unchanged before it auto-migrates from the
 * dynamic (404-fallback / client-rendered) path to a static-export
 * page with full per-post `<meta og:*>` tags.
 *
 * Tuned to be long enough that a freshly-published post doesn't get
 * indexed under stale metadata if the author tweaks it shortly after
 * hitting publish, but short enough that the SEO benefits of SSG kick
 * in within a day.
 */
export const SSG_AGE_THRESHOLD_HOURS = 24;

/**
 * Decide whether a post should be emitted as a static HTML file by
 * `generateStaticParams()` at build time.
 *
 *   - `ssgEnabled === true`  → always emit (admin opt-in override)
 *   - `ssgEnabled === false` → never emit (admin opt-out override)
 *   - `ssgEnabled` unset     → emit iff `updatedAt` is older than
 *                              `SSG_AGE_THRESHOLD_HOURS`
 *
 * Posts in non-`published` states never qualify regardless of the
 * other flags — a draft has no public URL, an unpublished post is
 * intentionally hidden, and a scheduled post hasn't gone live yet.
 *
 * `now` is injectable so build-time callers can pass a deterministic
 * clock for testing; in production it defaults to `Date.now()`.
 */
export function isPostSsgEligible(
  post: Pick<Post, 'status' | 'updatedAt' | 'ssgEnabled'>,
  now: number = Date.now(),
): boolean {
  if (post.status !== 'published') return false;
  if (post.ssgEnabled === true) return true;
  if (post.ssgEnabled === false) return false;
  // `ssgEnabled` is null/undefined — apply the 24h rule.
  const updatedAtMs = Date.parse(post.updatedAt);
  if (!Number.isFinite(updatedAtMs)) return false;
  const ageHours = (now - updatedAtMs) / (60 * 60 * 1000);
  return ageHours >= SSG_AGE_THRESHOLD_HOURS;
}

/**
 * Lightweight summary of which branch the eligibility decision came
 * from — used by the admin post-edit form to show the current
 * effective state under the toggle.
 */
export type SsgStatus =
  | 'forced-ssg' // ssgEnabled === true
  | 'forced-dynamic' // ssgEnabled === false
  | 'auto-ssg' // null + >= 24h old
  | 'auto-dynamic' // null + < 24h old
  | 'not-published'; // status !== 'published'

export function describeSsgStatus(
  post: Pick<Post, 'status' | 'updatedAt' | 'ssgEnabled'>,
  now: number = Date.now(),
): SsgStatus {
  if (post.status !== 'published') return 'not-published';
  if (post.ssgEnabled === true) return 'forced-ssg';
  if (post.ssgEnabled === false) return 'forced-dynamic';
  return isPostSsgEligible(post, now) ? 'auto-ssg' : 'auto-dynamic';
}
