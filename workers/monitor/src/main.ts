/**
 * Ticket Monitor worker.
 *   --mode=once        one monitoring cycle, then exit (GitHub Actions / cron / manual)
 *   --mode=continuous  loop forever on a developer machine or a future permanent host
 *   --mode=manual      --request=<id> [--provider=<slug>]: check one request now
 *   --mode=cleanup     force the retention cleanup
 * Exit code 1 only when the cycle itself failed (database down, every check failed), so GitHub shows it red.
 */
import { createLogger, parseEnv, workerEnvSchema } from '@tm/config';
import { createDb } from '@tm/database';
import { getAppSettings, runCleanup, runCycle, syncProviders, type RunOptions } from '@tm/monitoring';
import { createTelegramClient } from '@tm/notifications';
import { createRegistry } from '@tm/providers';
import { loadLocalEnv } from './env';

loadLocalEnv();
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const env = parseEnv(workerEnvSchema, process.env);
const mode = arg('mode') ?? env.WORKER_MODE;
const inGithub = process.env.GITHUB_ACTIONS === 'true';
const log = createLogger(env.LOG_LEVEL, { app: 'worker', mode });

const db = createDb({ url: env.DATABASE_URL, max: env.WORKER_MAX_CONCURRENCY + 2 });
const registry = createRegistry({ includeTestProviders: env.ENABLE_TEST_PROVIDERS });
const telegram = env.TELEGRAM_BOT_TOKEN
  ? createTelegramClient(env.TELEGRAM_BOT_TOKEN, { baseUrl: env.TELEGRAM_API_BASE })
  : null;
const deps = { db, registry, log, telegram, envChatId: env.TELEGRAM_CHAT_ID };

// Graceful shutdown: first signal stops claiming new work and lets in-flight checks finish/abort cleanly
// (their leases are released and the run is recorded as INTERRUPTED); a second signal exits immediately.
const shutdown = new AbortController();
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    if (shutdown.signal.aborted) process.exit(130);
    log.warn('shutdown requested', { signal: sig });
    shutdown.abort();
  });
}

const baseOptions: Omit<RunOptions, 'trigger'> = {
  maxConcurrency: env.WORKER_MAX_CONCURRENCY,
  maxRetries: env.MONITOR_MAX_RETRIES,
  cycleTimeoutMs: env.WORKER_TIMEOUT_MS,
  maxTargets: env.WORKER_MAX_TARGETS_PER_RUN,
  signal: shutdown.signal,
};

function annotate(level: 'warning' | 'error', msg: string) {
  if (inGithub) console.log(`::${level}::${msg}`);
}

async function main(): Promise<number> {
  const synced = await syncProviders(db, registry);
  if (synced) log.info('provider registry synced', { writes: synced });

  if (mode === 'cleanup') {
    await runCleanup(db, await getAppSettings(db), new Date(), log, true);
    return 0;
  }

  if (mode === 'manual') {
    const requestId = arg('request');
    if (!requestId) throw new Error('--request=<id> is required in manual mode');
    const providerSlug = arg('provider');
    const provider = providerSlug ? await db.provider.findUnique({ where: { slug: providerSlug } }) : null;
    if (providerSlug && !provider) throw new Error(`unknown provider ${providerSlug}`);
    const s = await runCycle(deps, {
      ...baseOptions,
      trigger: 'LOCAL_ONCE',
      only: { requestId, providerId: provider?.id },
    });
    return s.status === 'FAILED' ? 1 : 0;
  }

  if (mode === 'continuous') {
    while (!shutdown.signal.aborted) {
      const s = await runCycle(deps, { ...baseOptions, trigger: 'CONTINUOUS', runCleanup: true });
      if (s.status === 'FAILED') log.error('cycle failed; continuing', { runId: s.runId });
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, env.WORKER_LOOP_INTERVAL_MS);
        shutdown.signal.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true });
      });
    }
    return 0;
  }

  const trigger =
    process.env.WORKER_SCHEDULED === 'true' || env.GITHUB_EVENT_NAME === 'schedule'
      ? 'SCHEDULED'
      : env.GITHUB_EVENT_NAME === 'workflow_dispatch'
        ? 'WORKFLOW_DISPATCH'
        : 'LOCAL_ONCE';
  const s = await runCycle(deps, {
    ...baseOptions,
    trigger,
    githubRunId: env.GITHUB_RUN_ID,
    scheduleCron: process.env.SCHEDULE_CRON || undefined,
    runCleanup: true,
  });
  if (s.status === 'PARTIAL')
    annotate('warning', `${s.failedChecks} provider check(s) failed (run ${s.runId})`);
  if (s.status === 'TIMED_OUT')
    annotate('warning', `cycle hit its deadline; ${s.skippedChecks} check(s) deferred`);
  if (s.status === 'FAILED') annotate('error', `worker cycle failed (run ${s.runId})`);
  return s.status === 'FAILED' ? 1 : 0;
}

main()
  .then((code) => (process.exitCode = code))
  .catch((e: unknown) => {
    log.error('worker crashed', { error: e });
    annotate('error', `worker crashed: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
