/** Minimal Telegram Bot API client (sendMessage + getMe). No SDK needed. */

export class TelegramError extends Error {
  override readonly name = 'TelegramError';
  constructor(
    message: string,
    readonly status: number,
    /** Permanent errors (bad token, bot blocked, chat not found, bad markup) must not be retried. */
    readonly permanent: boolean,
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

export interface TelegramClient {
  getMe(): Promise<{ id: number; username: string }>;
  sendMessage(chatId: string, html: string): Promise<{ messageId: number }>;
}

interface TgResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
  parameters?: { retry_after?: number };
}

export function createTelegramClient(
  token: string,
  opts: { fetch?: typeof fetch; timeoutMs?: number; baseUrl?: string } = {},
): TelegramClient {
  const { fetch: fetchFn = fetch, timeoutMs = 15_000, baseUrl = 'https://api.telegram.org' } = opts;
  const call = async <T>(method: string, body?: Record<string, unknown>): Promise<T> => {
    let res: Response;
    try {
      res = await fetchFn(`${baseUrl}/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body ?? {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      // Never include the URL (it contains the token) in the error.
      throw new TelegramError(
        `network error calling Telegram: ${e instanceof Error ? e.name : 'unknown'}`,
        0,
        false,
      );
    }
    const data = (await res
      .json()
      .catch(() => ({ ok: false, description: 'invalid JSON from Telegram' }))) as TgResponse<T>;
    if (data.ok && data.result !== undefined) return data.result;
    const status = data.error_code ?? res.status;
    const retryAfterMs = data.parameters?.retry_after ? data.parameters.retry_after * 1000 : undefined;
    const permanent = status === 400 || status === 401 || status === 403 || status === 404;
    throw new TelegramError(data.description ?? `Telegram HTTP ${status}`, status, permanent, retryAfterMs);
  };
  return {
    getMe: () => call<{ id: number; username: string }>('getMe'),
    async sendMessage(chatId, html) {
      const r = await call<{ message_id: number }>('sendMessage', {
        chat_id: chatId,
        text: html,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
      });
      return { messageId: r.message_id };
    },
  };
}
