import "@vento-estates/ui-web/styles.css";
import { startSite } from "@vento-estates/ui-web";
import { companyPathsOf, pathsOf } from "./paths.ts";
import { router } from "./routes.tsx";

startSite(router, {
  toEstates: async (lost) => {
    const isEstate = typeof lost === "string";
    const top = isEstate ? pathsOf(lost).overview : companyPathsOf(lost.companyId).estates;
    if (!`${router.state.location.pathname}/`.startsWith(`${top}/`)) return;
    await router.navigate("/estates", {
      replace: true,
      state: {
        notice: `You can't open that ${isEstate ? "estate" : "company"} any more. Nothing was saved.`,
      },
    });
  },
});
