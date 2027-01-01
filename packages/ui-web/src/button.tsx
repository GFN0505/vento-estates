import type { ComponentProps, ReactNode } from "react";
import { Link } from "react-router";

type Look = "primary" | "secondary" | "danger" | "quiet";

/** While `busy`, it shows progress and ignores taps but keeps focus. */
export function Button({
  look = "primary",
  busy = false,
  busyLabel = "Saving…",
  type = "button",
  onClick,
  children,
  ...rest
}: Omit<ComponentProps<"button">, "className"> & {
  look?: Look;
  busy?: boolean;
  busyLabel?: string;
}) {
  return (
    <button
      {...rest}
      type={type}
      className={`button ${look}`}
      aria-disabled={busy || undefined}
      onClick={(event) => {
        // Safari doesn't focus a clicked button, so a dialog couldn't send focus back to it.
        event.currentTarget.focus();
        if (busy) event.preventDefault();
        else onClick?.(event);
      }}
    >
      {busy ? busyLabel : children}
    </button>
  );
}

export function ButtonLink({
  to,
  look = "primary",
  children,
}: {
  to: string;
  look?: Look;
  children: ReactNode;
}) {
  return (
    <Link className={`button ${look}`} to={to}>
      {children}
    </Link>
  );
}
