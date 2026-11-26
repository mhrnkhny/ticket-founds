import {
  AVAILABILITY_LABELS,
  type AvailabilityStatus,
  type SearchFilters,
  cityName,
  formatFaDate,
} from '@tm/contracts';
import { isStale } from '@tm/monitoring/availability';
import { ExternalLink } from 'lucide-react';
import { notFound } from 'next/navigation';
import {
  AvailabilityBadge,
  DataSourceBadge,
  DateTime,
  DeliveryBadge,
  EmptyState,
  Money,
  PageHeader,
  Relative,
  RequestStatusBadge,
  RunStatusBadge,
  TransportLabel,
  fa,
} from '@/components/display';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RequestActions } from '@/features/requests/request-actions';
import { requestDetail } from '@/lib/queries';
import { requireUser } from '@/lib/session';

export const metadata = { title: 'جزئیات درخواست' };

interface StoredOption {
  key: string;
  carrier: string | null;
  serviceNumber: string | null;
  description: string | null;
  departureTime: string | null;
  availableSeats: number | null;
  seatsIsLowerBound: boolean;
  price: { amount: number } | null;
  match: string;
  bookingUrl: string | null;
  isCompartment?: boolean | null;
}

const MATCH: Record<string, string> = {
  FULL: 'کامل',
  PARTIAL: 'ناقص',
  UNKNOWN_QUANTITY: 'نامشخص',
  SOLD_OUT: 'تمام شده',
};

export default async function RequestDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const detail = await requestDetail(user.id, id).catch(() => null);
  if (!detail) notFound();
  const { request: r, executions, snapshots, notifications } = detail;
  const f = (r.filters ?? {}) as SearchFilters;
  const filterText = [
    f.priceMin !== undefined && `از ${(f.priceMin / 10).toLocaleString('fa-IR')} تومان`,
    f.priceMax !== undefined && `تا ${(f.priceMax / 10).toLocaleString('fa-IR')} تومان`,
    f.departureTimeFrom && `حرکت از ${f.departureTimeFrom}`,
    f.departureTimeTo && `تا ${f.departureTimeTo}`,
    f.trainWagon === 'COMPARTMENT' && 'فقط کوپه‌ای',
    f.trainWagon === 'SALON' && 'فقط سالنی',
    f.trainCompartment &&
      f.trainCompartment !== 'ANY' &&
      `جنسیت: ${{ FAMILY: 'عادی/خانوادگی', MEN: 'آقایان', WOMEN: 'بانوان' }[f.trainCompartment]}`,
  ].filter(Boolean);
  const latestByTarget = new Map<string, (typeof snapshots)[number]>();
  for (const s of snapshots) if (!latestByTarget.has(s.targetId)) latestByTarget.set(s.targetId, s);

  return (
    <>
      <PageHeader
        title={r.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <RequestStatusBadge status={r.status} />
            <TransportLabel type={r.transportType} />·{cityName(r.origin)} ← {cityName(r.destination)}·
            {formatFaDate(r.departureDate.toISOString().slice(0, 10))}
            {r.returnDate && <> · برگشت {formatFaDate(r.returnDate.toISOString().slice(0, 10))}</>}
          </span>
        }
        actions={<RequestActions id={r.id} status={r.status} />}
      />

      <div className="grid gap-4 md:grid-cols-4">
        <Card className="md:col-span-1">
          <CardHeader>
            <CardTitle className="text-base">مشخصات</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-y-2 text-sm">
              <dt className="text-muted-foreground">مسافران</dt>
              <dd>
                {fa(r.adults)} بزرگسال{r.children ? ` · ${fa(r.children)} کودک` : ''}
                {r.infants ? ` · ${fa(r.infants)} نوزاد` : ''}
              </dd>
              <dt className="text-muted-foreground">بازه بررسی</dt>
              <dd>هر {fa(r.checkIntervalMinutes)} دقیقه</dd>
              <dt className="text-muted-foreground">اعلان ناقص</dt>
              <dd>{r.notifyPartial ? `بله (≥ ${fa(r.partialMinSeats)} صندلی)` : 'خیر'}</dd>
              <dt className="text-muted-foreground">فیلترها</dt>
              <dd>{filterText.length ? filterText.join('، ') : '—'}</dd>
              <dt className="text-muted-foreground">انقضا</dt>
              <dd>
                <DateTime value={r.expiresAt} />
              </dd>
            </dl>
          </CardContent>
        </Card>

        <Card className="md:col-span-3">
          <CardHeader>
            <CardTitle className="text-base">ارائه‌دهندگان و آخرین نتایج</CardTitle>
            <CardDescription>
              نتیجه‌ای که از {fa(Math.max(3 * r.checkIntervalMinutes, 45))} دقیقه قدیمی‌تر باشد «قدیمی» علامت
              می‌خورد و موجودی فعلی محسوب نمی‌شود.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {r.targets.map((t) => {
              const stale = isStale(t.lastObservedAt, r.checkIntervalMinutes);
              const snap = latestByTarget.get(t.id);
              const options = ((snap?.options ?? []) as unknown as StoredOption[]).slice(0, 6);
              return (
                <div key={t.id} className="rounded-lg border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-medium">
                      {t.provider.name}
                      {t.leg === 'RETURN' && <span className="text-xs text-muted-foreground">(برگشت)</span>}
                      <AvailabilityBadge
                        status={t.lastStatus}
                        stale={
                          !!t.lastStatus &&
                          stale &&
                          !['PROVIDER_ERROR', 'PROVIDER_UNAVAILABLE'].includes(t.lastStatus)
                        }
                      />
                      <DataSourceBadge source={t.lastSource} />
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span>
                        آخرین موفق: <Relative value={t.lastSuccessfulCheckAt} />
                      </span>
                      <span>بعدی: {r.status === 'ACTIVE' ? <Relative value={t.nextCheckAt} /> : '—'}</span>
                      {t.consecutiveFailures > 0 && (
                        <span className="text-destructive">خطای پیاپی: {fa(t.consecutiveFailures)}</span>
                      )}
                    </div>
                  </div>
                  {t.lastErrorCode && (
                    <p className="mt-2 rounded bg-destructive/5 p-2 text-xs text-destructive">
                      <span className="ltr font-mono">{t.lastErrorCode}</span> — {t.lastErrorMessage}
                    </p>
                  )}
                  {snap && options.length > 0 && (
                    <ul className="mt-3 divide-y text-sm">
                      {options.map((o) => (
                        <li key={o.key} className="flex flex-wrap items-center justify-between gap-2 py-2">
                          <span className="min-w-0">
                            <span className="font-medium">
                              {[o.carrier, o.serviceNumber].filter(Boolean).join(' ') || '—'}
                            </span>
                            {(o.description || typeof o.isCompartment === 'boolean') && (
                              <span className="block truncate text-xs text-muted-foreground">
                                {[
                                  o.isCompartment === true
                                    ? 'کوپه‌ای'
                                    : o.isCompartment === false
                                      ? 'سالنی'
                                      : null,
                                  o.description,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            )}
                          </span>
                          <span className="flex items-center gap-3 text-xs">
                            {o.departureTime && <DateTime value={o.departureTime} />}
                            <span>
                              {o.availableSeats === null
                                ? 'صندلی نامشخص'
                                : `${fa(o.availableSeats)}${o.seatsIsLowerBound ? '+' : ''} صندلی`}
                            </span>
                            <Money rial={o.price?.amount} />
                            <span className="rounded bg-muted px-1.5 py-0.5">
                              {MATCH[o.match] ?? o.match}
                            </span>
                            {o.bookingUrl && (
                              <a
                                href={o.bookingUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary"
                                aria-label="صفحه رزرو"
                              >
                                <ExternalLink className="size-4" />
                              </a>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {snap?.bookingUrl && (
                    <a
                      href={snap.bookingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex items-center gap-1 text-xs text-primary hover:underline"
                    >
                      مشاهده در سایت ارائه‌دهنده <ExternalLink className="size-3" />
                    </a>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="history" className="mt-6" dir="rtl">
        <TabsList>
          <TabsTrigger value="history">تاریخچه موجودی</TabsTrigger>
          <TabsTrigger value="executions">تاریخچه بررسی‌ها</TabsTrigger>
          <TabsTrigger value="notifications">اعلان‌ها</TabsTrigger>
        </TabsList>
        <TabsContent value="history">
          {snapshots.length ? (
            <Card className="overflow-hidden py-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>زمان</TableHead>
                    <TableHead>ارائه‌دهنده</TableHead>
                    <TableHead>وضعیت</TableHead>
                    <TableHead>بیشترین صندلی</TableHead>
                    <TableHead>کمترین قیمت</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {snapshots.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell>
                        <DateTime value={s.observedAt} />
                      </TableCell>
                      <TableCell>
                        {s.provider.name}
                        {s.leg === 'RETURN' && ' (برگشت)'}
                      </TableCell>
                      <TableCell className="flex items-center gap-1">
                        <AvailabilityBadge status={s.status} />
                        <DataSourceBadge source={s.source} />
                      </TableCell>
                      <TableCell>
                        {fa(s.availableSeats)} / {fa(s.requestedPassengers)}
                      </TableCell>
                      <TableCell>
                        <Money rial={s.price} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          ) : (
            <EmptyState
              title="هنوز مشاهده‌ای ثبت نشده"
              description="فقط تغییرات وضعیت ذخیره می‌شوند؛ بررسی‌های بدون تغییر در تاریخچه بررسی‌ها دیده می‌شوند."
            />
          )}
        </TabsContent>
        <TabsContent value="executions">
          {executions.length ? (
            <Card className="overflow-hidden py-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>شروع</TableHead>
                    <TableHead>ارائه‌دهنده</TableHead>
                    <TableHead>اجرا</TableHead>
                    <TableHead>نتیجه</TableHead>
                    <TableHead>گزینه‌ها</TableHead>
                    <TableHead>مدت</TableHead>
                    <TableHead>خطا</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {executions.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell>
                        <DateTime value={e.startedAt} />
                      </TableCell>
                      <TableCell>{e.provider.name}</TableCell>
                      <TableCell>
                        <RunStatusBadge status={e.status} />
                      </TableCell>
                      <TableCell>
                        {e.availabilityStatus
                          ? AVAILABILITY_LABELS[e.availabilityStatus as AvailabilityStatus]
                          : '—'}
                        {e.verified && ' ✓'}
                      </TableCell>
                      <TableCell>{fa(e.resultCount)}</TableCell>
                      <TableCell className="tabular-nums">
                        {e.durationMs !== null ? `${fa(Math.round(e.durationMs / 100) / 10)} ث` : '—'}
                      </TableCell>
                      <TableCell
                        className="max-w-72 truncate text-xs text-destructive"
                        title={e.errorMessage ?? ''}
                      >
                        {e.errorCode && <span className="ltr font-mono">{e.errorCode}</span>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          ) : (
            <EmptyState
              title="هنوز بررسی‌ای انجام نشده"
              description="ورکر در اجرای بعدی یا با «بررسی اکنون» این درخواست را بررسی می‌کند."
            />
          )}
        </TabsContent>
        <TabsContent value="notifications">
          {notifications.length ? (
            <Card className="overflow-hidden py-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>زمان</TableHead>
                    <TableHead>نوع</TableHead>
                    <TableHead>وضعیت ارسال</TableHead>
                    <TableHead>ارسال</TableHead>
                    <TableHead>دلیل خطا</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {notifications.map((n) => (
                    <TableRow key={n.id}>
                      <TableCell>
                        <DateTime value={n.createdAt} />
                      </TableCell>
                      <TableCell>{n.type}</TableCell>
                      <TableCell>
                        <DeliveryBadge status={n.deliveryStatus} />
                      </TableCell>
                      <TableCell>
                        <DateTime value={n.sentAt} />
                      </TableCell>
                      <TableCell className="max-w-72 truncate text-xs">{n.failureReason ?? '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          ) : (
            <EmptyState title="اعلانی برای این درخواست ثبت نشده" />
          )}
        </TabsContent>
      </Tabs>
    </>
  );
}
