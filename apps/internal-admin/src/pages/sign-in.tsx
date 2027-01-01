import { useMutation, useQueryClient } from "@tanstack/react-query";
import { brand } from "@vento-estates/config/brand";
import {
  AppShell,
  Button,
  FormProblem,
  Notice,
  Page,
  problemOf,
  usePassedNotice,
} from "@vento-estates/ui-web";
import { useNavigate } from "react-router";
import { keys } from "../data.ts";
import { canUsePasskeys, signInWithPasskey } from "../passkey.ts";
import { paths } from "../paths.ts";

export function SignIn() {
  const notice = usePassedNotice();
  const navigate = useNavigate();
  const client = useQueryClient();
  const { mutate, isPending, error } = useMutation({ mutationFn: signInWithPasskey });
  return (
    <AppShell brand={brand.displayName} context="Internal admin">
      <Page title="Sign in" intro="For our own staff. You sign in with the passkey you set up.">
        {notice && <Notice>{notice}</Notice>}
        {canUsePasskeys() ? (
          <>
            {problemOf(error)?.code === "unreachable" ? (
              <Notice tone="danger">
                We lost the connection, so you're not signed in here. Check your internet, then try
                again.
              </Notice>
            ) : (
              <FormProblem error={error} />
            )}
            <div className="actions">
              <Button
                busy={isPending}
                busyLabel="Signing in…"
                onClick={() =>
                  mutate(undefined, {
                    onSuccess: (me) => {
                      // Nothing seen by the last person on this device may show for the next one.
                      client.clear();
                      client.setQueryData(keys.me, me);
                      navigate(paths.estates, { replace: true });
                    },
                  })
                }
              >
                Sign in with passkey
              </Button>
            </div>
            <p className="quiet-text">
              Lost the device with your passkey? Ask an admin for a new link.
            </p>
          </>
        ) : (
          <Notice tone="warning" title="This browser can't use passkeys">
            Open this page in an up-to-date Chrome, Edge, Firefox or Safari.
          </Notice>
        )}
      </Page>
    </AppShell>
  );
}
