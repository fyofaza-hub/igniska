import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';

export const db = new PrismaClient({
  adapter: new PrismaBetterSqlite3({ url: process.env.DATABASE_URL ?? 'file:./dev.db' }),
});

/**
 * Configures SQLite for high-concurrency workloads (WAL mode + 5s busy timeout).
 */
export async function initDatabase(): Promise<void> {
  await db.$connect();
  await db.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
  await db.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
  await db.$queryRawUnsafe('PRAGMA synchronous = NORMAL;');
}

// Explicit public projection: never expose another player's sessionToken.
export const publicUserSelect = {
  id: true, name: true, tag: true, avatarColor: true, createdAt: true,
} as const;
