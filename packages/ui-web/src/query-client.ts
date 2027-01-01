import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { ApiFailure, type Place } from "./api.ts";

type Leave = {
  toSignIn: (wasSignedIn: boolean) => Promise<void>;
  /** Only for a site where people open one estate or company at a time. */
  toEstates?: ((lost: Place) => Promise<void>) | undefined;
};

/**
 * Nothing is saved up to send later, and losing access closes the screen. An estate's or company's data is kept under its own id, so
 * it can be cleared alone.
 */
export function createQueryClient(leave: Leave): QueryClient {
  /** Leaves first, so the screen being closed doesn't ask for its data again. */
  const onError = async (error: unknown) => {
    if (!(error instanceof ApiFailure)) return;
    if (error.problem.code === "signed_out") {
      await leave.toSignIn(
        client
          .getQueryCache()
          .getAll()
          .some((query) => query.state.data),
      );
      client.clear();
    }
    const { place } = error;
    const { code } = error.problem;
    if ((code === "no_estate_access" || code === "no_company_access") && place !== undefined) {
      await leave.toEstates?.(place);
      client.removeQueries({ queryKey: [typeof place === "string" ? place : place.companyId] });
      await client.invalidateQueries({ queryKey: ["me"] });
    }
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        // "online" would leave a screen loading for ever without internet.
        networkMode: "always",
        refetchOnReconnect: true,
        retry: (count, error) =>
          count < 1 && error instanceof ApiFailure && error.problem.code === "unreachable",
      },
      // The default would hold a change made offline and send it later without asking.
      mutations: { networkMode: "always", retry: false },
    },
  });
  return client;
}
