import { ChevronRight } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { Link } from "react-router";

export function StackedList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul className="list" aria-label={label}>
      {children}
    </ul>
  );
}

/** With `to`, the whole row is one link. Don't put `actions` in such a row. */
export function StackedRow({
  title,
  badges,
  children,
  to,
  actions,
  ref,
}: {
  title: ReactNode;
  badges?: ReactNode;
  children?: ReactNode;
  to?: string;
  actions?: ReactNode;
  /** For moving focus to this row. */
  ref?: Ref<HTMLLIElement> | undefined;
}) {
  const text = (
    <span className="row-text">
      <span className="row-title">
        {title} {badges}
      </span>
      {children && <span className="row-detail">{children}</span>}
    </span>
  );
  if (to) {
    return (
      <li ref={ref} tabIndex={ref ? -1 : undefined}>
        <Link className="row" to={to}>
          {text}
          <ChevronRight className="row-arrow" size={20} />
        </Link>
      </li>
    );
  }
  return (
    <li className="row" ref={ref} tabIndex={ref ? -1 : undefined}>
      {text}
      {actions && <span className="row-actions">{actions}</span>}
    </li>
  );
}

export function Badge({
  tone = "plain",
  children,
}: {
  tone?: "plain" | "good" | "warning";
  children: ReactNode;
}) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
