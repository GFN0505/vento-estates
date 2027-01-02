import { getNetworkStateAsync, useNetworkState } from "expo-network";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";

/** Only a clear "no" counts. A phone that can't tell may still get through. */
export const isOnline = () =>
  getNetworkStateAsync().then(
    ({ isConnected }) => isConnected !== false,
    () => true,
  );

export const useOnline = () => useNetworkState().isConnected !== false;

/** Runs when the person comes back to the app, and when the internet comes back. */
export function useOnReturn(onReturn: () => void) {
  const latest = useRef(onReturn);
  useEffect(() => {
    latest.current = onReturn;
  });
  useEffect(() => {
    const watching = AppState.addEventListener("change", (state) => {
      if (state === "active") latest.current();
    });
    return () => watching.remove();
  }, []);
  const online = useOnline();
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) latest.current();
    wasOnline.current = online;
  }, [online]);
}
