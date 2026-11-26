/** Minimal Telegram Bot API client (sendMessage, getMe, getUpdates). No SDK needed. */

export class TelegramError extends Error {
  override readonly name = 'TelegramError';
  constructor(
    message: string,
    readonly status: number,
    /** Permanent errors (bad token, bot blocked, chat not found, bad markup) must not be retried. */
    readonly permanent: boolean,
    readonly retryAfterMs?: number,
    /** Set when a group was upgraded to a supergroup: the chat now lives at this new id. */
    readonly migrateToChatId?: string,
  ) {
    super(message);
  }
}

// A type alias (not an interface) so it is assignable to Prisma's JSON input type.
export type InlineButton = { text: string; url: string };

export interface TelegramChat {
  id: string;
  title: string;
  type: 'private' | 'group' | 'supergroup' | 'channel';
}

export interface TelegramClient {
  getMe(): Promise<{ id: number; username: string }>;
  sendMessage(
    chatId: string,
    html: string,
    buttons?: InlineButton[][] | null,
  ): Promise<{ messageId: number }>;
  /** Chats the bot has seen recently (Telegram keeps updates ~24 h): groups it was added to, private chats, channels. */
  recentChats(): Promise<TelegramChat[]>;
}

interface TgResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
  parameters?: { retry_after?: number; migrate_to_chat_id?: number };
}

interface TgChat {
  id: number;
  type: TelegramChat['type'];
  title?: string;
  first_name?: string;
  last_name?: string;
  username?: string;
}
type TgUpdate = Partial<
  Record<'message' | 'channel_post' | 'my_chat_member' | 'edited_message', { chat?: TgChat }>
>;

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
    const migrate = data.parameters?.migrate_to_chat_id;
    const permanent = status === 400 || status === 401 || status === 403 || status === 404;
    throw new TelegramError(
      data.description ?? `Telegram HTTP ${status}`,
      status,
      permanent,
      retryAfterMs,
      migrate ? String(migrate) : undefined,
    );
  };
  return {
    getMe: () => call<{ id: number; username: string }>('getMe'),
    async sendMessage(chatId, html, buttons) {
      const r = await call<{ message_id: number }>('sendMessage', {
        chat_id: chatId,
        text: html,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        ...(buttons?.length ? { reply_markup: { inline_keyboard: buttons } } : {}),
      });
      return { messageId: r.message_id };
    },
    async recentChats() {
      const updates = await call<TgUpdate[]>('getUpdates', {
        limit: 100,
        allowed_updates: ['message', 'channel_post', 'my_chat_member'],
      });
      const chats = new Map<string, TelegramChat>();
      for (const u of updates) {
        const chat = (u.my_chat_member ?? u.message ?? u.channel_post ?? u.edited_message)?.chat;
        if (!chat) continue;
        const title =
          chat.title ??
          ([chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || String(chat.id));
        chats.set(String(chat.id), { id: String(chat.id), title, type: chat.type });
      }
      return [...chats.values()];
    },
  };
}
