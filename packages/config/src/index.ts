import { z } from "zod";

/** What residents see. Change the product's display name here and nowhere else. */
export const brand = { displayName: "Vento" } as const;

const list = z
  .string()
  .transform((value) =>
    value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.url()).min(1));

const apiEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]),
    PORT: z.coerce.number().int().positive().default(8787),
    DATABASE_URL: z.string().min(1),
    AUTH_SECRET: z.string().min(32, "must be at least 32 characters"),
    WEB_ORIGINS: list,
    TRUSTED_PROXY_COUNT: z.coerce.number().int().min(0).default(0),
    SMS_SENDER: z.enum(["console"]),
  })
  .refine((env) => !(env.NODE_ENV === "production" && env.SMS_SENDER === "console"), {
    path: ["SMS_SENDER"],
    message: "console prints sign-in codes and is not allowed in production",
  });

export type ApiEnv = z.infer<typeof apiEnvSchema>;

/** Reads settings once at startup. Error messages name the setting, never its value. */
export function loadApiEnv(source: Record<string, string | undefined>): ApiEnv {
  const result = apiEnvSchema.safeParse(source);
  if (result.success) return result.data;
  const problems = result.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
  throw new Error(`Settings are missing or wrong:\n${problems.join("\n")}`);
}
