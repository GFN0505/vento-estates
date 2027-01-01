import { tidyText } from "./text.ts";

/** 32 characters that are hard to confuse: no 0, 1, I or O. */
export const companyCodeAlphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const companyCodeLength = 8;

const wholeCode = new RegExp(`^[${companyCodeAlphabet}]{${companyCodeLength}}$`);

/**
 * Turns what a person types into the form we save, such as ABCDEFGH. Capitals, spaces and
 * hyphens don't matter. Returns null when it can't be a company code.
 */
export function normaliseCompanyCode(input: string): string | null {
  const compact = tidyText(input)
    .replace(/[\s\p{Dash_Punctuation}]/gu, "")
    .toUpperCase();
  return wholeCode.test(compact) ? compact : null;
}

/** A saved code the way people read it: ABCD-EFGH. */
export const showCompanyCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;
