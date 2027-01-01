import { type ReactNode, useEffect, useId, useRef } from "react";
import { Button } from "./button.tsx";
import { Notice } from "./states.tsx";

/** Mount it to open it. Use only for what ends access or can't be undone, and say what will happen. */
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
      <h2 id={titleId}>{title}</h2>
      {children}
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="actions">
        <Button look={look} busy={busy} onClick={onConfirm}>
          {confirmLabel}
        </Button>
        <Button look="secondary" disabled={busy} onClick={onClose}>
          {cancelLabel}
        </Button>
      </div>
    </dialog>
  );
}
