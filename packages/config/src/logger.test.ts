import { describe, expect, it } from 'vitest';
import { createLogger, parseEnv, workerEnvSchema } from './index';

describe('logger', () => {
  it('redacts secrets by key and by token shape', () => {
    const lines: string[] = [];
    const log = createLogger('debug', {}, (l) => lines.push(l));
    log.info(
      'calling https://api.telegram.org/bot123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/sendMessage',
      {
        password: 'hunter2',
        nested: { botToken: 'x', ok: 1 },
      },
    );
    const out = lines.join('\n');
    expect(out).not.toContain('hunter2');
    expect(out).not.toContain('AAAAAAAAAAAAAAAAAAAA');
    expect(JSON.parse(lines[0]!).nested.ok).toBe(1);
  });

  it('respects level', () => {
    const lines: string[] = [];
    createLogger('warn', {}, (l) => lines.push(l)).info('hidden');
    expect(lines).toHaveLength(0);
  });
});

describe('parseEnv', () => {
  it('lists problems without echoing values', () => {
    expect(() => parseEnv(workerEnvSchema, { DATABASE_URL: 'not-a-url-secretvalue' })).toThrow(
      /DATABASE_URL/,
    );
    try {
      parseEnv(workerEnvSchema, { DATABASE_URL: 'not-a-url-secretvalue' });
    } catch (e) {
      expect(String(e)).not.toContain('secretvalue');
    }
  });

  it('applies defaults', () => {
    const env = parseEnv(workerEnvSchema, { DATABASE_URL: 'postgresql://u:p@localhost:5432/db' });
    expect(env.WORKER_MODE).toBe('once');
    expect(env.ENABLE_TEST_PROVIDERS).toBe(false);
  });
});

describe('parseEnv empty values', () => {
  it('treats KEY= as unset', () => {
    const env = parseEnv(workerEnvSchema, {
      DATABASE_URL: 'postgresql://u:p@localhost/db',
      TELEGRAM_CHAT_ID: '',
      WORKER_MODE: '',
    });
    expect(env.TELEGRAM_CHAT_ID).toBeUndefined();
    expect(env.WORKER_MODE).toBe('once');
  });
});
