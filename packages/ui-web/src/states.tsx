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
  isLive = true,
  children,
}: {
  tone?: "info" | "good" | "warning" | "danger";
  title?: string;
  /** False inside something that is already read out when it changes. */
  isLive?: boolean;
  children: ReactNode;
}) {
  const Icon = noticeIcons[tone];
  return (
    <div
      className={`notice ${tone}`}
      role={isLive ? (tone === "danger" ? "alert" : "status") : undefined}
    >
      <Icon className="notice-icon" size={20} />
      <div className="notice-text">
        {title && <strong>{title}</strong>}
        <div>{children}</div>
      </div>
    </div>
  );
}

export type Message = { tone: "good" | "warning"; text: string };

/**
 * Stays at the bottom of the screen for as long as the element around it is in view, so what
 * happened can be read from anywhere in a long list. Keep it mounted, even with nothing to say,
 * or screen readers miss the first message. Put it last in a `.with-bar`.
 */
export function BottomBar({
  result,
  problem,
  children,
}: {
  result?: ReactNode;
  problem?: ReactNode;
  /** What to do next. Not read out. */
  children?: ReactNode;
}) {
  return (
    <div className={result || problem || children ? "bar" : "bar empty"}>
      <div role="status">{result}</div>
      <div role="alert">{problem}</div>
      {children}
    </div>
  );
}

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
