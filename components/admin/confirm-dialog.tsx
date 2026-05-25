'use client';

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';

/**
 * `ConfirmDialog` — reusable destructive-action confirmation modal.
 *
 * Used by the admin Projects, Publications, Talks, and Skills pages (and any
 * future destructive admin action) to require explicit confirmation before
 * deleting an entry.
 *
 * Validates: Requirements 4.8, 6.6, 10.5–10.7
 *
 * ## Why `<dialog>` rather than a hand-rolled modal
 *
 * The native `<dialog>` element, when opened with `showModal()`, gives us
 * three behaviours we would otherwise have to re-implement (and that are
 * notoriously easy to get wrong from an a11y perspective):
 *
 *  1. **Focus trap** — focus is constrained to the dialog while it is open,
 *     so a screen reader / keyboard user cannot tab into the obscured page
 *     content behind the modal.
 *  2. **Esc-to-close** — pressing Escape fires a `cancel` event on the
 *     dialog, which we intercept to call {@link ConfirmDialogProps.onCancel}.
 *  3. **Backdrop** — the `::backdrop` pseudo-element is rendered by the
 *     browser; clicks on the backdrop have `event.target === dialog`, which
 *     we use to detect outside-clicks without an extra wrapper element.
 *
 * `role="alertdialog"` is set explicitly because (per the WAI-ARIA APG) a
 * confirmation prompt that interrupts the user to require an action is an
 * alert-dialog rather than a regular dialog. Screen readers announce
 * alert-dialogs more aggressively, which is what we want for a destructive
 * action confirmation.
 *
 * ## Focus behaviour
 *
 * The CANCEL button is focused on open, not the destructive Confirm button.
 * This is the "safe default": a user who hits Enter immediately after the
 * dialog appears (e.g. because they were already pressing Enter on the
 * Delete control) will dismiss the prompt rather than accidentally
 * destroying data. This matches the macOS / GNOME convention for
 * destructive confirmations.
 *
 * ## Pending state
 *
 * `onConfirm` may return a Promise (e.g. an API call). While that promise
 * is in flight we set the Confirm button to `disabled` and switch its label
 * to "…", so a user cannot double-submit a delete request. The Cancel
 * button is also disabled during this window — once a delete is in flight
 * the user can no longer abort it client-side.
 */

export interface ConfirmDialogProps {
  /**
   * When `true`, the dialog is rendered as a modal (via `showModal()`).
   * When `false`, the dialog is closed and removed from the top layer.
   *
   * The dialog is uncontrolled with respect to its open state — the parent
   * passes `open` and the component reflects it onto the underlying
   * `<dialog>` element via an effect.
   */
  open: boolean;

  /**
   * The dialog heading. Rendered as `<h2>` and referenced via
   * `aria-labelledby` so assistive tech announces it on open.
   */
  title: string;

  /**
   * Optional supporting copy describing what will happen if the user
   * confirms. Referenced via `aria-describedby` when present. Use this to
   * call out non-obvious consequences (e.g. "This action cannot be undone").
   */
  description?: string;

  /**
   * Label for the destructive primary button. Defaults to `'Delete'`.
   */
  confirmLabel?: string;

  /**
   * Label for the secondary, dismissive button. Defaults to `'Cancel'`.
   */
  cancelLabel?: string;

  /**
   * Invoked when the user clicks the Confirm button. May return a Promise;
   * while the Promise is pending the Confirm and Cancel buttons are
   * disabled to prevent double submissions.
   */
  onConfirm: () => void | Promise<void>;

  /**
   * Invoked when the user dismisses the dialog — by clicking Cancel,
   * pressing Escape, or clicking the backdrop. The parent is expected to
   * respond by setting `open` back to `false`.
   */
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
}: ConfirmDialogProps): JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const [pending, setPending] = useState(false);

  // Reflect the `open` prop onto the underlying `<dialog>`. We use
  // `showModal()` (rather than the `open` attribute) so the dialog enters
  // the top layer and the browser supplies a focus trap, the `::backdrop`,
  // and Esc-to-close semantics.
  //
  // `showModal()` throws an `InvalidStateError` if the dialog is already
  // open, and `close()` is a no-op on an already-closed dialog. The guards
  // below keep us in sync with the prop without triggering those errors
  // when React re-renders for unrelated reasons.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          try {
            dialog.showModal();
          } catch {
            // If showModal throws (already-open, or running in an env that
            // doesn't fully support modal dialogs), fall back to the
            // non-modal `open` attribute so the content is still visible.
            dialog.setAttribute('open', '');
          }
        } else {
          dialog.setAttribute('open', '');
        }
      }
      // Defer focus until after the dialog is visible. `requestAnimationFrame`
      // would be more correct in the browser, but it's not always available
      // in test environments (happy-dom polyfills it via a timer). A direct
      // `.focus()` works because the dialog is already in the top layer by
      // the time `showModal()` resolves synchronously.
      cancelButtonRef.current?.focus();
    } else if (dialog.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
  }, [open]);

  // Reset the pending state whenever the dialog is closed externally so a
  // subsequent open does not inherit a stale "in-flight" state.
  useEffect(() => {
    if (!open) setPending(false);
  }, [open]);

  // Translate the native `cancel` event (fired on Escape) into our
  // `onCancel` callback. We `preventDefault` so the dialog stays open until
  // the parent updates the `open` prop in response — this keeps state
  // ownership with the parent and avoids a momentary flicker where the
  // dialog closes and then re-opens because the parent hasn't updated yet.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleCancel = (event: Event): void => {
      event.preventDefault();
      if (pending) return;
      onCancel();
    };
    dialog.addEventListener('cancel', handleCancel);
    return () => dialog.removeEventListener('cancel', handleCancel);
  }, [onCancel, pending]);

  // Backdrop-click dismissal. With a modal `<dialog>`, clicks on the
  // `::backdrop` bubble up with `event.target === dialog` (because the
  // backdrop is a pseudo-element of the dialog itself). Clicks on any of
  // the dialog's children have `event.target` set to the child, so this
  // check cleanly distinguishes "outside" clicks from "inside" clicks
  // without an extra wrapper element.
  const handleDialogClick = useCallback(
    (event: ReactMouseEvent<HTMLDialogElement>): void => {
      if (pending) return;
      if (event.target === dialogRef.current) {
        onCancel();
      }
    },
    [onCancel, pending],
  );

  const handleConfirmClick = useCallback(async (): Promise<void> => {
    if (pending) return;
    setPending(true);
    try {
      await onConfirm();
    } finally {
      // The parent typically closes the dialog after a successful confirm
      // (which clears `pending` via the `open` effect above), but we also
      // clear it here so a non-closing onConfirm (e.g. an error that the
      // parent surfaces inline) leaves the dialog usable again.
      setPending(false);
    }
  }, [onConfirm, pending]);

  return (
    <dialog
      ref={dialogRef}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClick={handleDialogClick}
      // Tailwind's `backdrop:` variant lets us style the native `::backdrop`
      // pseudo-element directly without a custom-property dance.
      className={[
        'w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 text-slate-900 shadow-xl',
        'dark:border-slate-800 dark:bg-slate-900 dark:text-slate-50',
        'backdrop:bg-black/50',
      ].join(' ')}
    >
      <h2
        id={titleId}
        className="mb-2 text-lg font-semibold text-slate-900 dark:text-slate-50"
      >
        {title}
      </h2>

      {description ? (
        <p
          id={descriptionId}
          className="mb-4 text-sm text-slate-600 dark:text-slate-300"
        >
          {description}
        </p>
      ) : null}

      <div className="mt-6 flex justify-end gap-2">
        <button
          ref={cancelButtonRef}
          type="button"
          onClick={onCancel}
          disabled={pending}
          className={[
            'inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm transition-colors',
            'hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
            'disabled:cursor-not-allowed disabled:opacity-60',
          ].join(' ')}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={handleConfirmClick}
          disabled={pending}
          // The destructive primary action is rendered in red so it is
          // visually distinct from the safe Cancel default (Req 4.8, 6.6).
          className={[
            'inline-flex items-center justify-center rounded-md border border-transparent bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors',
            'hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-700',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
            'disabled:cursor-not-allowed disabled:opacity-60',
          ].join(' ')}
        >
          {pending ? '…' : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
