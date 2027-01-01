import { brand } from "@vento-living/config/brand";
import { renderRouter, screen } from "expo-router/testing-library";

test("opens on a screen that uses our shared packages", async () => {
  await renderRouter("./src/app");

  expect(screen).toHavePathname("/");
  expect(screen.getByRole("header", { name: brand.displayName })).toBeTruthy();
  expect(screen.getByText("+2348031234567")).toBeTruthy();
});
