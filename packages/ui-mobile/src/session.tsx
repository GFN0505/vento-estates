import { createContext, type ReactNode, useContext, useEffect, useSyncExternalStore } from "react";
import type { SessionStore } from "./session-store.ts";

const SessionContext = createContext<SessionStore | undefined>(undefined);

export function SessionProvider({
  session,
  children,
}: {
  session: SessionStore;
  children: ReactNode;
}) {
  useEffect(() => void session.start(), [session]);
  return <SessionContext value={session}>{children}</SessionContext>;
}

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error("There is no SessionProvider");
  return { ...session, state: useSyncExternalStore(session.subscribe, session.get) };
}
