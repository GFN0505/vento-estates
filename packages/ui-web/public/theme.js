// Runs before the page is drawn, so dark mode never starts with a white flash.
try {
  const theme = localStorage.getItem("theme");
  if (theme === "dark" || theme === "device") document.documentElement.dataset.theme = theme;
} catch {
  // Storage is blocked. The page opens in light mode.
}
