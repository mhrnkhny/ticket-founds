export const APP_TIMEZONE = 'Asia/Tehran';

const ymd = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Calendar date ("YYYY-MM-DD") in Tehran for the given instant. */
export function tehranDate(at: Date): string {
  return ymd.format(at);
}

const hm = new Intl.DateTimeFormat('en-GB', {
  timeZone: APP_TIMEZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** "HH:mm" in Tehran for the given instant. */
export function tehranTime(at: Date): string {
  return hm.format(at);
}

/** The UTC instant at which the given Tehran calendar day ends (exclusive). */
export function endOfTehranDay(date: string): Date {
  // Iran has used a fixed +03:30 offset since DST was abolished in 2022.
  return new Date(`${date}T23:59:59.999+03:30`);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const jalaliParts = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
  timeZone: 'UTC',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Gregorian "YYYY-MM-DD" → Jalali { year, month, day }. */
export function toJalali(date: string): { year: number; month: number; day: number } {
  const parts = jalaliParts.formatToParts(new Date(`${date}T12:00:00Z`));
  const get = (t: string) => Number.parseInt(parts.find((p) => p.type === t)?.value ?? '', 10);
  return { year: get('year'), month: get('month'), day: get('day') };
}

const faDate = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  timeZone: APP_TIMEZONE,
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});
const faDateLong = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  timeZone: APP_TIMEZONE,
  weekday: 'long',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

/** "سه‌شنبه ۱۷ آذر ۱۴۰۵" for a Tehran calendar date. */
export function formatFaDateLong(date: string): string {
  // Assembled from parts: ICU's default order for this pattern differs between runtimes.
  const parts = faDateLong.formatToParts(new Date(`${date}T12:00:00+03:30`));
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('weekday')} ${get('day')} ${get('month')} ${get('year')}`;
}

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
/** Latin digits → Persian digits (keeps everything else). */
export function toFaDigits(s: string): string {
  return s.replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)]!);
}

const faDateTime = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  timeZone: APP_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Persian (Jalali) display of a Tehran calendar date. */
export function formatFaDate(date: string): string {
  return faDate.format(new Date(`${date}T12:00:00+03:30`));
}

export function formatFaDateTime(at: Date | string): string {
  return faDateTime.format(typeof at === 'string' ? new Date(at) : at);
}
