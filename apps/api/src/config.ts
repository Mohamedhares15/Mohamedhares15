import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z
    .string()
    .default("postgres://eui:eui@localhost:5432/eui_app"),
  JWT_SECRET: z.string().min(1).default("dev-only-secret-change-me"),
  ALLOWED_EMAIL_DOMAIN: z.string().min(1).default("eui.edu.eg"),
  STORAGE_DIR: z.string().min(1).default("./data/uploads"),
  // Optional SMTP relay, e.g. smtp://user:pass@mail.eui.edu.eg:587
  SMTP_URL: z.string().optional(),
  EMAIL_FROM: z.string().default("EUI App <no-reply@eui.edu.eg>"),
  API_PORT: z.coerce.number().int().default(3001),
  API_HOST: z.string().default("0.0.0.0"),
  NODE_ENV: z.string().default("development"),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const config = envSchema.parse(env);
  if (config.NODE_ENV === "production" && config.JWT_SECRET === "dev-only-secret-change-me") {
    throw new Error("JWT_SECRET must be set explicitly in production");
  }
  return config;
}
