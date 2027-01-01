import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { createBrowserRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import type { Place } from "./api.ts";
import { createQueryClient } from "./query-client.ts";

/** Puts a site on the page. Anyone who is signed out is taken to `/sign-in`. */
export function startSite(
  router: ReturnType<typeof createBrowserRouter>,
  { toEstates }: { toEstates?: (lost: Place) => Promise<void> } = {},
) {
  // Several requests can fail together, and late ones must not move someone who has already left.
  const client = createQueryClient({
    toSignIn: async (wasSignedIn) => {
      if (router.state.location.pathname === "/sign-in") return;
      await router.navigate("/sign-in", {
        replace: true,
        state: wasSignedIn ? { notice: "You've been signed out. Sign in to carry on." } : null,
      });
    },
    toEstates,
  });
  const root = document.getElementById("root");
  if (!root) throw new Error("The page has no root element");
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
}
