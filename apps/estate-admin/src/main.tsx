import "@vento-estates/ui-web/styles.css";
import { startSite } from "@vento-estates/ui-web";
import { pathsOf } from "./paths.ts";
import { router } from "./routes.tsx";

startSite(router, {
  toEstates: async (estateId) => {
    const { overview } = pathsOf(estateId);
    if (!`${router.state.location.pathname}/`.startsWith(`${overview}/`)) return;
    await router.navigate("/estates", {
      replace: true,
      state: { notice: "You can't open that estate any more. Nothing was saved." },
    });
  },
});
