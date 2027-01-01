import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";

// A small passkey device in software, so the server's real checks run without a browser.

const sha256 = (data: Buffer) => createHash("sha256").update(data).digest();
const number = (value: number, bytes: number) => {
  const buffer = Buffer.alloc(bytes);
  buffer.writeUIntBE(value, 0, bytes);
  return buffer;
};

// CBOR, for the few kinds of value a passkey uses.
const cborBytes = (data: Buffer) => Buffer.concat([Buffer.from([0x58, data.length]), data]);
const cborText = (text: string) =>
  Buffer.concat([Buffer.from([0x60 + text.length]), Buffer.from(text)]);

const userPresent = 0x01;
const userVerified = 0x04;
const newCredential = 0x40;

export type Faults = {
  origin?: string;
  host?: string;
  challenge?: string;
  /** The person touched the device but didn't unlock it. */
  notVerified?: boolean;
  /** Signs with a key the server has never seen. */
  otherKey?: boolean;
};

export function newDevice(siteOrigin: string) {
  const makeKey = () => generateKeyPairSync("ec", { namedCurve: "P-256" });
  const key = makeKey();
  const jwk = key.publicKey.export({ format: "jwk" });
  const credentialId = randomBytes(32);
  const id = credentialId.toString("base64url");
  let counter = 0;

  const clientData = (type: string, challenge: string, faults: Faults) =>
    Buffer.from(
      JSON.stringify({
        type,
        challenge: faults.challenge ?? challenge,
        origin: faults.origin ?? siteOrigin,
        crossOrigin: false,
      }),
    );
  const authData = (flags: number, faults: Faults, rest = Buffer.alloc(0)) => {
    const host = faults.host ?? new URL(siteOrigin).hostname;
    const all = flags | userPresent | (faults.notVerified ? 0 : userVerified);
    return Buffer.concat([
      sha256(Buffer.from(host)),
      Buffer.from([all]),
      number(counter++, 4),
      rest,
    ]);
  };
  const shared = { id, rawId: id, type: "public-key" as const, clientExtensionResults: {} };

  return {
    id,
    /** Answers `startRegistration`. */
    create({ challenge }: { challenge: string }, faults: Faults = {}) {
      const publicKey = Buffer.concat([
        // An ES256 key on P-256.
        Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21]),
        cborBytes(Buffer.from(jwk.x ?? "", "base64url")),
        Buffer.from([0x22]),
        cborBytes(Buffer.from(jwk.y ?? "", "base64url")),
      ]);
      const credential = Buffer.concat([Buffer.alloc(16), number(32, 2), credentialId, publicKey]);
      const attestation = Buffer.concat([
        Buffer.from([0xa3]),
        cborText("fmt"),
        cborText("none"),
        cborText("attStmt"),
        Buffer.from([0xa0]),
        cborText("authData"),
        cborBytes(authData(newCredential, faults, credential)),
      ]);
      return {
        ...shared,
        response: {
          clientDataJSON: clientData("webauthn.create", challenge, faults).toString("base64url"),
          attestationObject: attestation.toString("base64url"),
          transports: ["internal"],
        },
      };
    },
    /** Answers `startAuthentication`. */
    get({ challenge }: { challenge: string }, faults: Faults = {}) {
      const data = authData(0, faults);
      const client = clientData("webauthn.get", challenge, faults);
      const signer = faults.otherKey ? makeKey() : key;
      const signature = sign("sha256", Buffer.concat([data, sha256(client)]), signer.privateKey);
      return {
        ...shared,
        response: {
          clientDataJSON: client.toString("base64url"),
          authenticatorData: data.toString("base64url"),
          signature: signature.toString("base64url"),
        },
      };
    },
  };
}
export type Device = ReturnType<typeof newDevice>;
