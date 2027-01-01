import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { brand } from "@vento-estates/config/brand";
import type { finishSetUpBody, finishStaffSignInBody } from "@vento-estates/contracts";
import { type Passkey, passkeyLimits } from "@vento-estates/db";
import type { z } from "zod";

// EdDSA, ES256 and RS256. The library also offers one that Node still marks experimental.
const supportedAlgorithmIDs = [-8, -7, -257];
const timeout = passkeyLimits.challengeMinutes * 60_000;

/** Makes and checks passkey messages. `origin` is the site's address; passkeys keep its host. */
export function passkeysFor(origin: string) {
  const rpID = new URL(origin).hostname;
  const expected = (challenge: string) => ({
    expectedChallenge: challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
  });

  return {
    setUpOptions: (member: { id: string; fullName: string }) =>
      generateRegistrationOptions({
        rpName: `${brand.displayName} staff`,
        rpID,
        // The same for a new link, so a device replaces its old passkey.
        userID: new TextEncoder().encode(member.id),
        userName: member.fullName,
        userDisplayName: member.fullName,
        timeout,
        attestationType: "none",
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        supportedAlgorithmIDs,
      }),

    /** Names no passkeys, so it says nothing about who our staff are. */
    signInOptions: () =>
      generateAuthenticationOptions({ rpID, userVerification: "required", timeout }),

    /** The new passkey, or null if anything about the answer is wrong. */
    async checkSetUp(
      answer: z.output<typeof finishSetUpBody>["answer"],
      challenge: string,
    ): Promise<Passkey | null> {
      const result = await verifyRegistrationResponse({
        response: answer,
        ...expected(challenge),
        supportedAlgorithmIDs,
      }).catch(() => null);
      if (!result?.verified) return null;
      const { id, publicKey, counter } = result.registrationInfo.credential;
      return { credentialId: id, publicKey: Buffer.from(publicKey), counter };
    },

    /** The passkey's new counter, or null if anything about the answer is wrong. */
    async checkSignIn(
      answer: z.output<typeof finishStaffSignInBody>["answer"],
      challenge: string,
      passkey: Passkey,
    ): Promise<number | null> {
      const result = await verifyAuthenticationResponse({
        response: answer,
        ...expected(challenge),
        credential: {
          id: passkey.credentialId,
          publicKey: new Uint8Array(passkey.publicKey),
          counter: passkey.counter,
        },
      }).catch(() => null);
      return result?.verified ? result.authenticationInfo.newCounter : null;
    },
  };
}
