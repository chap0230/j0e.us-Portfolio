'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { PostForm } from '../../../../components/admin/post-form';
import { apiClient } from '../../../../src/lib/api-client';
import type { CreatePostInput, Post } from '../../../../src/types/index';

/**
 * `/admin/posts/new` — create a new post.
 *
 * Renders the shared {@link PostForm} in `'create'` mode. On a successful
 * `apiClient.createPost` call, navigates to the per-post editor at
 * `/admin/posts/[id]` so Joe can immediately keep editing the freshly
 * created post.
 *
 * Client-side validation rejecting empty title/body before the API call
 * is delegated to {@link PostForm} (Requirement 9.14). API errors
 * (`SLUG_CONFLICT`, `VALIDATION_ERROR`, etc.) are surfaced inline by the
 * form via the error mapping in `PostForm.handleApiError`.
 *
 * Validates: Requirements 9.5, 9.9, 9.12, 9.14
 */

export default function NewPostPage(): JSX.Element {
  const router = useRouter();

  async function handleCreate(data: CreatePostInput): Promise<Post> {
    const created = await apiClient.createPost(data);
    // Navigate to the editor for the freshly-created post. Use `push`
    // (not `replace`) so the back button returns to the dashboard
    // workflow the admin came from.
    router.push(`/admin/posts/${created.id}`);
    return created;
  }

  return (
    <section>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
            New post
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Draft a new post or publish immediately.
          </p>
        </div>
        <Link
          href="/admin"
          className="rounded-md text-sm text-slate-600 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:text-slate-300"
        >
          ← Back to posts
        </Link>
      </header>

      <PostForm mode="create" onSubmit={handleCreate} />
    </section>
  );
}
