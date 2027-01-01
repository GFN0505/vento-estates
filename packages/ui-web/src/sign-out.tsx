import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { api, messageOf } from "./api.ts";
import { Button } from "./button.tsx";
import { ConfirmDialog } from "./confirm-dialog.tsx";

export function SignOut() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const { mutate, isPending, error, reset } = useMutation({
    mutationFn: () => api.post<void>("/auth/sign-out"),
    onSuccess: async () => {
      await navigate("/sign-in", { replace: true });
      client.clear();
    },
  });
  const message = messageOf(error);
  return (
    <>
      <Button look="quiet" busy={isPending} busyLabel="Signing out…" onClick={() => mutate()}>
        Sign out
      </Button>
      {message && (
        <ConfirmDialog
          title="You may still be signed in"
          look="primary"
          confirmLabel="Try again"
          busy={isPending}
          onConfirm={() => mutate()}
          onClose={reset}
        >
          <p>We couldn't sign you out. Check your internet, then try again.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
