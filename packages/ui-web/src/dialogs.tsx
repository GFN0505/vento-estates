import { useEffect, useEffectEvent, useState } from "react";
import { problemOf } from "./api.ts";
import { usePassedNotice } from "./page.tsx";
import { Notice } from "./states.tsx";

/** One open dialog and the message about the last change. A new change clears the old message. */
export function useDialogs<Dialog>() {
  const passed = usePassedNotice();
  const [notice, setNotice] = useState<{ tone: "good" | "warning"; text: string } | undefined>(
    passed ? { tone: "good", text: passed } : undefined,
  );
  const [dialog, setDialog] = useState<Dialog>();
  return {
    dialog,
    banner: notice && <Notice tone={notice.tone}>{notice.text}</Notice>,
    clear: () => setNotice(undefined),
    say: (text: string) => setNotice({ tone: "good", text }),
    open(next: Dialog) {
      setNotice(undefined);
      setDialog(next);
    },
    close(saved?: string) {
      setDialog(undefined);
      if (saved) setNotice({ tone: "good", text: saved });
    },
    closeAsGone(text = "Someone else already changed this. Here are the latest details.") {
      setDialog(undefined);
      setNotice({ tone: "warning", text });
    },
  };
}

/** Closes a dialog when someone else's change left it nothing to act on. */
export function useGone(error: unknown, isGone: boolean, closeAsGone: () => void) {
  const close = useEffectEvent(closeAsGone);
  const gone = isGone && problemOf(error)?.code === "changed";
  useEffect(() => {
    if (gone) close();
  }, [gone]);
}
