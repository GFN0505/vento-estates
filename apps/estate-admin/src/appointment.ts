import { useQueryClient } from "@tanstack/react-query";
import type { CompanyAnswer, RoleHolder } from "@vento-living/contracts";
import { ApiFailure, api, problemOf } from "@vento-living/ui-web";
import { useState } from "react";
import { companyKey, peopleKey, useChange, useEstate } from "./estate.ts";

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
  const { id } = useEstate();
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
      setUnclear(undefined);
      if (isDone(answer.current, body)) return answer;
      client.setQueryData<Current>(companyKey(estateId), answer.current);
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
  /**
   * Leaves the screen, then shows the answer everywhere at once, so the old company and its people
   * never appear on the next one. A new company has chosen nobody yet.
   */
  const finish = (done: () => unknown) => (answer: CompanyAnswer) => {
    done();
    client.setQueryData<Current>(companyKey(id), answer.current);
    client.setQueryData<RoleHolder[]>(peopleKey(id), (people) =>
      people
        ?.filter(({ roles }) => roles.length > 0)
        .map((person) => ({ ...person, company: null })),
    );
  };
  return {
    busy,
    error,
    reset,
    isUnclear: unclear !== undefined,
    save: (body: Body, done: () => unknown) => send({ body, onlyLook: false }, finish(done)),
    /** After a lost answer: finds out what was saved, and sends nothing. */
    look: (done: () => unknown) => unclear && send({ body: unclear, onlyLook: true }, finish(done)),
  };
}

export const unclearMessage =
  "We lost the connection, so we can't tell if this was saved. Check your internet, then check what was saved.";
