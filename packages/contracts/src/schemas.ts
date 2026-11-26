import { z } from 'zod';
import { AVAILABILITY_STATUSES, REQUEST_STATUSES, TRANSPORT_TYPES } from './domain';
import { getCity } from './cities';
import { addDays, tehranDate } from './time';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاریخ باید به شکل YYYY-MM-DD باشد');
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'ساعت باید به شکل HH:mm باشد');

export const CHECK_INTERVALS = [5, 10, 15, 30, 60, 120, 360, 720, 1440] as const;
export const MAX_SEATS_PER_REQUEST = 9;
export const MAX_DAYS_AHEAD = 365;

export const passengersSchema = z
  .object({
    adults: z.number().int().min(1).max(MAX_SEATS_PER_REQUEST),
    children: z
      .number()
      .int()
      .min(0)
      .max(MAX_SEATS_PER_REQUEST - 1),
    infants: z.number().int().min(0).max(MAX_SEATS_PER_REQUEST),
  })
  .refine((p) => p.adults + p.children <= MAX_SEATS_PER_REQUEST, {
    message: `حداکثر ${MAX_SEATS_PER_REQUEST} مسافر دارای صندلی مجاز است`,
    path: ['children'],
  })
  .refine((p) => p.infants <= p.adults, {
    message: 'تعداد نوزاد نمی‌تواند بیشتر از بزرگسالان باشد',
    path: ['infants'],
  });

export const filtersSchema = z
  .object({
    priceMin: z.number().int().nonnegative().optional(),
    priceMax: z.number().int().positive().optional(),
    departureTimeFrom: hhmm.optional(),
    departureTimeTo: hhmm.optional(),
    trainCompartment: z.enum(['ANY', 'FAMILY', 'MEN', 'WOMEN']).optional(),
    trainWagon: z.enum(['ANY', 'COMPARTMENT', 'SALON']).optional(),
  })
  .refine((f) => f.priceMin === undefined || f.priceMax === undefined || f.priceMin <= f.priceMax, {
    message: 'حداقل قیمت باید کمتر از حداکثر باشد',
    path: ['priceMax'],
  });

export const notificationSettingsSchema = z.object({
  notifyPartial: z.boolean(),
  partialMinSeats: z.number().int().min(1).max(MAX_SEATS_PER_REQUEST),
  notifyProviderErrors: z.boolean(),
});

export const monitoringRequestShape = z.object({
  title: z.string().trim().max(120).optional(),
  transportType: z.enum(TRANSPORT_TYPES),
  origin: z.string().min(1),
  destination: z.string().min(1),
  departureDate: isoDate,
  returnDate: isoDate.nullable().optional(),
  passengers: passengersSchema,
  providerSlugs: z.array(z.string().min(1)).min(1, 'حداقل یک ارائه‌دهنده انتخاب کنید').max(10),
  checkIntervalMinutes: z
    .number()
    .int()
    .refine((v) => (CHECK_INTERVALS as readonly number[]).includes(v), 'بازه بررسی نامعتبر است'),
  filters: filtersSchema.default({}),
  notifications: notificationSettingsSchema,
});

type BaseRequest = z.infer<typeof monitoringRequestShape>;

/** Cross-field rules shared by create and update. `now` is injectable for tests. */
export function refineMonitoringRequest(r: BaseRequest, ctx: z.RefinementCtx, now = new Date()) {
  const origin = getCity(r.origin);
  const destination = getCity(r.destination);
  if (!origin || !origin.modes.includes(r.transportType)) {
    ctx.addIssue({ code: 'custom', path: ['origin'], message: 'مبدأ برای این نوع سفر پشتیبانی نمی‌شود' });
  }
  if (!destination || !destination.modes.includes(r.transportType)) {
    ctx.addIssue({
      code: 'custom',
      path: ['destination'],
      message: 'مقصد برای این نوع سفر پشتیبانی نمی‌شود',
    });
  }
  if (r.origin === r.destination) {
    ctx.addIssue({ code: 'custom', path: ['destination'], message: 'مبدأ و مقصد نمی‌توانند یکسان باشند' });
  }
  const today = tehranDate(now);
  if (r.departureDate < today) {
    ctx.addIssue({ code: 'custom', path: ['departureDate'], message: 'تاریخ حرکت گذشته است' });
  }
  if (r.departureDate > addDays(today, MAX_DAYS_AHEAD)) {
    ctx.addIssue({ code: 'custom', path: ['departureDate'], message: 'تاریخ حرکت بیش از حد دور است' });
  }
  if (r.returnDate && r.returnDate < r.departureDate) {
    ctx.addIssue({ code: 'custom', path: ['returnDate'], message: 'تاریخ برگشت باید بعد از رفت باشد' });
  }
  if (r.returnDate && r.returnDate > addDays(today, MAX_DAYS_AHEAD)) {
    ctx.addIssue({ code: 'custom', path: ['returnDate'], message: 'تاریخ برگشت بیش از حد دور است' });
  }
  if (r.filters.trainCompartment && r.filters.trainCompartment !== 'ANY' && r.transportType !== 'TRAIN') {
    ctx.addIssue({ code: 'custom', path: ['filters', 'trainCompartment'], message: 'فقط برای قطار' });
  }
  if (r.filters.trainWagon && r.filters.trainWagon !== 'ANY' && r.transportType !== 'TRAIN') {
    ctx.addIssue({ code: 'custom', path: ['filters', 'trainWagon'], message: 'فقط برای قطار' });
  }
  if (r.notifications.partialMinSeats > r.passengers.adults + r.passengers.children) {
    ctx.addIssue({
      code: 'custom',
      path: ['notifications', 'partialMinSeats'],
      message: 'حداقل صندلی برای اعلان ناقص نباید از تعداد مسافران بیشتر باشد',
    });
  }
}

export const createMonitoringRequestSchema = monitoringRequestShape.superRefine((r, ctx) =>
  refineMonitoringRequest(r, ctx),
);
export type CreateMonitoringRequestInput = z.input<typeof createMonitoringRequestSchema>;
export type CreateMonitoringRequest = z.output<typeof createMonitoringRequestSchema>;

/** PATCH replaces the editable definition as a whole; partial merges happen server-side before validation. */
export const updateMonitoringRequestSchema = monitoringRequestShape.partial();
export type UpdateMonitoringRequest = z.infer<typeof updateMonitoringRequestSchema>;

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const listRequestsQuerySchema = paginationSchema.extend({
  q: z.string().trim().max(100).optional(),
  transportType: z.enum(TRANSPORT_TYPES).optional(),
  status: z.enum(REQUEST_STATUSES).optional(),
});

export const listAvailabilityQuerySchema = paginationSchema.extend({
  requestId: z.string().optional(),
  providerSlug: z.string().optional(),
  status: z.enum(AVAILABILITY_STATUSES).optional(),
});

export const listNotificationsQuerySchema = paginationSchema.extend({
  requestId: z.string().optional(),
  status: z.enum(['PENDING', 'SENDING', 'SENT', 'FAILED', 'CANCELLED']).optional(),
});

export const telegramSettingsSchema = z.object({
  chatId: z
    .string()
    .trim()
    .regex(/^(-?\d{1,20}|@[A-Za-z0-9_]{5,32})$/, 'شناسه چت تلگرام نامعتبر است'),
});

export const appSettingsSchema = z.object({
  defaultCheckIntervalMinutes: z
    .number()
    .int()
    .refine((v) => (CHECK_INTERVALS as readonly number[]).includes(v)),
  defaultNotifyPartial: z.boolean(),
  availabilityRetentionDays: z.number().int().min(1).max(90),
  executionRetentionDays: z.number().int().min(1).max(30),
  notificationRetentionDays: z.number().int().min(1).max(90),
  workerHealthAlerts: z.boolean(),
  /** Once-a-day Telegram summary so silence is never mistaken for a broken bot. */
  dailySummary: z.boolean(),
  /** Hour (Asia/Tehran, 0–23) after which the day's summary is sent by the next worker run. */
  dailySummaryHour: z.number().int().min(0).max(23),
});
export type AppSettings = z.infer<typeof appSettingsSchema>;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  // The hosted worker runs every 15 minutes (Neon Free budget); shorter intervals need a permanent worker.
  defaultCheckIntervalMinutes: 15,
  defaultNotifyPartial: false,
  availabilityRetentionDays: 30,
  executionRetentionDays: 7,
  notificationRetentionDays: 30,
  workerHealthAlerts: true,
  dailySummary: true,
  dailySummaryHour: 21,
};
