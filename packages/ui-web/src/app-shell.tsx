import { type ReactNode, useEffect, useRef } from "react";
import { Link, NavLink } from "react-router";
import { OfflineBanner } from "./offline.tsx";

export type NavItem = { to: string; label: string; end?: boolean };

/** Header, sections and the offline banner. Sections sit on top on phones and at the side from 900px. */
export function AppShell({
  brand,
  context,
  nav = [],
  account,
  children,
}: {
  brand: string;
  /** What is open now, such as the estate's name. */
  context?: string | undefined;
  nav?: NavItem[];
  account?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to the page
      </a>
      <header className="shell-header">
        <div className="shell-names">
          <span className="shell-brand">{brand}</span>
          {context && <span className="shell-context">{context}</span>}
        </div>
        {account && <div className="shell-account">{account}</div>}
      </header>
      <OfflineBanner />
      <div className={nav.length > 0 ? "shell-body with-nav" : "shell-body"}>
        {nav.length > 0 && (
          <nav className="shell-nav" aria-label="Sections">
            {nav.map(({ to, label, end = false }) => (
              <NavLink key={to} to={to} end={end}>
                {label}
              </NavLink>
            ))}
          </nav>
        )}
        <main id="main" className="shell-main" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}

/** The heading takes focus when a page opens, so screen readers announce the new page. */
export function PageHeader({
  title,
  intro,
  back,
  action,
}: {
  title: string;
  intro?: ReactNode;
  back?: { to: string; label: string };
  action?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="page-header">
      {back && (
        <Link className="back-link" to={back.to}>
          <span aria-hidden="true">‹</span> {back.label}
        </Link>
      )}
      <div className="page-title">
        <h1 ref={heading} tabIndex={-1}>
          {title}
        </h1>
        {action}
      </div>
      {intro && <p className="page-intro">{intro}</p>}
    </div>
  );
}
