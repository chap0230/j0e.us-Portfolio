'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { ConfirmDialog } from '../../../../components/admin/confirm-dialog';
import { PostForm } from '../../../../components/admin/post-form';
import { ApiError, apiClient } from '../../../../src/lib/api-client';
import type { Post, UpdatePostInput } from '../../../../src/types/index';

const PLACEHOLDER_ID = '__placeholder';

/**
 * Extracts the route id segment from `/admin/<entity>/<id>(/...)?`
 * directly from the browser URL.
 *
 * We can't use `useParams()` here because under Next.js static export
 * the router's params reflect the *build-time* generated route (always
 * `__placeholder` for these dynamic admin routes), regardless of what
 * the browser URL actually says.  `usePathname()` does return the live
 * pathname though, so we parse the id out of it.
 */
function extractAdminIdFromPath(pathname: string | null, entity: string): string {
  if (!pathname) return '';
  const prefix = `/admin/${entity}/`;
  if (!pathname.startsWith(prefix)) return '';
  const rest = pathname.slice(prefix.length);
  const slashIdx = rest.indexOf('/');
  return slashIdx === -1 ? rest : rest.slice(0, slashIdx);
}

/**
 * `EditPostForm` — Client Component rendered by `app/admin/posts/[id]/page.tsx`.
 *
 * Responsibilities:
 *
 *  - Fetch the post by ID on mount. The list endpoint already gives us
 *    every admin field (no need for a separate `getAdminPost` call), but
 *    we use the same admin list paginated approach as the dashboard so
 *    the response shape matches what the dashboard already exercises.
 *    We page through `/api/admin/posts` searching for the requested ID.
 *  - Pre-populate the shared {@link PostForm} with the fetched post.
 *  - Lock the slug field when the post's current status is `'published'`
 *    (Requirement 9.12).
 *  - Handle update via `apiClient.updatePost`. The form surfaces API
 *    errors inline; on success we refresh local state so subsequent
 *    edits start from the persisted values.
 *  - Provide a Delete button that pops a {@link ConfirmDialog} before
 *    calling `apiClient.deletePost`. On successful delete the user is
 *    sent back to the dashboard.
 *
 * Validates: Requirements 9.5, 9.9, 9.11, 9.12, 9.14
 */

export function EditPostForm(): JSX.Element {
  const router = useRouter();
  const pathname = usePathname();
  const postId = extractAdminIdFromPath(pathname, 'posts');
  const isPlaceholder = postId === '' || postId === PLACEHOLDER_ID;

  const [post, setPost] = useState<Post | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    // Don't fetch when the URL is still the build-time placeholder
    // sentinel — the user has either hit a stale link or hasn't
    // hydrated yet.  Stay in the loading state until a real id
    // arrives (via hydration reading the real URL).
    if (isPlaceholder) {
      setLoading(true);
      setPost(null);
      setLoadError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    findPostById(postId)
      .then((found) => {
        if (cancelled) return;
        if (!found) {
          setPost(null);
          setLoadError('Post not found.');
          return;
        }
        setPost(found);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setPost(null);
        setLoadError(
          err instanceof ApiError
            ? err.message
            : 'Unable to load post. Please try again later.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [postId, isPlaceholder]);

  async function handleUpdate(data: UpdatePostInput): Promise<Post> {
    const updated = await apiClient.updatePost(postId, data);
    // Refresh local snapshot so a subsequent edit starts from the
    // server-confirmed state (notably, the slug-lock decision below
    // re-evaluates against the new status).
    setPost(updated);
    return updated;
  }

  async function handleDeleteConfirm(): Promise<void> {
    setDeleteError(null);
    try {
      await apiClient.deletePost(postId);
      router.replace('/admin');
    } catch (err) {
      setConfirmOpen(false);
      setDeleteError(
        err instanceof ApiError
          ? err.message
          : 'Unable to delete post. Please try again later.',
      );
    }
  }

  if (loading) {
    return (
      <section>
        <p className="text-slate-600 dark:text-slate-400">Loading post…</p>
      </section>
    );
  }

  if (loadError || !post) {
    return (
      <section>
        <header className="mb-6">
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
            Edit post
          </h1>
        </header>
        <p
          role="alert"
          className="text-sm text-red-600 dark:text-red-400"
        >
          {loadError ?? 'Post not found.'}
        </p>
        <p className="mt-4">
          <Link
            href="/admin"
            className="rounded-md text-sm text-slate-600 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:text-slate-300"
          >
            ← Back to posts
          </Link>
        </p>
      </section>
    );
  }

  // Requirement 9.12: once a post has been published, the slug becomes
  // part of its public URL and must not change. Scheduled posts have not
  // yet been published, so their slug remains editable.
  const slugLocked = post.status === 'published';

  return (
    <section>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
            Edit post
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {post.status === 'published'
              ? 'This post is published. Editing will update it in place.'
              : 'Continue editing this post.'}
          </p>
        </div>
        <Link
          href="/admin"
          className="rounded-md text-sm text-slate-600 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:text-slate-300"
        >
          ← Back to posts
        </Link>
      </header>

      {deleteError ? (
        <p
          role="alert"
          className="mb-4 text-sm text-red-600 dark:text-red-400"
        >
          {deleteError}
        </p>
      ) : null}

      <PostForm
        mode="edit"
        initialValues={{
          title: post.title,
          body: post.body,
          category: post.category,
          status: post.status,
          slug: post.slug,
          scheduledPublishAt: post.scheduledPublishAt,
          seriesId: post.seriesId,
          seriesOrder: post.seriesOrder,
          ssgEnabled: post.ssgEnabled ?? null,
          updatedAt: post.updatedAt,
        }}
        lockedSlug={slugLocked}
        onSubmit={handleUpdate}
        extraActions={
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            className="inline-flex items-center justify-center rounded-md border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 shadow-sm transition-colors hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-red-800 dark:bg-slate-900 dark:text-red-300 dark:hover:bg-red-950"
          >
            Delete post
          </button>
        }
      />

      <ConfirmDialog
        open={confirmOpen}
        title="Delete this post?"
        description="This action cannot be undone. The post will be removed from the site immediately."
        confirmLabel="Delete"
        onConfirm={handleDeleteConfirm}
        onCancel={() => setConfirmOpen(false)}
      />
    </section>
  );
}

/**
 * Locate a post by ID through the admin list endpoint. Pages through up
 * to {@link MAX_PAGES} pages of {@link PAGE_LIMIT} items each. The
 * Content API does not currently expose a `GET /api/admin/posts/{id}`
 * route, and querying by ID on the client preserves the design's
 * single-table access pattern (Posts are addressed by slug for public
 * reads and by ID for admin writes — the admin list response includes
 * both, so a single search is sufficient).
 */
async function findPostById(id: string): Promise<Post | null> {
  const PAGE_LIMIT = 100;
  const MAX_PAGES = 100;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const result = await apiClient.getAdminPosts({ page, limit: PAGE_LIMIT });
    for (const item of result.items) {
      if (item.id === id) return item;
    }
    if (page >= result.pagination.totalPages) break;
  }
  return null;
}
