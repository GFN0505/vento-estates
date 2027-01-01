import { useQuery } from "@tanstack/react-query";
import type {
  CompanyAccounts,
  EstateAccountAnswer,
  EstateAccounts,
  Me,
  MeAnswer,
  SettingsAnswer,
  StaffList,
} from "@vento-estates/contracts";
import { type StaffPermission, staffCan } from "@vento-estates/domain";
import { api } from "@vento-estates/ui-web";
import { useOutletContext } from "react-router";

export const keys = {
  me: ["me"],
  estates: ["estates"],
  estate: (id: string) => ["estates", id],
  companies: ["companies"],
  settings: ["settings"],
  staff: ["staff"],
  activity: ["activity"],
};

/** The person signed in. Only for screens inside the layout. */
export const useMe = () => useOutletContext<Me>();

/** Whether to show an action. The server still checks every one. */
export const useMay = (permission: StaffPermission) => staffCan(useMe().role, permission);

export const estatePath = (id: string) => `/estates/${encodeURIComponent(id)}`;

export const useMeQuery = () =>
  useQuery({ queryKey: keys.me, queryFn: async () => (await api.get<MeAnswer>("/me")).me });

export const useEstates = () =>
  useQuery({
    queryKey: keys.estates,
    queryFn: async () => (await api.get<EstateAccounts>("/estates")).estates,
  });

export const useEstateAccount = (id: string) =>
  useQuery({
    queryKey: keys.estate(id),
    queryFn: async () => (await api.get<EstateAccountAnswer>(estatePath(id))).estate,
  });

export const useCompanies = () =>
  useQuery({
    queryKey: keys.companies,
    queryFn: async () => (await api.get<CompanyAccounts>("/companies")).companies,
  });

export const useSettings = () =>
  useQuery({
    queryKey: keys.settings,
    queryFn: async () => (await api.get<SettingsAnswer>("/settings")).settings,
  });

export const useStaff = () =>
  useQuery({
    queryKey: keys.staff,
    queryFn: async () => (await api.get<StaffList>("/staff")).staff,
  });
