import {
  AVAILABILITY_LABELS,
  type AvailabilityStatus,
  type PassengerConfiguration,
  TRANSPORT_LABELS,
  type TransportType,
  cityName,
  formatFaDate,
  formatFaDateTime,
  formatToman,
  requiredSeats,
} from '@tm/contracts';

export function escapeHtml(s: string): string {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

/** Telegram rejects messages above 4096 characters. */
const MAX_LEN = 4000;
const clip = (s: string) => (s.length > MAX_LEN ? `${s.slice(0, MAX_LEN - 1)}…` : s);

export interface AvailabilityMessageInput {
  title: string;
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
  }[];
  bookingUrl: string | null;
  observedAt: string;
  verified: boolean;
  isTestData: boolean;
}

const fa = (n: number) => n.toLocaleString('fa-IR');

export function formatAvailabilityMessage(m: AvailabilityMessageInput): string {
  const full = m.status === 'AVAILABLE';
  const lines: string[] = [];
  if (m.isTestData) lines.push('⚠️ <b>داده آزمایشی — بلیط واقعی نیست</b>', '');
  lines.push(full ? '🎫 <b>Ticket Monitor — ظرفیت پیدا شد</b>' : '🟡 <b>Ticket Monitor — ظرفیت ناقص</b>', '');
  lines.push(`<b>${escapeHtml(m.title)}</b>`);
  lines.push(`نوع سفر: ${TRANSPORT_LABELS[m.transportType]}${m.leg === 'RETURN' ? ' (برگشت)' : ''}`);
  lines.push(`مسیر: ${escapeHtml(cityName(m.origin))} ← ${escapeHtml(cityName(m.destination))}`);
  lines.push(`تاریخ: ${formatFaDate(m.date)} (${m.date})`);
  lines.push('');
  lines.push(
    `مسافران درخواستی: ${fa(requiredSeats(m.passengers))}${m.passengers.infants ? ` + ${fa(m.passengers.infants)} نوزاد` : ''}`,
  );
  lines.push(`ارائه‌دهنده: ${escapeHtml(m.providerName)}`);
  lines.push(`وضعیت: ${AVAILABILITY_LABELS[m.status]}`);
  lines.push('');
  for (const o of m.options.slice(0, 5)) {
    const parts: string[] = [];
    const name = [o.carrier, o.serviceNumber].filter(Boolean).join(' ');
    if (name) parts.push(`<b>${escapeHtml(name)}</b>`);
    // Only facts the provider confirmed are shown.
    if (o.departureTime)
      parts.push(
        `حرکت ${formatFaDateTime(o.departureTime)
          .split(/[,،]\s*/)
          .pop()}`,
      );
    if (o.availableSeats !== null)
      parts.push(`${fa(o.availableSeats)}${o.seatsIsLowerBound ? '+' : ''} صندلی`);
    if (o.price) parts.push(formatToman(o.price.amount));
    lines.push(`• ${parts.join(' | ')}`);
    if (o.description) lines.push(`  <i>${escapeHtml(o.description.slice(0, 120))}</i>`);
  }
  if (m.options.length > 5) lines.push(`… و ${fa(m.options.length - 5)} گزینه دیگر`);
  lines.push('');
  if (m.bookingUrl)
    lines.push(`🔗 <a href="${escapeHtml(m.bookingUrl)}">باز کردن صفحه رزرو ارائه‌دهنده</a>`, '');
  lines.push(`زمان بررسی: ${formatFaDateTime(m.observedAt)} (${m.observedAt})`);
  if (m.verified) lines.push('✅ موجودی در بررسی دوم تأیید شد.');
  lines.push('', '⚠️ موجودی ممکن است تا زمان پرداخت تغییر کند.');
  return clip(lines.join('\n'));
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
      '⚠️ <b>Ticket Monitor — خطای ارائه‌دهنده</b>',
      '',
      `درخواست: <b>${escapeHtml(i.title)}</b>`,
      `ارائه‌دهنده: ${escapeHtml(i.providerName)}`,
      `تعداد خطای پیاپی: ${fa(i.failures)}`,
      `خطا: <code>${escapeHtml(i.errorCode)}</code> ${escapeHtml(i.errorMessage.slice(0, 300))}`,
      '',
      'این به معنای تمام شدن بلیط نیست؛ بررسی‌ها با تأخیر ادامه می‌یابد.',
    ].join('\n'),
  );
}

export function formatWorkerHealthMessage(i: { gapMinutes: number; lastRunAt: string | null }): string {
  return clip(
    [
      '🩺 <b>Ticket Monitor — وضعیت ورکر</b>',
      '',
      `اجرای زمان‌بندی‌شده پس از ${fa(i.gapMinutes)} دقیقه وقفه از سر گرفته شد.`,
      i.lastRunAt ? `آخرین اجرای قبلی: ${formatFaDateTime(i.lastRunAt)}` : '',
      'بررسی‌های عقب‌افتاده در همین اجرا انجام می‌شوند.',
    ]
      .filter(Boolean)
      .join('\n'),
  );
}

export function formatTestMessage(at: Date): string {
  return `✅ <b>Ticket Monitor</b>\nاتصال ربات تلگرام برقرار است.\n${formatFaDateTime(at)}`;
}

export const POSSIBLE_DUPLICATE_PREFIX = '🔁 <i>(ممکن است این پیام تکراری باشد)</i>\n';
