import path from 'node:path';
import { defineConfig } from 'prisma/config';

// Prisma 7 no longer reads .env itself; load the repo-root .env when present (CI/Vercel inject real env vars).
try {
  process.loadEnvFile(path.resolve(import.meta.dirname, '../../.env'));
} catch {
  /* no .env file */
}

export default defineConfig({
  schema: '../../prisma/schema.prisma',
  migrations: { path: '../../prisma/migrations' },
  // Migrations need a direct (non-pooled) connection on Neon; fall back to DATABASE_URL locally.
  datasource: { url: process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL || '' },
});
