import { ChevronLeft } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { Link, NavLink } from "react-router";
import { Logo } from "./logo.tsx";
import { OfflineBanner } from "./offline.tsx";
import { ThemeChoice } from "./theme.tsx";

export type NavItem = {
  to: string;
  label: string;
  end?: boolean;
  /** Marks the section as open for a page whose address isn't under it. */
  isOpen?: boolean;
};

/** Logo, sections, the offline banner and the light or dark choice. Sections sit on top on phones and at the side from 900px. */
export function AppShell({
  look = "plain",
  context,
  nav = [],
  account,
  children,
}: {
  /** `sign-in` puts one card on navy. */
  look?: "plain" | "sign-in";
  /** What is open now, such as the estate's name. */
  context?: string | undefined;
  nav?: NavItem[];
  account?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={`shell ${look}`}>
      <a className="skip-link" href="#main">
        Skip to the page
      </a>
      <header className="shell-header">
        <div className="shell-names">
          <Logo />
          {context && (
            <span className="shell-context" title={context}>
              {context}
            </span>
          )}
        </div>
        {account && <div className="shell-account">{account}</div>}
      </header>
      <OfflineBanner />
      <div className={nav.length > 0 ? "shell-body with-nav" : "shell-body"}>
        {nav.length > 0 && (
          <nav className="shell-nav" aria-label="Sections">
            {nav.map(({ to, label, end = false, isOpen = false }) =>
              isOpen ? (
                <Link key={to} to={to} className="active" aria-current="true">
                  {label}
                </Link>
              ) : (
                <NavLink key={to} to={to} end={end}>
                  {label}
                </NavLink>
              ),
            )}
          </nav>
        )}
        <main id="main" className="shell-main" tabIndex={-1}>
          {children}
        </main>
        <footer className="shell-footer">
          <ThemeChoice />
        </footer>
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
          <ChevronLeft size={16} /> {back.label}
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
