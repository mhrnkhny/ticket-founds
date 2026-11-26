import {
  AVAILABILITY_LABELS,
  type AvailabilityStatus,
  type PassengerConfiguration,
  TRANSPORT_LABELS,
  type TransportType,
  cityName,
  formatFaDate,
  formatFaDateLong,
  formatToman,
  requiredSeats,
  tehranDate,
  tehranTime,
  toFaDigits,
} from '@tm/contracts';
import type { InlineButton } from './telegram';

export function escapeHtml(s: string): string {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

/** Telegram rejects messages above 4096 characters. */
const MAX_LEN = 4000;
const clip = (s: string) => (s.length > MAX_LEN ? `${s.slice(0, MAX_LEN - 1)}…` : s);

export interface AvailabilityMessageInput {
  /** Shown only when the user gave the request their own title. */
  customTitle: string | null;
  transportType: TransportType;
  origin: string;
  destination: string;
  /** "YYYY-MM-DD" of this leg. */
  date: string;
  leg: 'OUTBOUND' | 'RETURN';
  passengers: PassengerConfiguration;
  providerName: string;
  status: AvailabilityStatus;
  options: {
    serviceNumber: string | null;
    carrier: string | null;
    description: string | null;
    departureTime: string | null;
    availableSeats: number | null;
    seatsIsLowerBound: boolean;
    price: { amount: number } | null;
    isCompartment?: boolean | null;
  }[];
  observedAt: string;
  verified: boolean;
  isTestData: boolean;
}

const fa = (n: number) => n.toLocaleString('fa-IR');
/** First-strong isolate: keeps Latin fragments (airline codes, names) from scrambling the RTL line. */
const isolate = (s: string) => (/[A-Za-z]/.test(s) ? `\u2068${s}\u2069` : s);
/** Provider text, cleaned for display: Persian digits, single spaces, HTML-escaped, bidi-isolated. */
const text = (s: string) => isolate(escapeHtml(toFaDigits(s.replace(/\s+/g, ' ').trim())));

const ICON: Record<TransportType, string> = { TRAIN: '🚆', FLIGHT: '✈️', BUS: '🚌' };
const SERVICE: Record<TransportType, string> = { TRAIN: 'قطار', FLIGHT: 'پرواز', BUS: '' };

function optionLines(t: TransportType, o: AvailabilityMessageInput['options'][number]): string[] {
  const head = [
    SERVICE[t] && o.serviceNumber ? `${SERVICE[t]} ${text(o.serviceNumber)}` : null,
    o.carrier ? text(o.carrier) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  // Only facts the provider confirmed are shown.
  const facts = [
    o.departureTime ? `⏰ ${toFaDigits(tehranTime(new Date(o.departureTime)))}` : null,
    o.availableSeats !== null ? `💺 ${fa(o.availableSeats)}${o.seatsIsLowerBound ? '+' : ''} صندلی` : null,
    o.price ? `💰 ${formatToman(o.price.amount)}` : null,
  ].filter(Boolean);
  const wagon = o.isCompartment === true ? 'کوپه‌ای' : o.isCompartment === false ? 'سالنی' : null;
  const detail = [wagon, o.description ? text(o.description.slice(0, 80)) : null].filter(Boolean).join(' · ');
  return [
    `${ICON[t]} <b>${head || 'گزینه'}</b>`,
    ...(facts.length ? [facts.join('  ·  ')] : []),
    ...(detail ? [`<i>${detail}</i>`] : []),
  ];
}

export function formatAvailabilityMessage(m: AvailabilityMessageInput): string {
  const full = m.status === 'AVAILABLE';
  const seats = requiredSeats(m.passengers);
  const lines: string[] = [];
  if (m.isTestData) lines.push('🧪 <b>داده آزمایشی — بلیط واقعی نیست</b>', '');
  lines.push(full ? '🎫 <b>ظرفیت پیدا شد</b>' : '🟡 <b>ظرفیت ناقص</b>');
  lines.push(
    `<b>${TRANSPORT_LABELS[m.transportType]} ${escapeHtml(cityName(m.origin))} ← ${escapeHtml(cityName(m.destination))}</b>${m.leg === 'RETURN' ? ' (برگشت)' : ''}`,
  );
  if (m.customTitle) lines.push(`📌 ${text(m.customTitle)}`);
  lines.push('');
  lines.push(`📅 ${formatFaDateLong(m.date)}`);
  lines.push(
    `👥 ${fa(seats)} مسافر${m.passengers.infants ? ` + ${fa(m.passengers.infants)} نوزاد` : ''}  ·  🏢 ${escapeHtml(m.providerName)}`,
  );
  if (!full) {
    const best = Math.max(0, ...m.options.map((o) => o.availableSeats ?? 0));
    lines.push(`⚠️ فقط ${fa(best)} صندلی از ${fa(seats)} صندلی موردنیاز`);
  }
  for (const o of m.options.slice(0, 4)) lines.push('', ...optionLines(m.transportType, o));
  if (m.options.length > 4) lines.push('', `➕ و ${fa(m.options.length - 4)} گزینه‌ی دیگر`);
  lines.push('');
  const at = toFaDigits(tehranTime(new Date(m.observedAt)));
  lines.push(m.verified ? `✅ در بررسی دوم تأیید شد — ساعت ${at}` : `🕐 بررسی‌شده در ساعت ${at}`);
  lines.push('ℹ️ موجودی تا لحظه‌ی پرداخت ممکن است تغییر کند.');
  return clip(lines.join('\n'));
}

/** One "buy" button per message; Telegram buttons are more reliable to tap than inline links in RTL text. */
export function availabilityButtons(providerName: string, url: string | null): InlineButton[][] | null {
  if (!url || !/^https?:\/\//.test(url)) return null;
  return [[{ text: `🛒 خرید از ${providerName}`, url }]];
}

/** "سه‌شنبه ۱۷ آذر ۱۴۰۵، ساعت ۱۷:۳۳" for an instant. */
function faMoment(at: Date | string): string {
  const d = typeof at === 'string' ? new Date(at) : at;
  return `${formatFaDateLong(tehranDate(d))}، ساعت ${toFaDigits(tehranTime(d))}`;
}

export function formatProviderErrorMessage(i: {
  title: string;
  providerName: string;
  failures: number;
  errorCode: string;
  errorMessage: string;
}): string {
  return clip(
    [
      '⚠️ <b>خطای ارائه‌دهنده</b>',
      '',
      `📌 ${text(i.title)}`,
      `🏢 ${escapeHtml(i.providerName)}  ·  ${fa(i.failures)} خطای پیاپی`,
      `🔧 <code>${escapeHtml(i.errorCode)}</code>`,
      '',
      'این به معنای تمام شدن بلیط نیست؛ بررسی‌ها با فاصله‌ی بیشتر ادامه پیدا می‌کنند.',
    ].join('\n'),
  );
}

export function formatWorkerHealthMessage(i: { gapMinutes: number; lastRunAt: string | null }): string {
  return clip(
    [
      '🩺 <b>وضعیت ورکر</b>',
      '',
      `اجرای زمان‌بندی‌شده پس از ${fa(i.gapMinutes)} دقیقه وقفه از سر گرفته شد.`,
      i.lastRunAt ? `آخرین اجرای قبلی: ${faMoment(i.lastRunAt)}` : '',
      'بررسی‌های عقب‌افتاده در همین اجرا انجام می‌شوند.',
    ]
      .filter(Boolean)
      .join('\n'),
  );
}

export function formatTestMessage(at: Date): string {
  return `✅ <b>اتصال ربات تلگرام برقرار است</b>\nهشدارهای پایش بلیط به این گفتگو ارسال می‌شوند.\n🕐 ${faMoment(at)}`;
}

export interface DailySummaryInput {
  /** Tehran calendar date of the summary, "YYYY-MM-DD". */
  date: string;
  runs: number;
  lastRunAt: Date | null;
  checksOk: number;
  checksFailed: number;
  alertsSent: number;
  requests: {
    transportType: TransportType;
    origin: string;
    destination: string;
    departureDate: string;
    status: AvailabilityStatus | null;
    lastChangeAt: Date | null;
  }[];
  troubledProviders: { name: string; failures: number }[];
}

const STATUS_ICON: Record<AvailabilityStatus, string> = {
  AVAILABLE: '✅',
  PARTIAL: '🟡',
  SOLD_OUT: '⛔',
  NOT_OPENED: '⏳',
  UNKNOWN: '❔',
  PROVIDER_UNAVAILABLE: '⚠️',
  PROVIDER_ERROR: '⚠️',
};

/** "۵ آذر ۱۴۰۵، ساعت ۱۷:۳۳" */
function faShortMoment(d: Date): string {
  return `${formatFaDate(tehranDate(d))}، ساعت ${toFaDigits(tehranTime(d))}`;
}

/** Once-a-day "still alive" report, so a quiet bot is never mistaken for a broken one. */
export function formatDailySummary(i: DailySummaryInput): string {
  const lines = ['📊 <b>گزارش روزانه‌ی پایش بلیط</b>', `📅 ${formatFaDateLong(i.date)}`, ''];
  lines.push(
    `🤖 ${fa(i.runs)} اجرای ورکر در ۲۴ ساعت گذشته${i.lastRunAt ? ` · آخرین اجرا ساعت ${toFaDigits(tehranTime(i.lastRunAt))}` : ''}`,
  );
  lines.push(`🔎 ${fa(i.checksOk)} بررسی موفق${i.checksFailed ? ` · ${fa(i.checksFailed)} ناموفق` : ''}`);
  lines.push(`🔔 ${fa(i.alertsSent)} هشدار موجودی ارسال شد`);
  lines.push('', '📋 <b>درخواست‌های فعال</b>');
  if (!i.requests.length) lines.push('درخواست فعالی وجود ندارد.');
  for (const r of i.requests.slice(0, 10)) {
    lines.push(
      `• ${TRANSPORT_LABELS[r.transportType]} ${escapeHtml(cityName(r.origin))} ← ${escapeHtml(cityName(r.destination))} · ${formatFaDate(r.departureDate)}`,
    );
    const status = r.status
      ? `${STATUS_ICON[r.status]} ${AVAILABILITY_LABELS[r.status]}`
      : '⏱ هنوز بررسی نشده';
    lines.push(`   ${status}${r.lastChangeAt ? ` · آخرین تغییر: ${faShortMoment(r.lastChangeAt)}` : ''}`);
  }
  if (i.requests.length > 10) lines.push(`➕ و ${fa(i.requests.length - 10)} درخواست دیگر`);
  if (i.troubledProviders.length) {
    lines.push('', '⚠️ <b>ارائه‌دهندگان دارای خطا</b>');
    for (const p of i.troubledProviders) lines.push(`• ${escapeHtml(p.name)} · ${fa(p.failures)} خطای پیاپی`);
  }
  if (!i.alertsSent && i.requests.length) {
    lines.push('', 'ℹ️ هشداری نیامده چون وضعیت درخواست‌ها تغییری نکرده است؛ پایش ادامه دارد.');
  }
  return clip(lines.join('\n'));
}

export const POSSIBLE_DUPLICATE_PREFIX = '🔁 <i>(ممکن است این پیام تکراری باشد)</i>\n';
