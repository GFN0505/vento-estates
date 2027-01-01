import { z } from "zod";

const list = z
  .string()
  .transform((value) =>
    value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.url()).min(1));

const nodeEnv = z.enum(["development", "test", "production"]);
const port = z.coerce.number().int().positive();
const host = z.string().default("127.0.0.1");
const proxyCount = z.coerce.number().int().min(0).optional();

type ProxySettings = { NODE_ENV: string; TRUSTED_PROXY_COUNT?: number | undefined };
const proxyCountIsSet = (env: ProxySettings) =>
  env.NODE_ENV !== "production" || env.TRUSTED_PROXY_COUNT !== undefined;
const proxyCountMissing = {
  path: ["TRUSTED_PROXY_COUNT"],
  message: "must be set in production, or sign-in limits would treat everyone as one person",
};

const apiEnvSchema = z
  .object({
    NODE_ENV: nodeEnv,
    PORT: port.default(8787),
    DATABASE_URL: z.string().min(1),
    AUTH_SECRET: z.string().min(32, "must be at least 32 characters"),
    WEB_ORIGINS: list,
    HOST: host,
    TRUSTED_PROXY_COUNT: proxyCount,
    SMS_SENDER: z.enum(["console"]),
  })
  .refine((env) => !(env.NODE_ENV === "production" && env.SMS_SENDER === "console"), {
    path: ["SMS_SENDER"],
    message: "console prints sign-in codes and is not allowed in production",
  })
  .refine(proxyCountIsSet, proxyCountMissing)
  .transform((env) => ({ ...env, TRUSTED_PROXY_COUNT: env.TRUSTED_PROXY_COUNT ?? 0 }));

const staffEnvSchema = z
  .object({
    NODE_ENV: nodeEnv,
    STAFF_PORT: port.default(8788),
    PLATFORM_DATABASE_URL: z.string().min(1),
    /** The address of the internal admin site. Passkeys are tied to its host name. */
    STAFF_ORIGIN: z
      .url()
      .refine((value) => URL.parse(value)?.origin === value, "must be only https:// and a host")
      .optional(),
    HOST: host,
    TRUSTED_PROXY_COUNT: proxyCount,
  })
  .refine((env) => env.NODE_ENV !== "production" || env.STAFF_ORIGIN?.startsWith("https://"), {
    path: ["STAFF_ORIGIN"],
    message: "must be set in production, and start with https://",
  })
  .refine(proxyCountIsSet, proxyCountMissing)
  .transform((env) => ({
    ...env,
    STAFF_ORIGIN: env.STAFF_ORIGIN ?? "http://localhost:5175",
    TRUSTED_PROXY_COUNT: env.TRUSTED_PROXY_COUNT ?? 0,
  }));

export type ApiEnv = z.infer<typeof apiEnvSchema>;
export type StaffEnv = z.infer<typeof staffEnvSchema>;

type Source = Record<string, string | undefined>;

/**
 * Reads settings once at startup. Error messages name the setting, never its value.
 * `notOurs` are database addresses this server must not hold in production. Locally, every
 * program reads the same file.
 */
function load<T extends z.ZodType>(schema: T, source: Source, notOurs: string[]): z.output<T> {
  const held = source.NODE_ENV === "production" ? notOurs.filter((name) => source[name]) : [];
  const result = schema.safeParse(source);
  if (result.success && held.length === 0) return result.data;
  const problems = [
    ...(result.error?.issues ?? []).map((i) => `  ${i.path.join(".")}: ${i.message}`),
    ...held.map((name) => `  ${name}: must not be given to this server in production`),
  ];
  throw new Error(`Settings are missing or wrong:\n${problems.join("\n")}`);
}

/** For the API that residents and estates use. */
export const loadApiEnv = (source: Source): ApiEnv =>
  load(apiEnvSchema, source, ["PLATFORM_DATABASE_URL", "MIGRATION_DATABASE_URL"]);

/** For the server our own staff use. */
export const loadStaffEnv = (source: Source): StaffEnv =>
  load(staffEnvSchema, source, ["DATABASE_URL", "MIGRATION_DATABASE_URL"]);
