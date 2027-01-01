import { Crashed } from "@vento-living/ui-web";
import { createBrowserRouter, Navigate, Outlet, ScrollRestoration } from "react-router";
import { AddHomes } from "./pages/add-homes.tsx";
import { AddPerson } from "./pages/add-person.tsx";
import { AddRole } from "./pages/add-role.tsx";
import { ChangeCompany } from "./pages/change-company.tsx";
import { ChooseEstate } from "./pages/choose-estate.tsx";
import { AddCompanyPerson } from "./pages/company-add-person.tsx";
import { CompanyHome } from "./pages/company-estates.tsx";
import { CompanyLayout } from "./pages/company-layout.tsx";
import { CompanyPeople } from "./pages/company-people.tsx";
import { CompanyPersonPage } from "./pages/company-person.tsx";
import { EstateLayout, Needs } from "./pages/estate-layout.tsx";
import { History } from "./pages/history.tsx";
import { HomePage } from "./pages/home.tsx";
import { Homes } from "./pages/homes.tsx";
import { HomesToCheckPage } from "./pages/homes-to-check.tsx";
import { ManagementCompany } from "./pages/management-company.tsx";
import { MoveOut } from "./pages/move-out.tsx";
import { NotFound, NotFoundHere } from "./pages/not-found.tsx";
import { Overview } from "./pages/overview.tsx";
import { People } from "./pages/people.tsx";
import { ReviewAccess } from "./pages/review-access.tsx";
import { SignIn } from "./pages/sign-in.tsx";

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
      { index: true, element: <Navigate to="/estates" replace /> },
      { path: "sign-in", element: <SignIn /> },
      { path: "estates", element: <ChooseEstate /> },
      {
        path: "e/:estateId",
        element: <EstateLayout />,
        children: [
          { index: true, element: <Overview /> },
          {
            element: <Needs permission="homes.view" />,
            children: [
              { path: "homes", element: <Homes /> },
              { path: "homes/:homeId", element: <HomePage /> },
            ],
          },
          {
            element: <Needs permission="homes.edit" />,
            children: [
              { path: "homes/add", element: <AddHomes /> },
              { path: "homes/:homeId/add-person", element: <AddPerson /> },
              { path: "homes/:homeId/move-out/:occupancyId", element: <MoveOut /> },
            ],
          },
          {
            element: <Needs permission="homes.check" />,
            children: [{ path: "homes-to-check", element: <HomesToCheckPage /> }],
          },
          {
            element: <Needs permission="people.view" />,
            children: [{ path: "people", element: <People /> }],
          },
          {
            element: <Needs permission="people.edit" />,
            children: [{ path: "people/add-role", element: <AddRole /> }],
          },
          {
            element: <Needs permission="audit.view" />,
            children: [{ path: "history", element: <History /> }],
          },
          {
            element: <Needs permission="company.manage" />,
            children: [
              { path: "company", element: <ManagementCompany /> },
              { path: "company/change", element: <ChangeCompany /> },
              { path: "review-access", element: <ReviewAccess /> },
            ],
          },
          { path: "*", element: <NotFoundHere /> },
        ],
      },
      {
        path: "c/:companyId",
        element: <CompanyLayout />,
        children: [
          { index: true, element: <CompanyHome /> },
          { path: "people", element: <CompanyPeople /> },
          { path: "people/add", element: <AddCompanyPerson /> },
          { path: "people/:memberId", element: <CompanyPersonPage /> },
          { path: "*", element: <NotFoundHere /> },
        ],
      },
      { path: "*", element: <NotFound /> },
    ],
  },
]);
