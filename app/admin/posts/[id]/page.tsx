import { EditPostForm } from './edit-post-form';

/**
 * `/admin/posts/[id]` — edit an existing post.
 *
 * Next.js's `output: 'export'` requires every dynamic route to be
 * enumerated at build time, but admin post IDs are not known then (and
 * the admin route is gated behind authentication anyway).  We emit a
 * single sentinel param `__placeholder` so the build produces exactly
 * one HTML file; the CloudFront URL rewriter (see
 * `infra/lib/cf-url-rewriter.js`) routes every request for
 * `/admin/posts/<real-id>/` to that same file.
 *
 * The page itself does NOT call `notFound()` for the placeholder — it
 * always renders `EditPostForm`.  `EditPostForm` is a Client Component
 * that reads the real ID via `useParams()` (which reflects the
 * browser's URL, not the build-time route param) and fetches the post
 * via the Content API.  The build-time HTML therefore shows a loading
 * skeleton for `__placeholder`; on hydration the form re-fetches with
 * the actual UUID and the user sees the editor.
 *
 * Validates: Requirements 9.5, 9.9, 9.11, 9.12, 9.14
 */

const PLACEHOLDER_ID = '__placeholder';

export const dynamicParams = false;

export function generateStaticParams(): Array<{ id: string }> {
  return [{ id: PLACEHOLDER_ID }];
}

export default function EditPostPage(): JSX.Element {
  return <EditPostForm />;
}
