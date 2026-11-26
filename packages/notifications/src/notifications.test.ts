import { describe, expect, it } from 'vitest';
import {
  availabilityButtons,
  escapeHtml,
  formatAvailabilityMessage,
  formatDailySummary,
  formatTestMessage,
} from './format';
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
    customTitle: 'سفر <script>',
    transportType: 'TRAIN' as const,
    origin: 'tehran',
    destination: 'mashhad',
    date: '2026-12-08',
    leg: 'OUTBOUND' as const,
    passengers: { adults: 6, children: 0, infants: 0 },
    providerName: 'A & B',
    status: 'AVAILABLE' as const,
    observedAt: '2026-11-26T10:00:00.000Z',
    verified: true,
    isTestData: false,
  };
  const train = {
    serviceNumber: '370',
    carrier: 'رجا',
    description: '4 ستاره  سالنی پردیس',
    departureTime: '2026-12-08T04:15:00.000Z',
    availableSeats: 85,
    seatsIsLowerBound: false,
    price: { amount: 18_250_000 },
    isCompartment: false,
  };
  it('escapes HTML everywhere user or provider text appears', () => {
    expect(escapeHtml('<a href="x">&</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
    const m = formatAvailabilityMessage({ ...base, options: [] });
    expect(m).toContain('سفر &lt;script&gt;');
    expect(m).toContain('A &amp; B');
  });
  it('uses Persian digits and dates only: no Latin digits or ISO timestamps to scramble RTL', () => {
    const m = formatAvailabilityMessage({ ...base, options: [train] });
    expect(m).not.toMatch(/[0-9]/);
    expect(m).toContain('سه‌شنبه ۱۷ آذر ۱۴۰۵');
    expect(m).toContain('قطار ۳۷۰ · رجا');
    expect(m).toContain('⏰ ۰۷:۴۵');
    expect(m).toContain('سالنی · ۴ ستاره سالنی پردیس');
    expect(formatTestMessage(new Date('2026-11-26T14:03:00Z'))).not.toMatch(/[0-9]/);
  });
  it('shows price and departure only when the provider confirmed them', () => {
    const without = formatAvailabilityMessage({
      ...base,
      options: [{ ...train, departureTime: null, price: null }],
    });
    expect(without).not.toContain('تومان');
    expect(without).not.toContain('⏰');
    expect(formatAvailabilityMessage({ ...base, options: [train] })).toContain('تومان');
  });
  it('partial messages say how many of the requested seats exist', () => {
    const m = formatAvailabilityMessage({
      ...base,
      status: 'PARTIAL',
      options: [{ ...train, availableSeats: 4 }],
    });
    expect(m).toContain('ظرفیت ناقص');
    expect(m).toContain('فقط ۴ صندلی از ۶');
  });
  it('isolates Latin fragments so they cannot reorder the line', () => {
    const m = formatAvailabilityMessage({
      ...base,
      transportType: 'FLIGHT',
      options: [
        { ...train, serviceNumber: 'IR452', carrier: 'Iran Air', description: null, isCompartment: null },
      ],
    });
    expect(m).toContain('\u2068IR۴۵۲\u2069');
  });
  it('builds a buy button only for http(s) links', () => {
    expect(availabilityButtons('مستربلیط', 'https://mrbilit.com/x?a=1&b=2')).toEqual([
      [{ text: '🛒 خرید از مستربلیط', url: 'https://mrbilit.com/x?a=1&b=2' }],
    ]);
    expect(availabilityButtons('x', null)).toBeNull();
    expect(availabilityButtons('x', 'javascript:alert(1)')).toBeNull();
  });
  it('labels fixture data and stays under the Telegram length limit', () => {
    const many = Array.from({ length: 200 }, (_, i) => ({
      ...train,
      serviceNumber: String(i),
      carrier: 'x'.repeat(50),
      description: 'y'.repeat(120),
    }));
    const m = formatAvailabilityMessage({ ...base, isTestData: true, options: many });
    expect(m).toContain('داده آزمایشی');
    expect(m.length).toBeLessThanOrEqual(4000);
  });
});

describe('daily summary', () => {
  it('reads as Persian text and explains silence', () => {
    const m = formatDailySummary({
      date: '2026-11-26',
      runs: 96,
      lastRunAt: new Date('2026-11-26T17:18:00Z'),
      checksOk: 540,
      checksFailed: 3,
      alertsSent: 0,
      requests: [
        {
          transportType: 'TRAIN',
          origin: 'tehran',
          destination: 'mashhad',
          departureDate: '2026-12-08',
          status: 'AVAILABLE',
          lastChangeAt: new Date('2026-11-26T14:03:44Z'),
        },
      ],
      troubledProviders: [{ name: 'علی‌بابا', failures: 5 }],
    });
    expect(m).not.toMatch(/[0-9]/);
    expect(m).toContain('۹۶ اجرای ورکر');
    expect(m).toContain('آخرین اجرا ساعت ۲۰:۴۸');
    expect(m).toContain('✅ موجود');
    expect(m).toContain('آخرین تغییر: ۵ آذر ۱۴۰۵، ساعت ۱۷:۳۳');
    expect(m).toContain('علی‌بابا · ۵ خطای پیاپی');
    expect(m).toContain('وضعیت درخواست‌ها تغییری نکرده');
  });
});
