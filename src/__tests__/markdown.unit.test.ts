/**
 * Unit tests for `src/lib/markdown.ts` — markdown → sanitized HTML rendering.
 *
 * Audit: Fix 1 — verifies that the output of `marked.parse(...)` is piped
 * through `DOMPurify.sanitize(html, { USE_PROFILES: { html: true } })` and
 * that all the XSS vectors enumerated in the audit are stripped, while
 * normal markdown (lists, code blocks, links) still renders correctly.
 *
 * Requirements: 8.3
 */

import { describe, it, expect } from 'vitest';

import { renderMarkdown } from '../lib/markdown';

describe('renderMarkdown — sanitization (audit Fix 1)', () => {
  it('passes a benign markdown post through unchanged', () => {
    const md = [
      '# Hello',
      '',
      'A paragraph with **bold** and _italic_ text.',
      '',
      'Visit [example](https://example.com) for more info.',
    ].join('\n');

    const html = renderMarkdown(md);

    expect(html).toContain('<h1');
    expect(html).toContain('Hello</h1>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<em>italic</em>');
    expect(html).toContain('href="https://example.com"');
    // External link policy is preserved through DOMPurify.
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('strips <script> tags from raw HTML embedded in markdown', () => {
    const md = 'Hello <script>alert(1)</script> world';
    const html = renderMarkdown(md);
    expect(html).not.toContain('<script');
    expect(html).not.toContain('alert(1)');
    // The benign surrounding text still renders.
    expect(html).toContain('Hello');
    expect(html).toContain('world');
  });

  it('rewrites or strips javascript: URLs in anchor href', () => {
    // A markdown link whose destination is `javascript:alert(1)` must not
    // produce a clickable javascript: URL in the rendered HTML.
    const md = '[click](javascript:alert(1))';
    const html = renderMarkdown(md);
    expect(html.toLowerCase()).not.toContain('javascript:');
    expect(html).not.toContain('alert(1)');
  });

  it('strips inline event handlers such as onerror= from raw HTML', () => {
    const md = 'image: <img src=x onerror="alert(1)">';
    const html = renderMarkdown(md);
    expect(html.toLowerCase()).not.toContain('onerror');
    expect(html).not.toContain('alert(1)');
  });

  it('strips other event handler attributes (onclick, onload, onmouseover)', () => {
    const md =
      '<a href="https://example.com" onclick="alert(1)" onmouseover="x()">x</a>' +
      '<svg onload="alert(2)"></svg>';
    const html = renderMarkdown(md);
    expect(html.toLowerCase()).not.toContain('onclick');
    expect(html.toLowerCase()).not.toContain('onmouseover');
    expect(html.toLowerCase()).not.toContain('onload');
    expect(html).not.toContain('alert(1)');
    expect(html).not.toContain('alert(2)');
  });

  it('renders code blocks intact', () => {
    const md = ['```ts', "const x: number = 1;", '```'].join('\n');
    const html = renderMarkdown(md);
    expect(html).toContain('<pre>');
    expect(html).toContain('<code');
    expect(html).toContain('const x');
  });

  it('renders unordered and ordered lists intact', () => {
    const md = ['- one', '- two', '', '1. first', '2. second'].join('\n');
    const html = renderMarkdown(md);
    expect(html).toContain('<ul>');
    expect(html).toContain('<li>one</li>');
    expect(html).toContain('<ol>');
    expect(html).toContain('<li>first</li>');
  });

  it('renders external and internal links with the correct rel/target policy', () => {
    const md = [
      '[external](https://example.com)',
      '[internal](/about)',
      '[anchor](#section)',
    ].join('\n\n');
    const html = renderMarkdown(md);
    // External: target=_blank rel=noopener
    expect(html).toMatch(
      /<a href="https:\/\/example\.com"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*>external<\/a>/,
    );
    // Internal: must NOT carry target=_blank (no cross-origin nav).
    expect(html).toMatch(/<a href="\/about"[^>]*>internal<\/a>/);
    expect(html).not.toMatch(/<a href="\/about"[^>]*target=/);
    // Anchor link is unchanged.
    expect(html).toMatch(/<a href="#section"[^>]*>anchor<\/a>/);
  });

  it('returns an empty string for an empty source', () => {
    expect(renderMarkdown('')).toBe('');
  });
});
