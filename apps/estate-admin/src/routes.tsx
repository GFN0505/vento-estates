import { Crashed } from "@vento-estates/ui-web";
import { createBrowserRouter, Navigate, Outlet, ScrollRestoration } from "react-router";
import { AddHomes } from "./pages/add-homes.tsx";
import { AddPerson } from "./pages/add-person.tsx";
import { AddRole } from "./pages/add-role.tsx";
import { ChooseEstate } from "./pages/choose-estate.tsx";
import { EstateLayout, Needs } from "./pages/estate-layout.tsx";
import { History } from "./pages/history.tsx";
import { HomePage } from "./pages/home.tsx";
import { Homes } from "./pages/homes.tsx";
import { MoveOut } from "./pages/move-out.tsx";
import { NotFound, NotFoundHere } from "./pages/not-found.tsx";
import { Overview } from "./pages/overview.tsx";
import { People } from "./pages/people.tsx";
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
          { path: "*", element: <NotFoundHere /> },
        ],
      },
      { path: "*", element: <NotFound /> },
    ],
  },
]);
