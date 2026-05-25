import { describe, expect, it } from 'vitest';

import { cleanPostBody } from '../lib/post-formatting';

describe('cleanPostBody', () => {
  it('strips backslash escapes for tildes, underscores, equals, and dots', () => {
    const input =
      'Architecture (\\~25-27%) — `stop\\_reason \\=\\= "tool\\_use"` — list 1\\. item';
    expect(cleanPostBody(input)).toBe(
      'Architecture (~25-27%) — `stop_reason == "tool_use"` — list 1. item',
    );
  });

  it('normalises standalone `***` thematic-break lines to `---`', () => {
    const input = ['intro', '', '***', '', 'paragraph', '', '*** ', '', 'end'].join('\n');
    expect(cleanPostBody(input)).toBe(
      ['intro', '', '---', '', 'paragraph', '', '---', '', 'end'].join('\n'),
    );
  });

  it('leaves inline emphasis like `***bold-italic***` alone', () => {
    const input = 'mid-sentence ***bold-italic*** stays put';
    expect(cleanPostBody(input)).toBe(input);
  });

  it('leaves intentionally escaped chars alone (#, [, ], *, ", \\)', () => {
    const input = String.raw`\#!/bin/bash and \[\[ "$X" == \*.env\* ]] with "{\"k\":1}"`;
    // None of these chars are in our cleanup set — `\=` would be, but we
    // exercise it in the first test; here we use plain `==`.
    expect(cleanPostBody(input)).toBe(input);
  });

  it('is idempotent — running twice yields the same result', () => {
    const input =
      'Hand\\_written stop\\_reason \\=\\= "tool\\_use" with 1\\. and 2\\.';
    const once = cleanPostBody(input);
    const twice = cleanPostBody(once);
    expect(twice).toBe(once);
  });

  it('returns the empty string unchanged', () => {
    expect(cleanPostBody('')).toBe('');
  });

  it('strips a leading H1 line that duplicates the page title', () => {
    const input =
      '# 🎯 CCA-F Study Day 5/20: Task Decomposition\n\n**Domain 1:** intro paragraph.';
    expect(cleanPostBody(input)).toBe('**Domain 1:** intro paragraph.');
  });

  it('strips a leading H1 even with blank lines before it', () => {
    const input = '\n\n# Title\n\nFirst paragraph.';
    expect(cleanPostBody(input)).toBe('First paragraph.');
  });

  it('leaves H2 and deeper headings at the start alone', () => {
    const input = '## Subhead\n\nFirst paragraph.';
    expect(cleanPostBody(input)).toBe(input);
  });

  it('leaves interior H1s alone (only the leading one is stripped)', () => {
    const input =
      '# Top Title\n\nIntro.\n\n# Second H1\n\nMore content.';
    expect(cleanPostBody(input)).toBe(
      'Intro.\n\n# Second H1\n\nMore content.',
    );
  });

  it('leaves a body that does not start with an H1 alone', () => {
    const input = 'Just a paragraph, no heading.';
    expect(cleanPostBody(input)).toBe(input);
  });

  it('strips a leading Setext-style H1 (Title\\n===)', () => {
    const input = 'CCA-F Study Day 3/20\n===\n\nIntro paragraph.';
    expect(cleanPostBody(input)).toBe('Intro paragraph.');
  });

  it('strips a Setext H1 with leading blank lines', () => {
    const input = '\n\nThe Title\n=========\n\nContent.';
    expect(cleanPostBody(input)).toBe('Content.');
  });

  it('leaves a leading Setext H2 (Title\\n---) alone', () => {
    const input = 'Subheading\n---\n\nContent.';
    expect(cleanPostBody(input)).toBe(input);
  });
});
