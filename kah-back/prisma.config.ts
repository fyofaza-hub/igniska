import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';
import { closeSync, mkdirSync, openSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const url = env('DATABASE_URL');
if (!url.startsWith('file:')) throw new Error('DATABASE_URL must be a SQLite file URL');
// The Windows schema engine cannot open a database file that does not exist yet.
const dbPath = resolve(url.slice(5));
mkdirSync(dirname(dbPath), { recursive: true });
closeSync(openSync(dbPath, 'a'));

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { seed: 'tsx prisma/seed.ts' },
  datasource: { url },
});
