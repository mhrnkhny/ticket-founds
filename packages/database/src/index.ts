import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

export * from './generated/prisma/client';
export type Db = PrismaClient;
/** The client type inside `$transaction(async (tx) => …)`. */
export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

export interface CreateDbOptions {
  url?: string | undefined;
  /** Pool size. Keep small on serverless (Vercel) and on Neon's pooled endpoint. */
  max?: number;
}

export function createDb({ url = process.env.DATABASE_URL, max = 5 }: CreateDbOptions = {}): Db {
  if (!url) throw new Error('DATABASE_URL is not set');
  const adapter = new PrismaPg({ connectionString: url, max, connectionTimeoutMillis: 10_000 });
  return new PrismaClient({ adapter });
}

/** Rows per table + database size, for the storage usage report. */
export async function storageReport(db: Db) {
  const tables = await db.$queryRaw<{ table: string; bytes: bigint; rows: bigint }[]>`
    SELECT c.relname AS "table", pg_total_relation_size(c.oid) AS bytes, c.reltuples::bigint AS rows
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = current_schema() AND c.relkind = 'r'
    ORDER BY bytes DESC`;
  const [db_] = await db.$queryRaw<{ bytes: bigint }[]>`SELECT pg_database_size(current_database()) AS bytes`;
  return {
    databaseBytes: Number(db_?.bytes ?? 0),
    tables: tables.map((t) => ({
      table: t.table,
      bytes: Number(t.bytes),
      approxRows: Math.max(0, Number(t.rows)),
    })),
  };
}
