import { createHash, createHmac, randomBytes, randomInt } from "node:crypto";
import { companyCodeAlphabet, companyCodeLength } from "@vento-living/domain";

export const newLoginCode = () => String(randomInt(1_000_000)).padStart(6, "0");
/** Never changes once given out. See docs/decisions/0019. */
export const newCompanyCode = () =>
  Array.from({ length: companyCodeLength }, () =>
    companyCodeAlphabet.charAt(randomInt(companyCodeAlphabet.length)),
  ).join("");
export const newSessionToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest();

/** Short or guessable values are hashed with a secret, so a stolen database can't reveal them. */
export function keyedHasher(secret: string) {
  const hash = (purpose: string, value: string) =>
    createHmac("sha256", secret).update(`${purpose}\0${value}`).digest();
  return {
    phone: (phone: string) => hash("phone", phone),
    address: (address: string) => hash("address", address),
    /** Stands for a person when we count their wrong company codes. */
    companyCodeTries: (userId: string) => hash("company code tries", userId),
    /** Stands for a resident when we count how often they add someone. */
    householdTries: (userId: string) => hash("household tries", userId),
    /** The same, for changes to who can answer gate requests. */
    householdSwitches: (userId: string) => hash("household switches", userId),
    code: (phone: string, code: string) => hash("code", `${phone}\0${code}`),
  };
}
