/**
 * Any app or web page can open our links, and no screen needs one yet. So a link starts the app
 * where it always starts, and does nothing when it is already open.
 */
export const redirectSystemPath = ({ initial }: { path: string; initial: boolean }) =>
  initial ? "/" : null;
