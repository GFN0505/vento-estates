import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { ApiFailure } from "./api.ts";

type Leave = {
  toSignIn: (wasSignedIn: boolean) => Promise<void>;
  /** Only for a site where people open one estate at a time. */
  toEstates?: ((estateId: string) => Promise<void>) | undefined;
};

/**
 * Nothing is saved up to send later, and losing access closes the screen. Estate data is kept under its estate's id, so one
 * estate's details can be cleared alone.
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
    if (error.problem.code === "no_estate_access" && error.estateId !== undefined) {
      await leave.toEstates?.(error.estateId);
      client.removeQueries({ queryKey: [error.estateId] });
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
