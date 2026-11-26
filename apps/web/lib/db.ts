import { type Db, createDb } from '@tm/database';
import { env } from './env';

// One client per server instance (and across dev hot reloads). Small pool: Neon's pooler does the multiplexing.
const g = globalThis as unknown as { __tmDb?: Db };

export function db(): Db {
  g.__tmDb ??= createDb({ url: env().DATABASE_URL, max: 3 });
  return g.__tmDb;
}
