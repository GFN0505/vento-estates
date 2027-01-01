/** The full logo, drawn at 28px. Smaller and larger marks need other line weights: see docs/brand.md. */
export function Logo() {
  return (
    <span className="logo">
      <svg width="28" height="28" viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <path
          d="M5 7 L16 27 L27 7"
          stroke="var(--logo-line)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="16" cy="10" r="2.5" fill="var(--logo-dot)" />
      </svg>
      <span className="logo-word">Vento</span> <span className="logo-product">Living</span>
    </span>
  );
}
