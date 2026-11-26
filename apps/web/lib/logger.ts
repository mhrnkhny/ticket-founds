import { type Logger, createLogger } from '@tm/config';

let cached: Logger | undefined;
export function logger(): Logger {
  cached ??= createLogger((process.env.LOG_LEVEL as 'info' | undefined) ?? 'info', { app: 'web' });
  return cached;
}
