import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from "@simplewebauthn/browser";
import type {
  FinishSetUpBody,
  FinishStaffSignInBody,
  MeAnswer,
  SetUpStarted,
  StaffSignInStarted,
  StartSetUpBody,
} from "@vento-estates/contracts";
import { ApiFailure, api } from "@vento-estates/ui-web";

export const canUsePasskeys = browserSupportsWebAuthn;

/** Says in plain words why the browser's own prompt gave no passkey. */
async function prompt<T>(ask: () => Promise<T>, words: { closed: string; failed: string }) {
  try {
    return await ask();
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    // Browsers don't say whether the person closed it, it ran out of time or nothing matched.
    const closed = name === "NotAllowedError" || name === "AbortError";
    throw new ApiFailure({
      code: "passkey_prompt",
      message: closed ? words.closed : words.failed,
    });
  }
}

export async function signInWithPasskey() {
  const { challengeId, options } = await api.post<StaffSignInStarted>("/auth/start");
  const answer = await prompt(() => startAuthentication({ optionsJSON: options }), {
    closed:
      "You're not signed in. The passkey prompt was closed or ran out of time, or this device has no passkey for this site. Try again.",
    failed: "This device couldn't use your passkey. Try again, or use the device you set it up on.",
  });
  const { me } = await api.post<MeAnswer>("/auth/finish", {
    challengeId,
    answer,
  } satisfies FinishStaffSignInBody);
  return me;
}

export const startSetUp = (token: string) =>
  api.post<SetUpStarted>("/auth/setup/start", { token } satisfies StartSetUpBody);

/** Asks for a new challenge each time, because one lasts 5 minutes and works once. */
export async function setUpPasskey(token: string) {
  const { challengeId, options } = await startSetUp(token);
  const answer = await prompt(() => startRegistration({ optionsJSON: options }), {
    closed:
      "No passkey was saved. The passkey prompt was closed or ran out of time. Your link still works, so try again.",
    failed:
      "This device couldn't save a passkey. Check that it has a screen lock, then try again, or open your link on another device.",
  });
  await api.post<void>("/auth/setup/finish", {
    token,
    challengeId,
    answer,
  } satisfies FinishSetUpBody);
}
