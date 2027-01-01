import { useQuery } from "@tanstack/react-query";
import type { CompanyEstates, CompanyPeople } from "@vento-estates/contracts";
import { api, useChange } from "@vento-estates/ui-web";
import { useOutletContext } from "react-router";
import { companyPathsOf } from "./paths.ts";

/** The open company and the estates that have appointed it. Its admins see nothing else of them. */
export const useCompany = () => useOutletContext<CompanyEstates>();

export const useCompanyPaths = () => companyPathsOf(useCompany().company.id);

const addressOf = (companyId: string) => `/companies/${encodeURIComponent(companyId)}`;

export const useCompanyQuery = (companyId: string) =>
  useQuery({
    queryKey: [companyId, "estates"],
    queryFn: () => api.get<CompanyEstates>(`${addressOf(companyId)}/estates`, { companyId }),
  });

export function useCompanyPeople() {
  const { id: companyId } = useCompany().company;
  return useQuery({
    queryKey: [companyId, "people"],
    queryFn: async () =>
      (await api.get<CompanyPeople>(`${addressOf(companyId)}/people`, { companyId })).people,
  });
}

/** Saves one change, then every screen of this company loads the latest. */
export function useCompanyChange<Input, Answer>(
  change: (input: Input, path: string, place: { companyId: string }) => Promise<Answer>,
) {
  const { id: companyId } = useCompany().company;
  return useChange(
    (input: Input) => change(input, addressOf(companyId), { companyId }),
    [companyId],
  );
}
