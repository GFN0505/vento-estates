import { type ReactNode, useEffect, useId, useRef } from "react";
import { Button } from "./button.tsx";
import { Notice } from "./states.tsx";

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
  busy?: boolean;
  error?: string | undefined;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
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
          if (!busy) onConfirm();
        }}
      >
        <h2 id={titleId}>{title}</h2>
        {children}
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="actions">
          <Button type="submit" look={look} busy={busy}>
            {confirmLabel}
          </Button>
          <Button look="secondary" disabled={busy} onClick={onClose}>
            {cancelLabel}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
