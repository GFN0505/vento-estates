import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { colours } from "../src/colours.ts";

const css = readFileSync(resolve(import.meta.dirname, "../../ui-web/src/styles.css"), "utf8");

/** React Native can't read "rgb(244 63 94 / 10%)", so the phone writes it the older way. */
const forPhones = (value: string) =>
  value.replace(
    /^rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)$/,
    (_, red, green, blue, percent) => `rgba(${red}, ${green}, ${blue}, ${Number(percent) / 100})`,
  );

/** What `--name` is in light and in dark. */
function inStyles(name: string): { light: string; dark: string } {
  const property = `--${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
  const value = new RegExp(`^  ${property}: (.+);$`, "m").exec(css)?.[1];
  if (!value) throw new Error(`styles.css has no ${property}`);
  const pair = /^light-dark\((.+?), (.+)\)$/.exec(value);
  return { light: forPhones(pair?.[1] ?? value), dark: forPhones(pair?.[2] ?? value) };
}

describe("the phone's colours", () => {
  test.each(Object.keys(colours.light) as (keyof typeof colours.light)[])(
    "%s is the same as on the web",
    (name) => {
      expect({ light: colours.light[name], dark: colours.dark[name] }).toEqual(inStyles(name));
    },
  );
});
