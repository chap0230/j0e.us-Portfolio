// @vitest-environment happy-dom
//
// Unit tests for the admin `ConfirmDialog` component
// (`components/admin/confirm-dialog.tsx`).
//
// Validates: Requirements 4.8, 6.6, 10.5–10.7
//
// Coverage:
//  - With `open=true`, the dialog renders title, description, and both
//    buttons; the `<dialog>` element reflects the open state.
//  - Clicking the Confirm button invokes `onConfirm`.
//  - Clicking the Cancel button invokes `onCancel`.
//  - With `open=false`, the dialog content is not visible to the user
//    (the underlying `<dialog>` is closed).
//  - The Confirm button is disabled while a pending `onConfirm` Promise is
//    still in flight, preventing double submissions.
//
// Notes on the test environment:
//  - happy-dom implements `HTMLDialogElement.showModal()` and `.close()`,
//    but it does not render a `::backdrop` pseudo-element. We therefore
//    don't try to assert the visual backdrop here; we only assert the
//    open/closed state of the dialog and the callback wiring.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { ConfirmDialog } from '../../components/admin/confirm-dialog';

afterEach(() => {
  cleanup();
});

describe('ConfirmDialog', () => {
  it('renders title, description, and buttons when open', () => {
    render(
      <ConfirmDialog
        open={true}
        title="Delete project?"
        description="This action cannot be undone."
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );

    // The heading is the dialog's accessible name.
    expect(screen.getByText('Delete project?')).toBeTruthy();
    expect(screen.getByText('This action cannot be undone.')).toBeTruthy();

    // Default labels per the component contract.
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();

    // Dialog is identified as an alertdialog (more aggressive announcement
    // than role="dialog") and is a modal.
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toBeTruthy();
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    // showModal() flips the `open` IDL attribute on the underlying element.
    expect((dialog as HTMLDialogElement).open).toBe(true);
  });

  it('uses the custom confirmLabel and cancelLabel when provided', () => {
    render(
      <ConfirmDialog
        open={true}
        title="Remove talk?"
        confirmLabel="Remove"
        cancelLabel="Keep"
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );

    expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Keep' })).toBeTruthy();
  });

  it('invokes onConfirm when the confirm button is clicked', async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <ConfirmDialog
        open={true}
        title="Delete project?"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledTimes(1);
    });
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('invokes onCancel when the cancel button is clicked', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <ConfirmDialog
        open={true}
        title="Delete project?"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('keeps the dialog closed when open=false', () => {
    render(
      <ConfirmDialog
        open={false}
        title="Delete project?"
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );

    // queryByRole returns null when the role is not exposed. A closed
    // <dialog> does not expose its role to the accessibility tree, but
    // happy-dom may still surface the role attribute. Either way, the
    // underlying element is not in the open state.
    const dialog = document.querySelector('dialog') as HTMLDialogElement | null;
    expect(dialog).not.toBeNull();
    expect(dialog!.open).toBe(false);
  });

  it('disables the confirm button while a pending onConfirm Promise resolves', async () => {
    let resolveConfirm: (() => void) | null = null;
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveConfirm = resolve;
        }),
    );

    render(
      <ConfirmDialog
        open={true}
        title="Delete project?"
        onConfirm={onConfirm}
        onCancel={() => {}}
      />,
    );

    const confirmButton = screen.getByRole('button', {
      name: 'Delete',
    }) as HTMLButtonElement;
    expect(confirmButton.disabled).toBe(false);

    fireEvent.click(confirmButton);

    // While the Promise is pending the confirm button is disabled — a
    // second click cannot fire a duplicate onConfirm.
    await waitFor(() => {
      expect(confirmButton.disabled).toBe(true);
    });

    // A second click while disabled is a no-op.
    fireEvent.click(confirmButton);
    expect(onConfirm).toHaveBeenCalledTimes(1);

    resolveConfirm?.();
    await waitFor(() => {
      expect(confirmButton.disabled).toBe(false);
    });
  });
});

beforeEach(() => {
  // happy-dom's HTMLDialogElement does not expose `cancel`/`close` events
  // by default for a programmatically-set `open` attribute, but
  // `showModal()`/`close()` are implemented and that is what the component
  // uses. No additional setup is required.
});
