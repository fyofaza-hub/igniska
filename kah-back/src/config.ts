import 'dotenv/config';
import { z } from 'zod';

const env = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().startsWith('file:'),
  CORS_ORIGINS: z.string().optional(),
  CORS_ORIGIN: z.string().optional(),
}).parse(process.env);

const rawOrigins =
  env.CORS_ORIGINS ??
  env.CORS_ORIGIN ??
  'http://localhost:3001,http://127.0.0.1:3001';

export const config = {
  port: env.PORT,
  origins: rawOrigins.split(',').map(s => z.url().parse(s.trim())),
};
