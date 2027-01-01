import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { Button } from "./button.tsx";

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden="true" />
      {label}
    </div>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="state">
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function ErrorState({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry?: (() => void) | undefined;
}) {
  return (
    <div className="state" role="alert">
      <h2>{title}</h2>
      <p>{message}</p>
      {onRetry && (
        <Button look="secondary" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

const noticeIcons = {
  info: Info,
  good: CircleCheck,
  warning: TriangleAlert,
  danger: CircleAlert,
};

export function Notice({
  tone = "info",
  title,
  children,
}: {
  tone?: "info" | "good" | "warning" | "danger";
  title?: string;
  children: ReactNode;
}) {
  const Icon = noticeIcons[tone];
  return (
    <div className={`notice ${tone}`} role={tone === "danger" ? "alert" : "status"}>
      <Icon className="notice-icon" size={20} />
      <div className="notice-text">
        {title && <strong>{title}</strong>}
        <div>{children}</div>
      </div>
    </div>
  );
}

export type Message = { tone: "good" | "warning"; text: string };

/** What the last change did. It scrolls into view when it is set, and focus stays where it was. */
export function Banner({ message }: { message: Message }) {
  const banner = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new message scrolls even if it reads the same
  useEffect(() => {
    // Newer browsers return a promise here, which React would take for a clean-up function.
    banner.current?.scrollIntoView({ block: "nearest" });
  }, [message]);
  return (
    <div ref={banner}>
      <Notice tone={message.tone}>{message.text}</Notice>
    </div>
  );
}
