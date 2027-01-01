/**
 * Puts focus back where it was before a dialog opened. Saving often redraws or removes that
 * button a moment later, so this also watches, and uses the page's heading if the button goes.
 * Call it with a button about to remove its own row for the same reason.
 */
export function returnFocus(opener: Element | null) {
  if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
  const check = () => {
    const now = document.activeElement;
    if (now === opener && opener?.isConnected) return;
    watcher.disconnect();
    if (!now || now === document.body) document.querySelector("h1")?.focus();
  };
  const watcher = new MutationObserver(check);
  watcher.observe(document.body, { childList: true, subtree: true });
}
