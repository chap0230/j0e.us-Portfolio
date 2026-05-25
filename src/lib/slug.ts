/**
 * Generates a URL-safe slug from a post title.
 *
 * Steps:
 *   1. Lowercase all characters
 *   2. Replace one or more consecutive whitespace characters with a single hyphen
 *   3. Remove all characters that are not lowercase alphanumeric or hyphens
 *   4. Truncate to 200 characters
 *   5. Strip leading/trailing hyphens (ensures clean boundaries after truncation)
 *
 * This function is framework-agnostic (no Node.js-specific imports) and can be
 * used in both Lambda handlers and the Next.js frontend.
 *
 * @param title - The post title to convert into a slug
 * @returns A URL-safe slug string
 */
export function generateSlug(title: string): string {
  return title
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 200)
    .replace(/^-+|-+$/g, '');
}
