import {
  AVAILABILITY_LABELS,
  type AvailabilityStatus,
  PROVIDER_STATUS_LABELS,
  type ProviderOperationalStatus,
  REQUEST_STATUS_LABELS,
  type RequestStatus,
  TRANSPORT_LABELS,
  type TransportType,
  formatFaDateTime,
  formatToman,
} from '@tm/contracts';
import { Bus, Inbox, Plane, TrainFront } from 'lucide-react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { requestNow } from '@/lib/now';
import { cn } from '@/lib/utils';

const tone = {
  green: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-800',
  red: 'border-red-200 bg-red-50 text-red-700',
  gray: 'border-slate-200 bg-slate-50 text-slate-600',
  blue: 'border-blue-200 bg-blue-50 text-blue-700',
  violet: 'border-violet-200 bg-violet-50 text-violet-700',
} as const;

function Pill({
  t,
  children,
  className,
}: {
  t: keyof typeof tone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Badge variant="outline" className={cn('font-medium', tone[t], className)}>
      {children}
    </Badge>
  );
}

const AVAIL_TONE: Record<AvailabilityStatus, keyof typeof tone> = {
  AVAILABLE: 'green',
  PARTIAL: 'amber',
  SOLD_OUT: 'red',
  NOT_OPENED: 'violet',
  UNKNOWN: 'gray',
  PROVIDER_UNAVAILABLE: 'gray',
  PROVIDER_ERROR: 'red',
};

export function AvailabilityBadge({ status, stale }: { status: AvailabilityStatus | null; stale?: boolean }) {
  if (!status) return <Pill t="gray">هنوز بررسی نشده</Pill>;
  return (
    <Pill t={stale ? 'gray' : AVAIL_TONE[status]} className={stale ? 'line-through decoration-1' : undefined}>
      {AVAILABILITY_LABELS[status]}
      {stale && <span className="no-underline">(قدیمی)</span>}
    </Pill>
  );
}

const REQUEST_TONE: Record<RequestStatus, keyof typeof tone> = {
  ACTIVE: 'blue',
  PAUSED: 'gray',
  EXPIRED: 'red',
};
export function RequestStatusBadge({ status }: { status: RequestStatus }) {
  return <Pill t={REQUEST_TONE[status]}>{REQUEST_STATUS_LABELS[status]}</Pill>;
}

const PROVIDER_TONE: Record<ProviderOperationalStatus, keyof typeof tone> = {
  OPERATIONAL: 'green',
  DEGRADED: 'amber',
  UNTESTED: 'gray',
  UNSUPPORTED: 'gray',
  BLOCKED: 'red',
};
export function ProviderStatusBadge({ status }: { status: ProviderOperationalStatus }) {
  return <Pill t={PROVIDER_TONE[status]}>{PROVIDER_STATUS_LABELS[status]}</Pill>;
}

const DELIVERY: Record<string, [string, keyof typeof tone]> = {
  PENDING: ['در صف', 'blue'],
  SENDING: ['در حال ارسال', 'amber'],
  SENT: ['ارسال شد', 'green'],
  FAILED: ['ناموفق', 'red'],
  CANCELLED: ['لغو شد', 'gray'],
};
export function DeliveryBadge({ status }: { status: string }) {
  const [label, t] = DELIVERY[status] ?? [status, 'gray'];
  return <Pill t={t}>{label}</Pill>;
}

const RUN: Record<string, [string, keyof typeof tone]> = {
  RUNNING: ['در حال اجرا', 'blue'],
  SUCCEEDED: ['موفق', 'green'],
  PARTIAL: ['نیمه‌موفق', 'amber'],
  FAILED: ['ناموفق', 'red'],
  TIMED_OUT: ['اتمام زمان', 'amber'],
  INTERRUPTED: ['متوقف شد', 'gray'],
  ABANDONED: ['رها شده', 'red'],
  SKIPPED: ['رد شد', 'gray'],
};
export function RunStatusBadge({ status }: { status: string }) {
  const [label, t] = RUN[status] ?? [status, 'gray'];
  return <Pill t={t}>{label}</Pill>;
}

export function DataSourceBadge({ source }: { source: string | null | undefined }) {
  if (source !== 'FIXTURE') return null;
  return <Pill t="violet">داده آزمایشی</Pill>;
}

const TRANSPORT_ICON: Record<TransportType, typeof Bus> = { TRAIN: TrainFront, FLIGHT: Plane, BUS: Bus };
export function TransportLabel({ type }: { type: TransportType }) {
  const Icon = TRANSPORT_ICON[type];
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon className="size-4 text-muted-foreground" />
      {TRANSPORT_LABELS[type]}
    </span>
  );
}

export function DateTime({
  value,
  fallback = '—',
}: {
  value: Date | string | null | undefined;
  fallback?: string;
}) {
  if (!value) return <span className="text-muted-foreground">{fallback}</span>;
  const d = typeof value === 'string' ? new Date(value) : value;
  return (
    <time dateTime={d.toISOString()} title={d.toISOString()} className="whitespace-nowrap tabular-nums">
      {formatFaDateTime(d)}
    </time>
  );
}

export function Relative({ value }: { value: Date | null | undefined }) {
  if (!value) return <span className="text-muted-foreground">—</span>;
  const diff = Math.round((value.getTime() - requestNow().getTime()) / 60_000);
  const rtf = new Intl.RelativeTimeFormat('fa', { numeric: 'auto' });
  const text =
    Math.abs(diff) < 60
      ? rtf.format(diff, 'minute')
      : Math.abs(diff) < 60 * 48
        ? rtf.format(Math.round(diff / 60), 'hour')
        : rtf.format(Math.round(diff / 1440), 'day');
  return (
    <time dateTime={value.toISOString()} title={formatFaDateTime(value)} className="whitespace-nowrap">
      {text}
    </time>
  );
}

export function Money({ rial }: { rial: number | null | undefined }) {
  if (rial === null || rial === undefined) return <span className="text-muted-foreground">—</span>;
  return <span className="whitespace-nowrap tabular-nums">{formatToman(rial)}</span>;
}

export const fa = (n: number | null | undefined) =>
  n === null || n === undefined ? '—' : n.toLocaleString('fa-IR');

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon: typeof Bus;
}) {
  return (
    <Card className="gap-0 py-0">
      <CardContent className="flex items-start justify-between gap-3 p-5">
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="text-2xl font-bold tabular-nums">{value}</p>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
        <span className="grid size-10 place-items-center rounded-lg bg-accent text-primary">
          <Icon className="size-5" />
        </span>
      </CardContent>
    </Card>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-10 text-center">
      <Inbox className="size-8 text-muted-foreground" />
      <p className="font-medium">{title}</p>
      {description && <p className="max-w-md text-sm text-muted-foreground">{description}</p>}
      {action}
    </div>
  );
}

export function Pagination({
  meta,
  basePath,
  params,
}: {
  meta: { page: number; pageCount: number; total: number };
  basePath: string;
  params: Record<string, string | undefined>;
}) {
  if (meta.pageCount <= 1) return <p className="mt-4 text-xs text-muted-foreground">{fa(meta.total)} مورد</p>;
  const href = (page: number) => {
    const sp = new URLSearchParams(
      Object.entries({ ...params, page: String(page) }).filter(([, v]) => v) as [string, string][],
    );
    return `${basePath}?${sp}`;
  };
  return (
    <div className="mt-4 flex items-center justify-between text-sm">
      <span className="text-muted-foreground">
        صفحه {fa(meta.page)} از {fa(meta.pageCount)} — {fa(meta.total)} مورد
      </span>
      <div className="flex gap-2">
        {meta.page > 1 && (
          <Link className="rounded-md border px-3 py-1 hover:bg-accent" href={href(meta.page - 1)}>
            قبلی
          </Link>
        )}
        {meta.page < meta.pageCount && (
          <Link className="rounded-md border px-3 py-1 hover:bg-accent" href={href(meta.page + 1)}>
            بعدی
          </Link>
        )}
      </div>
    </div>
  );
}
