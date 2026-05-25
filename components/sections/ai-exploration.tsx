'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

import { CompactToggle, useCompactMode } from '../compact-toggle';
import { PostCard } from '../post-card';
import { apiClient } from '../../src/lib/api-client';
import type { Post } from '../../src/types/index';

/**
 * AISection — homepage spotlight on Joe's recent AI/ML writing.
 *
 * Fetches the three most recent published posts in the `AI` category from the
 * Content API on mount and renders them as `PostCard`s. Renders a placeholder
 * message (and no post entries) when no AI posts exist. Always renders a link
 * to the Feed pre-filtered to the AI category.
 *
 * Marked `'use client'` because the data is hydrated client-side from the
 * Content API after the static shell loads — consistent with the design doc's
 * "static shell + client fetch" pattern for content freshness.
 *
 * Implementation notes:
 * - The API server already returns posts ordered by `publishedAt` descending
 *   and filtered by category, but we re-filter, re-sort, and slice to three
 *   on the client as a defensive measure so an out-of-spec server response
 *   cannot leak non-AI posts or change the order.
 * - During the initial load we render no cards and no placeholder. The
 *   placeholder is reserved for the confirmed empty state (Requirement 3.3)
 *   so we don't flash "Posts coming soon." before the response arrives.
 * - On a network or API error we fall back to the empty state rather than
 *   surfacing a raw error — the section degrades gracefully so the rest of
 *   the homepage remains usable.
 *
 * Requirements:
 * - 3.1 Site displays a dedicated AI Exploration section.
 * - 3.2 Display the three most recent posts with category `AI`, sorted by
 *   publication date descending.
 * - 3.3 When no AI posts exist, display a placeholder and no post entries.
 * - 3.4 When AI posts exist, display them and not the placeholder.
 * - 3.5 Include a link navigating to the Feed pre-filtered to `AI`.
 * - 3.6 Render without requiring authentication.
 */

const AI_CATEGORY = 'AI' as const;
const MAX_POSTS = 3;

/**
 * Compare two posts by `publishedAt` for descending order. Posts with a
 * `null` publishedAt sort to the end so unpublished/draft items (which the
 * public API should never return, but we re-check defensively) never claim
 * the top slot.
 */
function comparePublishedDesc(a: Post, b: Post): number {
  const aTime = a.publishedAt ?? '';
  const bTime = b.publishedAt ?? '';
  if (aTime === bTime) return 0;
  if (aTime === '') return 1;
  if (bTime === '') return -1;
  return aTime < bTime ? 1 : -1;
}

export function AISection(): JSX.Element {
  // `null` represents the initial loading state; an array (possibly empty)
  // represents a resolved API response.
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [compact, setCompact] = useCompactMode('ai');

  useEffect(() => {
    let cancelled = false;

    apiClient
      .getPosts({ category: AI_CATEGORY, page: 1, limit: MAX_POSTS })
      .then((response) => {
        if (cancelled) return;
        const items = Array.isArray(response.items) ? response.items : [];
        const filtered = items
          .filter((post) => post.category === AI_CATEGORY)
          .slice() // copy before sort to avoid mutating the response
          .sort(comparePublishedDesc)
          .slice(0, MAX_POSTS);
        setPosts(filtered);
      })
      .catch(() => {
        if (cancelled) return;
        // Treat fetch failures as the empty state so the section still
        // renders cleanly. The typed API client already wraps raw network
        // errors in `ApiError`, so nothing leaks to the console here.
        setPosts([]);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section
      id="ai"
      aria-labelledby="ai-heading"
      className="mx-auto max-w-5xl px-4 py-16"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="ai-heading" className="text-2xl font-semibold sm:text-3xl">
          AI Exploration
        </h2>
        {posts && posts.length > 0 ? (
          <CompactToggle
            compact={compact}
            onToggle={setCompact}
            sectionLabel="AI posts"
          />
        ) : null}
      </div>
      <p className="mt-2 text-slate-600 dark:text-slate-300">
        What I&apos;m currently learning and building in AI and machine
        learning.
      </p>

      {posts === null ? (
        // Initial load — render the section structure but no cards or
        // placeholder, so visitors don't see "Posts coming soon." flash
        // before the API response arrives.
        <div className="mt-6 h-0" aria-busy="true" aria-live="polite" />
      ) : posts.length === 0 ? (
        <p className="mt-6 text-slate-700 dark:text-slate-300">
          Posts coming soon.
        </p>
      ) : compact ? (
        <ul className="mt-6 divide-y divide-slate-200 dark:divide-slate-800">
          {posts.map((post) => (
            <li
              key={post.id}
              className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-sm"
            >
              {post.publishedAt ? (
                <time
                  dateTime={post.publishedAt}
                  className="w-24 shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400"
                >
                  {new Date(post.publishedAt).toLocaleDateString('en-US', {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  })}
                </time>
              ) : null}
              <Link
                href={`/blog/${post.slug}`}
                className="text-slate-900 hover:underline dark:text-slate-100"
              >
                {post.title}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {posts.map((post) => (
            <li key={post.id}>
              <PostCard post={post} />
            </li>
          ))}
        </ul>
      )}

      <div className="mt-6">
        <Link
          href="/blog?category=AI"
          className="inline-flex min-h-[44px] items-center rounded-md text-sm font-medium text-slate-900 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2 dark:text-slate-100 dark:focus-visible:ring-slate-300"
        >
          View all AI posts →
        </Link>
      </div>
    </section>
  );
}
