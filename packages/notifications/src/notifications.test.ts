import { describe, expect, it } from 'vitest';
import { escapeHtml, formatAvailabilityMessage } from './format';
import { TelegramError, createTelegramClient } from './telegram';

const TOKEN = '123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const reply = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

describe('telegram client', () => {
  it('returns the message id on success and sends HTML parse mode', async () => {
    let sent: Record<string, unknown> = {};
    const fetchFn = (async (_url: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ ok: true, result: { message_id: 7 } }));
    }) as unknown as typeof fetch;
    const r = await createTelegramClient(TOKEN, { fetch: fetchFn }).sendMessage('42', '<b>x</b>');
    expect(r.messageId).toBe(7);
    expect(sent).toMatchObject({ chat_id: '42', parse_mode: 'HTML' });
  });
  it('classifies 429 as transient with retry_after, 400/403 as permanent', async () => {
    const e429 = await createTelegramClient(TOKEN, {
      fetch: reply(429, {
        ok: false,
        error_code: 429,
        description: 'Too Many Requests',
        parameters: { retry_after: 9 },
      }),
    })
      .sendMessage('1', 'x')
      .catch((e: unknown) => e);
    expect(e429).toMatchObject({ status: 429, permanent: false, retryAfterMs: 9000 });
    const e403 = await createTelegramClient(TOKEN, {
      fetch: reply(403, {
        ok: false,
        error_code: 403,
        description: 'Forbidden: bot was blocked by the user',
      }),
    })
      .sendMessage('1', 'x')
      .catch((e: unknown) => e);
    expect(e403).toMatchObject({ status: 403, permanent: true });
  });
  it('never leaks the token in network errors', async () => {
    const failing = (async () => {
      throw new TypeError(`fetch failed for https://api.telegram.org/bot${TOKEN}/sendMessage`);
    }) as typeof fetch;
    const err = (await createTelegramClient(TOKEN, { fetch: failing })
      .sendMessage('1', 'x')
      .catch((e: unknown) => e)) as TelegramError;
    expect(err).toBeInstanceOf(TelegramError);
    expect(err.message).not.toContain(TOKEN);
  });
});

describe('message formatting', () => {
  const base = {
    title: 'سفر <script>',
    transportType: 'TRAIN' as const,
    origin: 'tehran',
    destination: 'mashhad',
    date: '2026-12-08',
    leg: 'OUTBOUND' as const,
    passengers: { adults: 6, children: 0, infants: 0 },
    providerName: 'A & B',
    status: 'AVAILABLE' as const,
    bookingUrl: 'https://x.test/?a=1&b=2',
    observedAt: '2026-11-26T10:00:00.000Z',
    verified: true,
    isTestData: false,
  };
  it('escapes HTML everywhere user or provider text appears', () => {
    expect(escapeHtml('<a href="x">&</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
    const m = formatAvailabilityMessage({ ...base, options: [] });
    expect(m).toContain('سفر &lt;script&gt;');
    expect(m).toContain('A &amp; B');
    expect(m).toContain('href="https://x.test/?a=1&amp;b=2"');
  });
  it('shows price and departure only when the provider confirmed them', () => {
    const opt = {
      serviceNumber: '370',
      carrier: 'رجا',
      description: null,
      availableSeats: 6,
      seatsIsLowerBound: false,
    };
    const without = formatAvailabilityMessage({
      ...base,
      options: [{ ...opt, departureTime: null, price: null }],
    });
    expect(without).not.toContain('تومان');
    expect(without).not.toContain('حرکت');
    const withPrice = formatAvailabilityMessage({
      ...base,
      options: [{ ...opt, departureTime: '2026-12-08T04:15:00.000Z', price: { amount: 9_150_500 } }],
    });
    expect(withPrice).toContain('تومان');
    expect(withPrice).toContain('حرکت ۰۷:۴۵');
  });
  it('labels fixture data and stays under the Telegram length limit', () => {
    const many = Array.from({ length: 200 }, (_, i) => ({
      serviceNumber: String(i),
      carrier: 'x'.repeat(50),
      description: 'y'.repeat(120),
      departureTime: null,
      availableSeats: 9,
      seatsIsLowerBound: true,
      price: null,
    }));
    const m = formatAvailabilityMessage({ ...base, isTestData: true, options: many });
    expect(m).toContain('داده آزمایشی');
    expect(m.length).toBeLessThanOrEqual(4000);
  });
});
