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
  isTall = false,
  tick,
  ref,
}: {
  title: ReactNode;
  badges?: ReactNode;
  children?: ReactNode;
  to?: string;
  actions?: ReactNode;
  /** For long rows: actions go under the text on phones, and level with its top on computers. */
  isTall?: boolean;
  /** Puts a tick box before the title, which becomes its label. */
  tick?:
    | {
        checked: boolean;
        disabled?: boolean;
        /** The id of a line that explains the limit. */
        describedBy?: string;
        onTick: (checked: boolean) => void;
      }
    | undefined;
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
              aria-describedby={tick.describedBy}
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
    <li className={isTall ? "row tall" : "row"} ref={ref} tabIndex={ref ? -1 : undefined}>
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
