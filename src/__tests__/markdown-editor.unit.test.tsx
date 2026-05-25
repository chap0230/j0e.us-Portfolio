// @vitest-environment happy-dom
//
// Smoke test for the `MarkdownEditor` admin component.
//
// Validates: Requirements 9.4
//
// CodeMirror itself has its own extensive test suite; we deliberately do
// not re-test its editing behaviour here. Instead this test verifies the
// boundaries we own:
//
//  - The component imports and mounts without crashing in a JSDOM-style
//    environment (happy-dom). CodeMirror reads `window`/`document`
//    eagerly, so a regression in our SSR-safety wrapper would surface as
//    a render-time throw.
//  - The live preview reflects the initial `value` prop after the
//    debounce window elapses (Requirement 9.4 — "updates within 1
//    second"). We use fake timers and advance the clock by the documented
//    250 ms debounce to assert the preview HTML is produced via
//    `renderMarkdown`.
//  - Updating the parent-supplied `value` prop produces an updated
//    preview after the debounce, demonstrating that the controlled
//    prop → preview pipeline is wired correctly.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';

import { MarkdownEditor } from '../../components/admin/markdown-editor';

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('MarkdownEditor', () => {
  it('renders without crashing and produces a preview from the initial value', async () => {
    const onChange = vi.fn<[string], void>();
    const { container } = render(
      <MarkdownEditor value="# Hello world" onChange={onChange} />,
    );

    // Wrapper renders synchronously…
    const wrapper = container.querySelector('[data-testid="markdown-editor"]');
    expect(wrapper).not.toBeNull();

    // …and the preview catches up after the 250 ms debounce.
    await vi.advanceTimersByTimeAsync(300);

    await waitFor(() => {
      const preview = container.querySelector('[aria-label="Markdown preview"]');
      expect(preview).not.toBeNull();
      const html = preview?.innerHTML ?? '';
      expect(html).toContain('<h1');
      expect(html).toContain('Hello world');
    });
  });

  it('re-renders the preview when the controlled value prop changes', async () => {
    const onChange = vi.fn<[string], void>();
    const { container, rerender } = render(
      <MarkdownEditor value="initial" onChange={onChange} />,
    );

    await vi.advanceTimersByTimeAsync(300);

    rerender(<MarkdownEditor value="**updated**" onChange={onChange} />);

    await vi.advanceTimersByTimeAsync(300);

    await waitFor(() => {
      const preview = container.querySelector('[aria-label="Markdown preview"]');
      const html = preview?.innerHTML ?? '';
      expect(html).toContain('<strong>updated</strong>');
    });
  });
});
