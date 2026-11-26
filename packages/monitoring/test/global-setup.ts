import { execSync } from 'node:child_process';
import path from 'node:path';

/** Applies all migrations to the dedicated test database before integration tests run. */
export default function setup() {
  try {
    process.loadEnvFile(path.resolve(import.meta.dirname, '../../../.env'));
  } catch {
    /* CI provides env vars */
  }
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is required for integration tests (see .env.example)');
  if (url === process.env.DATABASE_URL) throw new Error('TEST_DATABASE_URL must differ from DATABASE_URL');
  execSync('pnpm exec prisma migrate deploy', {
    cwd: path.resolve(import.meta.dirname, '../../database'),
    env: { ...process.env, DIRECT_DATABASE_URL: url },
    stdio: 'pipe',
  });
}
