import { type ReactNode, useEffect, useId, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Button } from "./button.tsx";
import { focusFirstProblem } from "./form.tsx";
import { returnFocus } from "./return-focus.ts";
import { Notice } from "./states.tsx";

/**
 * Left alone, the browser would pick the box that scrolls, or the first choice instead of the one
 * that is set.
 */
const firstField = (dialog: HTMLElement) =>
  dialog.querySelector<HTMLElement>(".dialog-body input[type=radio]:checked") ??
  dialog.querySelector<HTMLElement>(".dialog-body :is(input, select, textarea):not(:disabled)") ??
  dialog.querySelector<HTMLElement>("button[type=submit]");

/**
 * Mount it to open it. It asks before something that matters, and may hold one small field.
 * Say what will happen, not just "Are you sure?".
 */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  cancelLabel = "Go back",
  look = "danger",
  startOnCancel = look === "danger",
  busy = false,
  error,
  onConfirm,
  onClose,
}: {
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  look?: "primary" | "danger";
  /** So a stray Enter changes nothing. */
  startOnCancel?: boolean;
  busy?: boolean;
  error?: string | undefined;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const opener = document.activeElement;
    const element = dialog.current;
    element?.showModal();
    // With very large text the button may be off screen, and the title has to be read first.
    if (startOnCancel) {
      cancel.current?.focus({ preventScroll: true });
      element?.scrollTo(0, 0);
    } else if (element) firstField(element)?.focus();
    return () => {
      element?.close();
      returnFocus(opener);
    };
  }, [startOnCancel]);
  const problem = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) problem.current?.scrollIntoView({ block: "nearest" });
  }, [error]);
  // Outside the page's own form, because a form can't hold another one.
  return createPortal(
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          // React passes events up to the component that opened this, which may be a form.
          event.stopPropagation();
          if (busy) return;
          onConfirm();
          focusFirstProblem(event.currentTarget);
        }}
      >
        <h2 id={titleId}>{title}</h2>
        {(children || error) && (
          <div className="dialog-middle">
            <div className="dialog-body">
              {children}
              {error && (
                <div ref={problem}>
                  <Notice tone="danger">{error}</Notice>
                </div>
              )}
            </div>
          </div>
        )}
        <div className="actions">
          <Button type="submit" look={look} busy={busy}>
            {confirmLabel}
          </Button>
          <Button ref={cancel} look="secondary" disabled={busy} onClick={() => onClose()}>
            {cancelLabel}
          </Button>
        </div>
      </form>
    </dialog>,
    document.body,
  );
}
