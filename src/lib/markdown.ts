/**
 * Markdown → HTML rendering for the site.
 *
 * Backed by [`marked`](https://github.com/markedjs/marked) — a small, fast,
 * Markdown parser — wrapped with [`isomorphic-dompurify`](https://github.com/kkomelin/isomorphic-dompurify)
 * to strip every tag/attribute that is not part of the standard HTML
 * profile. This addresses the security audit's High XSS finding: any post
 * body authored through the Admin UI is treated as untrusted input on the
 * way out, so a compromised admin account cannot inject persistent XSS
 * into the public blog (`/blog/[slug]`) or the editor preview pane.
 *
 * `isomorphic-dompurify` works in both execution environments we need:
 *   - Node.js (the static export build, where `app/blog/[slug]/page.tsx`
 *     calls `renderMarkdown` during `next build`); and
 *   - Browsers (the live preview in `components/admin/markdown-editor.tsx`).
 * The package detects the environment at import time and substitutes a
 * JSDOM-backed window when running on the server, so the same call site
 * works identically in both places.
 *
 * External-link policy:
 * - Anchor tags emitted by marked are rewritten to include
 *   `target="_blank"` and `rel="noopener noreferrer"` for any link whose
 *   destination is an absolute URL (`http://` / `https://`) or scheme-
 *   relative (`//host/path`). This satisfies the spec's external-link
 *   safety requirement and matches the behavior of the homepage section
 *   components that already render external links with the same attrs.
 *   DOMPurify preserves these attributes via the standard HTML profile.
 *
 * Requirements: 8.3
 * Audit: addresses Fix 1 — High XSS via unsanitized markdown output
 *        (consumers: app/blog/[slug]/page.tsx, components/admin/markdown-editor.tsx).
 */

import DOMPurify from 'isomorphic-dompurify';
import { Marked, type Tokens } from 'marked';

/** Lazily-constructed parser so we never reuse mutable global state. */
let cachedParser: Marked | null = null;

/**
 * Return `true` when `href` points at a different origin (absolute or
 * scheme-relative URL). Same-origin / hash / mailto / tel / relative paths
 * keep the default in-page navigation.
 */
function isExternalHref(href: string): boolean {
  if (!href) return false;
  if (href.startsWith('//')) return true;
  return /^https?:\/\//i.test(href);
}

/** Build (and memoize) a configured `Marked` instance. */
function getParser(): Marked {
  if (cachedParser !== null) return cachedParser;

  const parser = new Marked({
    // Keep markdown rendering deterministic — no smart-quote / smart-list
    // heuristics that could change output between marked versions.
    gfm: true,
    breaks: false,
  });

  parser.use({
    renderer: {
      // marked v15 passes a token object to renderer hooks. We delegate to
      // the parser for nested inline content (e.g. **bold** inside a link).
      link(this: { parser: { parseInline(tokens: Tokens.Link['tokens']): string } }, token: Tokens.Link): string {
        const { href, title, tokens } = token;
        const text = this.parser.parseInline(tokens);
        const titleAttr =
          title !== undefined && title !== null && title !== ''
            ? ` title="${escapeAttr(title)}"`
            : '';
        const safeHref = escapeAttr(href);
        if (isExternalHref(href)) {
          return `<a href="${safeHref}"${titleAttr} target="_blank" rel="noopener noreferrer">${text}</a>`;
        }
        return `<a href="${safeHref}"${titleAttr}>${text}</a>`;
      },
    },
  });

  cachedParser = parser;
  return parser;
}

/**
 * Minimal HTML attribute escape for values we interpolate into the rendered
 * output. marked normalizes inline content for us, but `href` and `title`
 * come straight from the source so we double-quote-safe them here.
 */
function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Render a Markdown source string to a sanitized HTML string.
 *
 * The output is always synchronous (we register no async marked
 * extensions) and always passed through `DOMPurify.sanitize` with the
 * standard `html` profile. The HTML profile allows the tags and
 * attributes a typical blog post needs (paragraphs, headings, code blocks,
 * lists, images, anchors) and strips everything else — including
 * `<script>`, inline event handlers (`onerror=`, `onclick=`, …) and
 * dangerous `href` schemes such as `javascript:`.
 *
 * `target` is added to the allow-list so the external-link policy emitted
 * by the marked link renderer (above) survives sanitization. `rel` is
 * already part of the standard `html` profile.
 *
 * Audit: Fix 1 — sanitize markdown output to mitigate persistent XSS.
 */
export function renderMarkdown(source: string): string {
  if (!source) return '';
  const html = getParser().parse(source);
  // `parse()` is typed as `string | Promise<string>` to allow async
  // extensions; we don't use any, so the return is always synchronous.
  const rendered = typeof html === 'string' ? html : '';
  return DOMPurify.sanitize(rendered, {
    USE_PROFILES: { html: true },
    ADD_ATTR: ['target'],
  });
}
