import { Crashed } from "@vento-estates/ui-web";
import { createBrowserRouter, Navigate, Outlet, ScrollRestoration } from "react-router";
import { Activity } from "./pages/activity.tsx";
import { AddCompany } from "./pages/add-company.tsx";
import { BlockedNumbers } from "./pages/blocked-numbers.tsx";
import { Companies } from "./pages/companies.tsx";
import { EstatePage } from "./pages/estate.tsx";
import { Estates } from "./pages/estates.tsx";
import { Needs, StaffLayout } from "./pages/layout.tsx";
import { NotFound } from "./pages/not-found.tsx";
import { SetUpEstate } from "./pages/set-up-estate.tsx";
import { SetUpPasskey } from "./pages/set-up-passkey.tsx";
import { Settings } from "./pages/settings.tsx";
import { SignIn } from "./pages/sign-in.tsx";
import { Staff } from "./pages/staff.tsx";
import { paths } from "./paths.ts";

export const router = createBrowserRouter([
  {
    element: (
      <>
        <ScrollRestoration />
        <Outlet />
      </>
    ),
    errorElement: <Crashed />,
    children: [
      { index: true, element: <Navigate to={paths.estates} replace /> },
      { path: paths.signIn, element: <SignIn /> },
      { path: paths.setUpPasskey, element: <SetUpPasskey /> },
      {
        element: <StaffLayout />,
        children: [
          {
            element: <Needs permission="accounts.view" />,
            children: [
              { path: paths.estates, element: <Estates /> },
              { path: paths.estate(":estateId"), element: <EstatePage /> },
              { path: paths.companies, element: <Companies /> },
              { path: paths.settings, element: <Settings /> },
            ],
          },
          {
            element: <Needs permission="accounts.edit" />,
            children: [
              { path: paths.addEstate, element: <SetUpEstate /> },
              { path: paths.addCompany, element: <AddCompany /> },
            ],
          },
          {
            element: <Needs permission="phones.block" />,
            children: [{ path: paths.blockedNumbers, element: <BlockedNumbers /> }],
          },
          {
            element: <Needs permission="staff.manage" />,
            children: [
              { path: paths.staff, element: <Staff /> },
              { path: paths.activity, element: <Activity /> },
            ],
          },
          { path: "*", element: <NotFound /> },
        ],
      },
    ],
  },
]);
