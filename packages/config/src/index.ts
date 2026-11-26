import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform((v) => v === 'true' || v === '1');

const logLevel = z.enum(['debug', 'info', 'warn', 'error']).default('info');

const shared = {
  DATABASE_URL: z.string().url('DATABASE_URL must be a postgres connection URL'),
  TELEGRAM_BOT_TOKEN: z
    .string()
    .regex(/^\d+:[\w-]{20,}$/, 'TELEGRAM_BOT_TOKEN has an invalid format')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  TELEGRAM_CHAT_ID: z.string().optional(),
  /** Override only for tests (a local mock of the Bot API). */
  TELEGRAM_API_BASE: z.string().url().default('https://api.telegram.org'),
  MONITOR_DEFAULT_INTERVAL: z.coerce.number().int().min(5).default(5),
  MONITOR_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  LOG_LEVEL: logLevel,
  /** Registers the clearly-labelled fixture provider. Only for automated tests; refused on Vercel production. */
  ENABLE_TEST_PROVIDERS: bool,
};

export const workerEnvSchema = z.object({
  ...shared,
  WORKER_MODE: z.enum(['once', 'continuous']).default('once'),
  WORKER_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(4),
  /** Hard deadline for one cycle. Keep below the GitHub job timeout. */
  WORKER_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(10_000)
    .default(8 * 60_000),
  WORKER_LOOP_INTERVAL_MS: z.coerce.number().int().min(10_000).default(60_000),
  WORKER_MAX_TARGETS_PER_RUN: z.coerce.number().int().min(1).max(2000).default(200),
  GITHUB_RUN_ID: z.string().optional(),
  GITHUB_EVENT_NAME: z.string().optional(),
});
export type WorkerEnv = z.infer<typeof workerEnvSchema>;

export const webEnvSchema = z
  .object({
    ...shared,
    AUTH_SECRET: z.string().min(32, 'AUTH_SECRET must be at least 32 characters'),
    NEXT_PUBLIC_APP_URL: z.string().url(),
    ADMIN_EMAIL: z.string().email().optional(),
    ADMIN_BOOTSTRAP_SECRET: z.string().min(16).optional(),
    VERCEL_ENV: z.string().optional(),
  })
  .refine((e) => !(e.ENABLE_TEST_PROVIDERS && e.VERCEL_ENV === 'production'), {
    message: 'ENABLE_TEST_PROVIDERS must never be enabled in production',
    path: ['ENABLE_TEST_PROVIDERS'],
  });
export type WebEnv = z.infer<typeof webEnvSchema>;

export class EnvError extends Error {
  override readonly name = 'EnvError';
}

/** Validates env and throws one readable error listing every problem, without echoing values. */
export function parseEnv<T extends z.ZodType>(
  schema: T,
  source: Record<string, string | undefined>,
): z.infer<T> {
  // `KEY=` in an env file means "not set", not "set to an empty string".
  const res = schema.safeParse(Object.fromEntries(Object.entries(source).filter(([, v]) => v !== '')));
  if (!res.success) {
    const lines = res.error.issues.map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new EnvError(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  return res.data;
}

export * from './logger';
