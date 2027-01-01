import type { ReactNode } from "react";

/** After a failed check, takes people to the first field to fix. Call it while submitting. */
export function focusFirstProblem(form: HTMLFormElement) {
  // The errors aren't on the page until React has shown them.
  setTimeout(() => {
    const field = form.querySelector<HTMLElement>(
      ".has-error :is(input, select, textarea):not(:disabled)",
    );
    field?.focus({ preventScroll: true });
    field?.closest(".has-error")?.scrollIntoView({ block: "center" });
  });
}

export function Form({ onSubmit, children }: { onSubmit: () => void; children: ReactNode }) {
  return (
    <form
      className="form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
        focusFirstProblem(event.currentTarget);
      }}
    >
      {children}
    </form>
  );
}
