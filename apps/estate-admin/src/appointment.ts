import { useQueryClient } from "@tanstack/react-query";
import type { CompanyAnswer } from "@vento-estates/contracts";
import { ApiFailure, api, problemOf } from "@vento-estates/ui-web";
import { useState } from "react";
import { companyKey, useChange } from "./estate.ts";

type Current = CompanyAnswer["current"];

/**
 * Appoints, replaces or ends a company. If the answer is lost, it looks at which company is here
 * now before anyone can send it again. `isUnclear` stays true until that look has worked.
 */
export function useAppointment<Body extends { currentId: string | null }>(
  path: string,
  isDone: (now: Current, sent: Body) => boolean,
) {
  const client = useQueryClient();
  const [unclear, setUnclear] = useState<Body>();
  const { busy, error, reset, send } = useChange(
    async ({ body, onlyLook }: { body: Body; onlyLook: boolean }, estateId) => {
      if (!onlyLook) {
        try {
          return await api.post<CompanyAnswer>(path, body, estateId);
        } catch (failure) {
          if (problemOf(failure)?.code !== "unreachable") throw failure;
          setUnclear(body);
        }
      }
      const answer = await api.get<CompanyAnswer>("/estate/company", estateId);
      client.setQueryData<Current>(companyKey(estateId), answer.current);
      setUnclear(undefined);
      if (isDone(answer.current, body)) return answer;
      const isSame = (answer.current?.id ?? null) === body.currentId;
      throw new ApiFailure(
        isSame
          ? {
              code: "server_error",
              message: "We lost the connection and nothing was changed. You can try again.",
              requestId: "",
            }
          : { code: "changed", message: "", requestId: "" },
        estateId,
      );
    },
  );
  return {
    busy,
    error,
    reset,
    isUnclear: unclear !== undefined,
    save: (body: Body, done: () => unknown) => send({ body, onlyLook: false }, done),
    /** After a lost answer: finds out what was saved, and sends nothing. */
    look: (done: () => unknown) => unclear && send({ body: unclear, onlyLook: true }, done),
  };
}

export const unclearMessage =
  "We lost the connection, so we can't tell if this was saved. Check your internet, then check what was saved.";
