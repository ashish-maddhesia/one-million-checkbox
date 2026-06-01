import { z } from "zod";
const envSchema = z.object({
    NODE_ENV: z.string().default("development"),
    PORT: z.coerce.number().int().positive().default(4000),
    CLIENT_ORIGIN: z.string().url().default("http://localhost:5173"),
    REDIS_URL: z.string().default("redis://localhost:6379"),
    REDIS_BITMAP_KEY: z.string().default("checkboxes:v1"),
    REDIS_UPDATES_STREAM_KEY: z.string().default("checkboxes:updates:v1"),
    REDIS_UPDATES_MAXLEN: z.coerce.number().int().positive().default(10_000),
    BROADCAST_INTERVAL_MS: z.coerce.number().int().min(50).max(1000).default(75)
});
export const config = envSchema.parse(process.env);
export const CHECKBOX_COUNT = 1_000_000;
