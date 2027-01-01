import { useId, useState } from "react";

const themes = { light: "Light", dark: "Dark", device: "Follow my device" } as const;
type Theme = keyof typeof themes;

/** `public/theme.js` has already put the saved choice on the page. */
const current = (): Theme => {
  const { theme } = document.documentElement.dataset;
  return theme === "dark" || theme === "device" ? theme : "light";
};

/** Light unless this person chooses otherwise. The choice stays on this device. */
export function ThemeChoice() {
  const id = useId();
  const [theme, setTheme] = useState(current);
  return (
    <div className="theme-choice">
      <label htmlFor={id}>Appearance</label>
      <select
        id={id}
        value={theme}
        onChange={(event) => {
          const next = event.target.value as Theme;
          document.documentElement.dataset.theme = next;
          setTheme(next);
          try {
            localStorage.setItem("theme", next);
          } catch {
            // Storage is blocked. The choice lasts until the page is closed.
          }
        }}
      >
        {Object.entries(themes).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </div>
  );
}
