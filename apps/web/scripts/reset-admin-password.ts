/**
 * Resets the administrator's password (passwords are only stored as scrypt hashes and cannot be recovered).
 *
 *   ADMIN_NEW_PASSWORD=… pnpm admin:reset-password [email]
 *
 * ADMIN_NEW_PASSWORD is read from the environment or the repo-root .env and is never printed.
 * Uses RESET_DATABASE_URL if set (e.g. the Neon URL), otherwise DATABASE_URL.
 * Also signs the user out everywhere and clears login rate-limit buckets.
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { createDb } from '@tm/database';
import { hashPassword, verifyPassword } from 'better-auth/crypto';

try {
  process.loadEnvFile(path.resolve(import.meta.dirname, '../../../.env'));
} catch {
  /* env vars only */
}

function fail(msg: string): never {
  console.error(`✗ ${msg}`);
  process.exit(1);
}

const password = process.env.ADMIN_NEW_PASSWORD;
if (!password || password.length < 12 || password.length > 128) {
  fail('Set ADMIN_NEW_PASSWORD (12–128 characters) in the environment or the repo-root .env');
}
const url = process.env.RESET_DATABASE_URL || process.env.DATABASE_URL;
if (!url) fail('DATABASE_URL (or RESET_DATABASE_URL) is not set');

const db = createDb({ url, max: 1 });
try {
  const email = process.argv[2]?.toLowerCase();
  const users = await db.user.findMany({ where: email ? { email } : {}, select: { id: true, email: true } });
  if (users.length !== 1) {
    fail(
      email
        ? `no user with e-mail ${email}`
        : `expected exactly one user, found ${users.length}; pass the e-mail`,
    );
  }
  const user = users[0]!;
  const hash = await hashPassword(password);
  await db.$transaction(async (tx) => {
    const updated = await tx.account.updateMany({
      where: { userId: user.id, providerId: 'credential' },
      data: { password: hash },
    });
    if (!updated.count) {
      await tx.account.create({
        data: {
          id: randomUUID(),
          accountId: user.id,
          providerId: 'credential',
          userId: user.id,
          password: hash,
        },
      });
    }
    await tx.session.deleteMany({ where: { userId: user.id } });
    await tx.rateLimit.deleteMany({ where: { key: { contains: 'sign-in' } } });
  });

  // Self-check: the stored hash must verify with the new password the same way login does.
  const stored = await db.account.findFirst({ where: { userId: user.id, providerId: 'credential' } });
  if (!stored?.password || !(await verifyPassword({ hash: stored.password, password }))) {
    fail('password was written but does not verify — nothing should log in with it; investigate');
  }
  console.log(`✓ password reset for ${user.email}; all sessions signed out, login rate limit cleared`);
} finally {
  await db.$disconnect();
}
