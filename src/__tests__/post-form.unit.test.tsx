// @vitest-environment happy-dom
//
// Unit tests for the `PostForm` admin component
// (`components/admin/post-form.tsx`).
//
// Audit reference: 1.3 — `slug` is now part of `UpdatePostInput`. The form
// is responsible for including it in the edit payload only when the post is
// not yet published (i.e. `lockedSlug` is false). Sending the slug for a
// published post would be rejected by the repository as a validation error,
// so we omit it client-side.
//
// Validates: Requirements 9.5, 9.9, 9.12, 9.14

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { PostForm } from '../../components/admin/post-form';
import type {
  CreatePostInput,
  Post,
  UpdatePostInput,
} from '../types/index';

afterEach(() => {
  cleanup();
});

function postFixture(overrides: Partial<Post> = {}): Post {
  const base: Post = {
    PK: 'POST#abc',
    SK: 'POST#abc',
    GSI1PK: 'POST#all',
    GSI1SK: '2024-01-01T00:00:00.000Z',
    id: 'abc',
    entityType: 'POST',
    title: 'Title',
    slug: 'title',
    body: 'Body content.',
    excerpt: 'Body content.',
    category: 'Cloud',
    status: 'draft',
    publishedAt: null,
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
    featuredImageUrl: null,
    scheduledPublishAt: null,
  };
  return { ...base, ...overrides };
}

describe('PostForm — edit mode slug payload (audit 1.3)', () => {
  it('includes the current slug in the UpdatePostInput when slugLocked is false', async () => {
    const onSubmit = vi.fn(async (data: UpdatePostInput): Promise<Post> => {
      return postFixture({ ...data, status: data.status ?? 'draft' });
    });

    render(
      <PostForm
        mode="edit"
        initialValues={{
          title: 'My Draft',
          body: 'My draft body.',
          category: 'Cloud',
          status: 'draft',
          slug: 'my-draft',
        }}
        lockedSlug={false}
        onSubmit={onSubmit}
      />,
    );

    const form = screen.getByRole('button', { name: /save changes/i }).closest('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form!);

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });
    const arg = onSubmit.mock.calls[0]![0] as UpdatePostInput;
    expect(arg.slug).toBe('my-draft');
    expect(arg.title).toBe('My Draft');
    expect(arg.status).toBe('draft');
  });

  it('omits the slug from the UpdatePostInput when slugLocked is true (published)', async () => {
    const onSubmit = vi.fn(async (data: UpdatePostInput): Promise<Post> => {
      return postFixture({ ...data, status: 'published' });
    });

    render(
      <PostForm
        mode="edit"
        initialValues={{
          title: 'Live Post',
          body: 'Live body.',
          category: 'Cloud',
          status: 'published',
          slug: 'live-post',
        }}
        lockedSlug={true}
        onSubmit={onSubmit}
      />,
    );

    const form = screen.getByRole('button', { name: /save changes/i }).closest('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form!);

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });
    const arg = onSubmit.mock.calls[0]![0] as UpdatePostInput;
    expect(arg.slug).toBeUndefined();
    expect(arg.title).toBe('Live Post');
    expect(arg.status).toBe('published');
  });
});

describe('PostForm — create mode slug payload', () => {
  it('includes a non-empty slug as a CreatePostInput.slug override', async () => {
    const onSubmit = vi.fn(async (data: CreatePostInput): Promise<Post> => {
      return postFixture({ ...data, slug: data.slug ?? 'fallback' });
    });

    render(
      <PostForm
        mode="create"
        initialValues={{
          title: 'New Title',
          body: 'New body.',
          category: 'AI',
          status: 'draft',
          slug: 'new-title',
        }}
        onSubmit={onSubmit}
      />,
    );

    const form = screen.getByRole('button', { name: /create post/i }).closest('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form!);

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });
    const arg = onSubmit.mock.calls[0]![0] as CreatePostInput;
    expect(arg.slug).toBe('new-title');
  });
});
