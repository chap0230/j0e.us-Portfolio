// @vitest-environment happy-dom
//
// Unit tests for the `SlugField` admin component
// (`components/admin/slug-field.tsx`).
//
// Validates: Requirements 9.12
//
// Coverage:
//  - Title-driven auto-update: when the parent does not own a slug yet, the
//    field auto-generates from the title and pushes the slug up. Subsequent
//    title changes flow through the same auto-generation while the user
//    has not taken ownership.
//  - Manual override sticks: once the user types into the slug input,
//    further title changes MUST NOT overwrite the user's value.
//  - Lock prevents edits: when `locked === true` the input is read-only,
//    keystrokes do not change the slug, and the locked-after-publish notice
//    is rendered.
//  - Preview rendering: the field always displays the public URL preview
//    of the form `Preview: /blog/<slug>`.

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { useState } from 'react';

import { SlugField } from '../../components/admin/slug-field';

afterEach(() => {
  cleanup();
});

/**
 * Test harness that wires `SlugField` into a stateful parent so the tests
 * can drive title and slug just like the real admin editor does.
 */
function Harness({
  initialTitle,
  initialSlug,
  locked,
}: {
  initialTitle: string;
  initialSlug?: string;
  locked?: boolean;
}): JSX.Element {
  const [title, setTitle] = useState(initialTitle);
  const [slug, setSlug] = useState<string | undefined>(initialSlug);
  return (
    <>
      <button
        type="button"
        data-testid="set-title-different"
        onClick={() => setTitle('Different Title')}
      >
        change-title-different
      </button>
      <button
        type="button"
        data-testid="set-title-emoji"
        onClick={() => setTitle('Hello, World! 🎉')}
      >
        change-title-emoji
      </button>
      <SlugField
        title={title}
        value={slug}
        onChange={setSlug}
        locked={locked ?? false}
      />
    </>
  );
}

describe('SlugField', () => {
  it('auto-generates the slug from the title when value is undefined', () => {
    const onChange = vi.fn<[string], void>();

    render(<SlugField title="Hello World" onChange={onChange} />);

    const input = screen.getByLabelText('Slug') as HTMLInputElement;
    expect(input.value).toBe('hello-world');

    // The component pushes the auto-generated slug up to the parent so the
    // parent can persist it without further interaction.
    expect(onChange).toHaveBeenCalledWith('hello-world');
  });

  it('updates the displayed slug when the title changes (auto mode)', () => {
    render(<Harness initialTitle="First Title" />);

    const input = screen.getByLabelText('Slug') as HTMLInputElement;
    expect(input.value).toBe('first-title');

    fireEvent.click(screen.getByTestId('set-title-different'));
    expect(input.value).toBe('different-title');

    // Even with whitespace and characters that the slug algorithm strips
    // (commas, exclamation marks, emoji), the preview still updates.
    fireEvent.click(screen.getByTestId('set-title-emoji'));
    expect(input.value).toBe('hello-world');
  });

  it('keeps the user-typed slug after manual override despite title changes', () => {
    render(<Harness initialTitle="Hello World" />);

    const input = screen.getByLabelText('Slug') as HTMLInputElement;
    expect(input.value).toBe('hello-world');

    fireEvent.change(input, { target: { value: 'custom-slug' } });
    expect(input.value).toBe('custom-slug');

    // Title-driven updates must not overwrite the user's manual override.
    fireEvent.click(screen.getByTestId('set-title-different'));
    expect(input.value).toBe('custom-slug');

    fireEvent.click(screen.getByTestId('set-title-emoji'));
    expect(input.value).toBe('custom-slug');
  });

  it('locks the field, preserves the saved slug, and renders the notice when locked', () => {
    render(
      <Harness
        initialTitle="Renamed After Publish"
        initialSlug="published-slug"
        locked
      />,
    );

    const input = screen.getByLabelText('Slug') as HTMLInputElement;
    expect(input.readOnly).toBe(true);
    expect(input.getAttribute('aria-readonly')).toBe('true');

    // The displayed slug is the published slug, not the auto-derived one.
    expect(input.value).toBe('published-slug');

    // Attempting to type into the input does not change the parent's value.
    fireEvent.change(input, { target: { value: 'try-to-edit' } });
    expect(input.value).toBe('published-slug');

    // Title changes are ignored while locked.
    fireEvent.click(screen.getByTestId('set-title-different'));
    expect(input.value).toBe('published-slug');

    // Notice is rendered to inform the admin why the field is read-only.
    expect(screen.getByText('Slug is locked after publish.')).toBeTruthy();
  });

  it('renders the public URL preview based on the current slug', () => {
    render(<Harness initialTitle="My First Post" />);

    // Auto mode preview reflects the title-derived slug.
    expect(screen.getByText('Preview: /blog/my-first-post')).toBeTruthy();

    // After manual override the preview tracks the user's value.
    const input = screen.getByLabelText('Slug') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'override' } });
    expect(screen.getByText('Preview: /blog/override')).toBeTruthy();
  });
});
