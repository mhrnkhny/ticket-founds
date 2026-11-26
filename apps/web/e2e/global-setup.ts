import { execSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../..');

/** Fresh test database: migrate, wipe, then sync providers (including the fixture provider). */
export default function globalSetup() {
  const url = process.env.TEST_DATABASE_URL!;
  const env = { ...process.env, DATABASE_URL: url, DIRECT_DATABASE_URL: url, ENABLE_TEST_PROVIDERS: 'true' };
  const run = (cmd: string, cwd: string, input?: string) =>
    execSync(cmd, { cwd, env, input, stdio: ['pipe', 'pipe', 'inherit'] });
  run('pnpm exec prisma migrate deploy', path.join(root, 'packages/database'));
  run(
    'pnpm exec prisma db execute --stdin',
    path.join(root, 'packages/database'),
    `DO $$ DECLARE r record; BEGIN
       FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations'
       LOOP EXECUTE 'TRUNCATE TABLE "' || r.tablename || '" CASCADE'; END LOOP; END $$;`,
  );
  run('pnpm exec tsx src/seed.ts', path.join(root, 'workers/monitor'));
}
