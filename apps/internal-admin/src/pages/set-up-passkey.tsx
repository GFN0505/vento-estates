import { useMutation, useQuery } from "@tanstack/react-query";
import { brand } from "@vento-estates/config/brand";
import {
  AppShell,
  Button,
  ButtonLink,
  EmptyState,
  FormProblem,
  Loaded,
  Notice,
  Page,
  problemOf,
} from "@vento-estates/ui-web";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { canUsePasskeys, setUpPasskey, startSetUp } from "../passkey.ts";
import { paths } from "../paths.ts";

/**
 * The link's secret part comes after "#", so it never reaches a server's log. It is taken out of
 * the address bar at once and kept only in this page's memory.
 */
function useLinkToken(): string {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const [token, setToken] = useState(hash.slice(1));
  useEffect(() => {
    if (!hash) return;
    setToken(hash.slice(1));
    navigate(paths.setUpPasskey, { replace: true });
  }, [hash, navigate]);
  return token;
}

export function SetUpPasskey() {
  const token = useLinkToken();
  return (
    <AppShell brand={brand.displayName} context="Internal admin">
      <Page
        title="Set up your passkey"
        intro="A passkey lets you sign in with your fingerprint, face or screen lock. There's no password."
      >
        {!canUsePasskeys() ? (
          <Notice tone="warning" title="This browser can't use passkeys">
            Your link hasn't been used. Open it again in an up-to-date Chrome, Edge, Firefox or
            Safari, not inside another app.
          </Notice>
        ) : token ? (
          <SetUp key={token} token={token} />
        ) : (
          <EmptyState
            title="Open your link again"
            action={
              <ButtonLink look="secondary" to={paths.signIn}>
                Go to sign in
              </ButtonLink>
            }
          >
            This page needs the whole link an admin sent you. If you've already set up your passkey,
            sign in.
          </EmptyState>
        )}
      </Page>
    </AppShell>
  );
}

function SetUp({ token }: { token: string }) {
  const navigate = useNavigate();
  // Checks the link before asking for a fingerprint, and shows whose it is.
  const link = useQuery({
    queryKey: ["set-up", token],
    queryFn: async () => (await startSetUp(token)).fullName,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  });
  const save = useMutation({ mutationFn: () => setUpPasskey(token) });
  const isDead = [link.error, save.error].some(
    (error) => problemOf(error)?.code === "link_not_valid",
  );
  if (isDead) {
    return (
      <EmptyState
        title="This link doesn't work any more"
        action={<ButtonLink to={paths.signIn}>Go to sign in</ButtonLink>}
      >
        A link works once, for 24 hours. If you've already set up your passkey, sign in. If not, ask
        an admin for a new link.
      </EmptyState>
    );
  }
  return (
    <Loaded query={link}>
      {(fullName) => (
        <>
          <p>
            This link is for <strong>{fullName}</strong>. Set it up on a device that only you use.
          </p>
          {problemOf(save.error)?.code === "unreachable" ? (
            <Notice tone="danger">
              We lost the connection, so we can't tell if your passkey was saved. Check your
              internet, then try again. If your device says it already has one, go to{" "}
              <ButtonLink look="quiet" to={paths.signIn}>
                Sign in
              </ButtonLink>
            </Notice>
          ) : (
            <FormProblem error={save.error} />
          )}
          <div className="actions">
            <Button
              busy={save.isPending}
              busyLabel="Setting up…"
              onClick={() =>
                save.mutate(undefined, {
                  onSuccess: () =>
                    navigate(paths.signIn, {
                      replace: true,
                      state: { notice: "Your passkey is saved. Sign in with it now." },
                    }),
                })
              }
            >
              Set up passkey
            </Button>
          </div>
        </>
      )}
    </Loaded>
  );
}
