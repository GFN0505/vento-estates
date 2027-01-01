import { resetTestDatabase } from "../src/testing.ts";

export const setup = () => resetTestDatabase("db");
