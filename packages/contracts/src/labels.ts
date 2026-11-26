import type { AvailabilityStatus, ProviderOperationalStatus, RequestStatus, TransportType } from './domain';

/** Persian labels shared by the dashboard and Telegram messages. */
export const TRANSPORT_LABELS: Record<TransportType, string> = {
  TRAIN: 'قطار',
  FLIGHT: 'هواپیما',
  BUS: 'اتوبوس',
};

export const AVAILABILITY_LABELS: Record<AvailabilityStatus, string> = {
  AVAILABLE: 'موجود',
  PARTIAL: 'موجودی ناقص',
  SOLD_OUT: 'تمام شده',
  NOT_OPENED: 'فروش آغاز نشده',
  UNKNOWN: 'نامشخص',
  PROVIDER_UNAVAILABLE: 'ارائه‌دهنده در دسترس نیست',
  PROVIDER_ERROR: 'خطای ارائه‌دهنده',
};

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  ACTIVE: 'فعال',
  PAUSED: 'متوقف',
  EXPIRED: 'منقضی',
};

export const PROVIDER_STATUS_LABELS: Record<ProviderOperationalStatus, string> = {
  OPERATIONAL: 'عملیاتی',
  DEGRADED: 'ناپایدار',
  UNTESTED: 'تأیید نشده',
  UNSUPPORTED: 'پشتیبانی نمی‌شود',
  BLOCKED: 'مسدود',
};

export function formatToman(rial: number): string {
  return `${Math.round(rial / 10).toLocaleString('fa-IR')} تومان`;
}
