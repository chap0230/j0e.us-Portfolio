/**
 * Post body formatting helpers.
 *
 * {@link cleanPostBody} performs a handful of conservative,
 * visible-output-preserving rewrites on a Markdown post body:
 *
 *  1. Strips a leading `# Title` H1 from the start of the body.  The
 *     blog post page already renders the post's own title in a `<h1>`
 *     in the header, so a body that starts with another H1 (e.g.
 *     `# 🎯 CCA-F Study Day 5/20: ...`) produces a duplicated title
 *     once typography styling is applied.  Removing the leading H1 is
 *     a content-equivalent transform: the title still appears, just
 *     not twice.
 *
 *  2. Removes unnecessary backslash escapes (`\~`, `\_`, `\=`, `\.`).
 *     The Markdown editor defensively escapes these but the renderer
 *     (`marked` v15 with `gfm: true`) does not unescape them in every
 *     position, so readers see `"tool\_use"` instead of `"tool_use"`
 *     and `\~25-27%` instead of `~25-27%`.
 *
 *  3. Normalises standalone `***` thematic-break lines to `---`.
 *
 * All three transforms are idempotent — `cleanPostBody(cleanPostBody(x)) === cleanPostBody(x)`.
 *
 * Intentionally left untouched (each could change rendering semantics):
 *
 *   `\#`        Used to keep `#!/bin/bash` / `# comment` lines from
 *               being parsed as Markdown headings.
 *   `\[`, `\]`  Used to prevent `[[`-style bash from being parsed as
 *               Markdown link syntax.
 *   `\*`        Used to keep `*.env*` from being parsed as emphasis.
 *   `\"`, `\\`  Intentional inside the nested-JSON examples some posts
 *               use to illustrate JSON-encoded error payloads.
 *
 * Used by:
 *   - The "Clean formatting" button in the admin post editor (one-click
 *     cleanup before save).
 *   - The one-off `scripts/clean-post-formatting.mjs` backfill script
 *     (sweeps every denormalised Post row in DynamoDB).
 */
export function cleanPostBody(body: string): string {
  return (
    body
      // Strip a single leading H1 plus any trailing blank lines before
      // the next block of content.  Two Markdown spellings are matched:
      //
      //   ATX:    `# Title`
      //   Setext: `Title\n===`
      //
      // `#` in the ATX form must be followed by at least one horizontal
      // space so `##`+ headings (and `#!shebang` lines, which shouldn't
      // appear at the top of a post but might) are left alone.  The
      // Setext form requires the underline to be `=+` (H1) — `---` is
      // Setext H2 and is left untouched.  Both replacements only fire
      // when the H1 is the very first non-whitespace content of the
      // body; interior H1s are kept.
      .replace(/^[ \t]*\n*#[ \t]+[^\n]*(?:\n+|$)/, '')
      .replace(/^[ \t]*\n*[^\n]+\n=+[ \t]*(?:\n+|$)/, '')
      .replaceAll('\\~', '~')
      .replaceAll('\\_', '_')
      .replaceAll('\\=', '=')
      .replaceAll('\\.', '.')
      // Anchor on horizontal whitespace only — `\s*` would greedily eat
      // the trailing `\n` and collapse blank lines around the separator.
      .replace(/^\*\*\*[ \t]*$/gm, '---')
  );
}
