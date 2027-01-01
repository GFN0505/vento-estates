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

/** With `to`, the whole row is one link. Don't put `actions` or `tick` in such a row. */
export function StackedRow({
  title,
  badges,
  children,
  to,
  actions,
  tick,
  ref,
}: {
  title: ReactNode;
  badges?: ReactNode;
  children?: ReactNode;
  to?: string;
  actions?: ReactNode;
  /** Puts a tick box before the title, which becomes its label. */
  tick?: { checked: boolean; disabled?: boolean; onTick: (checked: boolean) => void } | undefined;
  /** For moving focus to this row. */
  ref?: Ref<HTMLLIElement> | undefined;
}) {
  const text = (
    <div className="row-text">
      <div className="row-title">
        {tick ? (
          <label className="row-tick">
            <input
              type="checkbox"
              checked={tick.checked}
              disabled={tick.disabled}
              onChange={(event) => tick.onTick(event.target.checked)}
            />
            <span>{title}</span>
          </label>
        ) : (
          title
        )}{" "}
        {badges}
      </div>
      {children && <div className="row-detail">{children}</div>}
    </div>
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
