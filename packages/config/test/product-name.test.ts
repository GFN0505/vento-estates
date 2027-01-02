import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { brand } from "../src/brand.ts";

// The public name is "Vento Living". Everything people read comes from the files below, so an old
// or short name in any of them fails here, with its file and line. Comments count too.

const gap = String.raw`(?:\s|&nbsp;|\{" "\}|<[^<>]*>)+`;
const wrongName = new RegExp(
  String.raw`\bVento\b(?!${gap}Living\b|${gap}Real${gap}Estate\b)`,
  // So "VENTO ESTATES" is caught. Code names such as vento_app have no word break after "vento".
  "gi",
);
/** Package names and web addresses, which people don't read as the product's name. */
const codeName = /@?vento-living\b/g;

function wrongNames(text: string): string[] {
  const seen = text.replace(codeName, (name) => " ".repeat(name.length));
  return [...seen.matchAll(wrongName)].map(({ index }) => {
    const line = text.slice(0, index).split("\n").length;
    return `${line}: ${text.split("\n")[line - 1]?.trim()}`;
  });
}

const root = resolve(import.meta.dirname, "../../..");
const files = globSync(
  [
    "{apps,packages}/**/*.{ts,tsx,js,css,html,svg,json,sql,md}",
    "docs/help/**/*.md",
    "CHANGELOG.md",
  ],
  {
    cwd: root,
    // Expo makes the last two.
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/test/**",
      "apps/*/android/**",
      "apps/*/ios/**",
    ],
  },
);

describe("the product name", () => {
  test("is Vento Living", () => {
    expect(brand.displayName).toBe("Vento Living");
  });

  test.each([
    "Welcome to Vento",
    "Vento Estates",
    "VENTO ESTATES",
    "Vento\n  Estates",
    "<b>Vento</b> Estates",
    "Your Vento code is 123456",
    "Vento's receipt",
    "Vento Real Estates",
  ])("%j is caught", (text) => {
    expect(wrongNames(text)).toHaveLength(1);
  });

  test.each([
    "Vento Living",
    "Vento Living Guard",
    "Vento\n  Living",
    "<span>Vento</span> <span>Living</span>",
    "Vento Real Estate",
    'import { brand } from "@vento-living/config/brand"',
    "vento_app",
  ])("%j is allowed", (text) => {
    expect(wrongNames(text)).toEqual([]);
  });

  test("is right in every file people read from", () => {
    for (const known of [
      "apps/api/src/sms.ts",
      "apps/estate-admin/index.html",
      "apps/internal-admin/src/pages/sign-in.tsx",
      "packages/ui-web/src/logo.tsx",
      "CHANGELOG.md",
    ]) {
      expect(files).toContain(known);
    }
    const wrong = files.flatMap((file) =>
      wrongNames(readFileSync(resolve(root, file), "utf8")).map((found) => `${file}:${found}`),
    );
    expect(wrong).toEqual([]);
  });

  test.each(["estate-admin", "internal-admin"])("is in the first title of %s", (site) => {
    const html = readFileSync(resolve(root, `apps/${site}/index.html`), "utf8");
    expect(html).toMatch(new RegExp(`<title>[^<]+ · ${brand.displayName}</title>`));
  });
});
