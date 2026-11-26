'use server';

import { randomUUID, timingSafeEqual } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { z } from 'zod';
import { db } from '@/lib/db';
import { env } from '@/lib/env';
import { logger } from '@/lib/logger';

const schema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(12, 'رمز عبور باید حداقل ۱۲ کاراکتر باشد').max(128),
  secret: z.string().min(1),
});

export type SetupState = { ok: boolean; error?: string };

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Creates the first administrator. Works only while the users table is empty, only with ADMIN_BOOTSTRAP_SECRET,
 * and (if ADMIN_EMAIL is set) only for that e-mail. A transaction-scoped advisory lock makes it race-free.
 */
export async function bootstrapAdmin(_prev: SetupState, form: FormData): Promise<SetupState> {
  const e = env();
  if (!e.ADMIN_BOOTSTRAP_SECRET)
    return { ok: false, error: 'ADMIN_BOOTSTRAP_SECRET تنظیم نشده است؛ راه‌اندازی غیرفعال است.' };
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'ورودی نامعتبر' };
  const { name, email, password, secret } = parsed.data;
  if (!safeEqual(secret, e.ADMIN_BOOTSTRAP_SECRET)) {
    await new Promise((r) => setTimeout(r, 1000)); // slow down guessing
    logger().warn('setup: wrong bootstrap secret');
    return { ok: false, error: 'کلید راه‌اندازی نادرست است.' };
  }
  if (e.ADMIN_EMAIL && e.ADMIN_EMAIL.toLowerCase() !== email)
    return { ok: false, error: 'این ایمیل مجاز نیست.' };

  const hash = await hashPassword(password);
  const created = await db().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ticket-monitor:bootstrap'))`;
    if ((await tx.user.count()) > 0) return false;
    const id = randomUUID();
    await tx.user.create({ data: { id, name, email, emailVerified: true, role: 'ADMIN' } });
    // Same shape better-auth uses for e-mail/password accounts.
    await tx.account.create({
      data: { id: randomUUID(), accountId: id, providerId: 'credential', userId: id, password: hash },
    });
    return true;
  });
  if (!created) return { ok: false, error: 'مدیر سیستم قبلاً ایجاد شده است.' };
  logger().info('setup: administrator created');
  return { ok: true };
}
