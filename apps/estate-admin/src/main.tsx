import "@vento-estates/ui-web/styles.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { pathsOf } from "./paths.ts";
import { createQueryClient } from "./query-client.ts";
import { router } from "./routes.tsx";

// Several requests can fail together, and late ones must not move someone who has already left.
const client = createQueryClient({
  toSignIn: async (wasSignedIn) => {
    if (router.state.location.pathname === "/sign-in") return;
    await router.navigate("/sign-in", {
      replace: true,
      state: wasSignedIn ? { notice: "You've been signed out. Sign in to carry on." } : null,
    });
  },
  toEstates: async (estateId) => {
    const { overview } = pathsOf(estateId);
    if (!`${router.state.location.pathname}/`.startsWith(`${overview}/`)) return;
    await router.navigate("/estates", {
      replace: true,
      state: { notice: "You can't open that estate any more. Nothing was saved." },
    });
  },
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
