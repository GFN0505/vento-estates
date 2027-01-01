import { createHash, createHmac, randomBytes, randomInt } from "node:crypto";

export const newLoginCode = () => String(randomInt(1_000_000)).padStart(6, "0");
export const newSessionToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest();

/** Short or guessable values are hashed with a secret, so a stolen database can't reveal them. */
export function keyedHasher(secret: string) {
  const hash = (purpose: string, value: string) =>
    createHmac("sha256", secret).update(`${purpose}\0${value}`).digest();
  return {
    phone: (phone: string) => hash("phone", phone),
    address: (address: string) => hash("address", address),
    code: (phone: string, code: string) => hash("code", `${phone}\0${code}`),
  };
}
