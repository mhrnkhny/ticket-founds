import type { Logger } from '@tm/config';
import type { Db } from '@tm/database';
import { POSSIBLE_DUPLICATE_PREFIX } from './format';
import { type InlineButton, TelegramError, type TelegramClient } from './telegram';

export const OUTBOX = {
  maxAttempts: 8,
  /** How long a claimed (SENDING) row is owned by one dispatcher. */
  leaseMs: 2 * 60_000,
  /** Telegram allows ~1 message/second per chat. */
  spacingMs: 1100,
  batch: 25,
};

/** The chat to deliver to: dashboard setting first, then TELEGRAM_CHAT_ID. Resolved at send time. */
export async function resolveChatId(db: Db, envChatId: string | undefined): Promise<string | null> {
  const row = await db.appSetting.findUnique({ where: { key: 'telegram' } });
  const fromDb = (row?.value as { chatId?: string } | null)?.chatId;
  return fromDb || envChatId || null;
}

async function saveChatId(db: Db, chatId: string) {
  const value = { chatId };
  await db.appSetting.upsert({
    where: { key: 'telegram' },
    create: { key: 'telegram', value },
    update: { value },
  });
}

/**
 * Crash recovery. A row stuck in SENDING past its lease may or may not have reached Telegram (the process died
 * between Telegram accepting it and our UPDATE). We choose at-least-once: re-queue it, flagged as a possible
 * duplicate so the message says so. Missing a ticket alert is worse than a rare duplicate.
 */
export async function reconcileOutbox(db: Db, now: Date): Promise<number> {
  const r = await db.notification.updateMany({
    where: { deliveryStatus: 'SENDING', lockedUntil: { lt: now } },
    data: { deliveryStatus: 'PENDING', lockedUntil: null, possibleDuplicate: true, nextAttemptAt: now },
  });
  return r.count;
}

/** Atomically claims due PENDING rows (FOR UPDATE SKIP LOCKED) so concurrent dispatchers never double-send. */
async function claim(db: Db, now: Date, limit: number, ids?: string[]) {
  const leaseUntil = new Date(now.getTime() + OUTBOX.leaseMs);
  const onlyIds = ids?.length ? ids : null;
  return db.$queryRaw<
    {
      id: string;
      message: string;
      buttons: InlineButton[][] | null;
      possibleDuplicate: boolean;
      attempts: number;
    }[]
  >`
    UPDATE notifications n
       SET "deliveryStatus" = 'SENDING', "lockedUntil" = ${leaseUntil}, attempts = n.attempts + 1, "updatedAt" = ${now}
     WHERE n.id IN (
       SELECT id FROM notifications
        WHERE "deliveryStatus" = 'PENDING' AND "nextAttemptAt" <= ${now}
          AND (${onlyIds}::uuid[] IS NULL OR id = ANY(${onlyIds}::uuid[]))
        ORDER BY "createdAt"
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED)
    RETURNING n.id, n.message, n.buttons, n."possibleDuplicate", n.attempts`;
}

export interface DispatchResult {
  sent: number;
  failed: number;
  retried: number;
  skippedNoConfig: boolean;
}

export async function dispatchOutbox(
  deps: { db: Db; telegram: TelegramClient | null; envChatId?: string | undefined; log: Logger },
  opts: { now?: () => Date; ids?: string[]; sleep?: (ms: number) => Promise<void>; deadline?: number } = {},
): Promise<DispatchResult> {
  const now = opts.now ?? (() => new Date());
  const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const result: DispatchResult = { sent: 0, failed: 0, retried: 0, skippedNoConfig: false };
  let chatId = await resolveChatId(deps.db, deps.envChatId);
  if (!deps.telegram || !chatId) {
    // Leave rows PENDING: they are delivered once Telegram is configured (visible in the dashboard).
    result.skippedNoConfig = true;
    return result;
  }
  const rows = await claim(deps.db, now(), OUTBOX.batch, opts.ids);
  for (const [i, row] of rows.entries()) {
    if (opts.deadline && Date.now() > opts.deadline) {
      await deps.db.notification.update({
        where: { id: row.id },
        data: { deliveryStatus: 'PENDING', lockedUntil: null, attempts: { decrement: 1 } },
      });
      continue;
    }
    if (i > 0) await sleep(OUTBOX.spacingMs);
    try {
      const text = row.possibleDuplicate ? POSSIBLE_DUPLICATE_PREFIX + row.message : row.message;
      let sent: { messageId: number };
      try {
        sent = await deps.telegram.sendMessage(chatId, text, row.buttons);
      } catch (e) {
        // A group upgraded to a supergroup gets a new id: remember it and retry once.
        if (!(e instanceof TelegramError) || !e.migrateToChatId) throw e;
        chatId = e.migrateToChatId;
        await saveChatId(deps.db, chatId);
        deps.log.warn('telegram group migrated to a supergroup; chat id updated');
        sent = await deps.telegram.sendMessage(chatId, text, row.buttons);
      }
      const { messageId } = sent;
      await deps.db.notification.update({
        where: { id: row.id },
        data: {
          deliveryStatus: 'SENT',
          sentAt: now(),
          lockedUntil: null,
          chatId,
          telegramMessageId: String(messageId),
          failureReason: null,
        },
      });
      result.sent++;
    } catch (e) {
      const err = e instanceof TelegramError ? e : new TelegramError(String(e), 0, false);
      const giveUp = err.permanent || row.attempts >= OUTBOX.maxAttempts;
      const delay = err.retryAfterMs ?? Math.min(60 * 60_000, 30_000 * 2 ** (row.attempts - 1));
      await deps.db.notification.update({
        where: { id: row.id },
        data: {
          deliveryStatus: giveUp ? 'FAILED' : 'PENDING',
          lockedUntil: null,
          chatId,
          failureReason: `${err.status || 'network'}: ${err.message}`.slice(0, 500),
          nextAttemptAt: new Date(now().getTime() + delay),
        },
      });
      deps.log.warn('telegram delivery failed', { notificationId: row.id, status: err.status, giveUp });
      if (giveUp) result.failed++;
      else result.retried++;
      if (err.status === 429) break; // respect Telegram's flood control for the rest of this batch
    }
  }
  return result;
}

/** Manual recovery from the dashboard: put a FAILED notification back in the queue. */
export async function requeueNotification(db: Db, id: string, now = new Date()): Promise<boolean> {
  const r = await db.notification.updateMany({
    where: { id, deliveryStatus: { in: ['FAILED', 'CANCELLED'] } },
    data: { deliveryStatus: 'PENDING', nextAttemptAt: now, attempts: 0, failureReason: null },
  });
  return r.count === 1;
}
