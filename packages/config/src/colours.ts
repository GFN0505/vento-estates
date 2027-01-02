/**
 * The colours the phone apps use, from docs/brand.md. They have the same names as in
 * `packages/ui-web/src/styles.css`, and a test fails if a value differs.
 */
export type Colours = typeof light;

const light = {
  ink: "#15172b",
  inkQuiet: "#686d94",
  paper: "#f5f6fc",
  surface: "#ffffff",
  quiet: "#f0f1fa",
  line: "#e3e5f3",
  controlLine: "#8489ad",
  action: "#5b5ce0",
  actionDeep: "#4e4fd6",
  onAction: "#ffffff",
  link: "#5b5ce0",
  brand: "#7677fb",
  logoLine: "#6c63f5",
  logoDot: "#4cc9f0",
  danger: "#be123c",
  dangerDeep: "#9f1239",
  onDanger: "#ffffff",
  dangerTint: "#fff1f2",
  dangerLine: "#fecdd3",
  good: "#047857",
  goodTint: "#ecfdf5",
  goodLine: "#a7f3d0",
  warning: "#b45309",
  warningTint: "#fffbeb",
  warningLine: "#fde68a",
};

const dark: Colours = {
  ink: "#f2f3fa",
  inkQuiet: "#9499c2",
  paper: "#0b0e1f",
  surface: "#141833",
  quiet: "#1b2047",
  line: "#262b4a",
  controlLine: "#6a6fa3",
  action: "#5b5ce0",
  actionDeep: "#4e4fd6",
  onAction: "#ffffff",
  link: "#a5a6fb",
  brand: "#8a8bfc",
  logoLine: "#6c63f5",
  logoDot: "#4cc9f0",
  danger: "#fb7185",
  dangerDeep: "#fda4af",
  onDanger: "#0b0e1f",
  dangerTint: "rgba(244, 63, 94, 0.1)",
  dangerLine: "rgba(244, 63, 94, 0.35)",
  good: "#34d399",
  goodTint: "rgba(16, 185, 129, 0.1)",
  goodLine: "rgba(16, 185, 129, 0.35)",
  warning: "#fbbf24",
  warningTint: "rgba(245, 158, 11, 0.1)",
  warningLine: "rgba(245, 158, 11, 0.35)",
};

export const colours = { light, dark };
