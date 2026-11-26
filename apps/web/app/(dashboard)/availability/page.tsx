import { AVAILABILITY_LABELS, AVAILABILITY_STATUSES, listAvailabilityQuerySchema } from '@tm/contracts';
import { isStale } from '@tm/monitoring/availability';
import Link from 'next/link';
import {
  AvailabilityBadge,
  DataSourceBadge,
  DateTime,
  EmptyState,
  Money,
  PageHeader,
  Pagination,
  fa,
} from '@/components/display';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { db } from '@/lib/db';
import { listAvailability } from '@/lib/queries';
import { requireUser } from '@/lib/session';

export const metadata = { title: 'تاریخچه موجودی' };

export default async function AvailabilityPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const user = await requireUser();
  const parsed = listAvailabilityQuerySchema.safeParse(await searchParams);
  const q = parsed.success ? parsed.data : listAvailabilityQuerySchema.parse({});
  const [{ items, meta }, providers] = await Promise.all([
    listAvailability(user.id, q),
    db().provider.findMany({ select: { slug: true, name: true }, orderBy: { name: 'asc' } }),
  ]);
  return (
    <>
      <PageHeader
        title="تاریخچه موجودی"
        description="مشاهدات نرمال‌شده. هر ردیف یک تغییر وضعیت است؛ وضعیت‌های بدون تغییر دوباره ذخیره نمی‌شوند."
      />
      <form className="mb-4 flex flex-wrap gap-2">
        <select
          name="providerSlug"
          defaultValue={q.providerSlug ?? ''}
          className="h-9 rounded-md border bg-card px-3 text-sm"
          aria-label="ارائه‌دهنده"
        >
          <option value="">همه ارائه‌دهندگان</option>
          {providers.map((p) => (
            <option key={p.slug} value={p.slug}>
              {p.name}
            </option>
          ))}
        </select>
        <select
          name="status"
          defaultValue={q.status ?? ''}
          className="h-9 rounded-md border bg-card px-3 text-sm"
          aria-label="وضعیت"
        >
          <option value="">همه وضعیت‌ها</option>
          {AVAILABILITY_STATUSES.map((s) => (
            <option key={s} value={s}>
              {AVAILABILITY_LABELS[s]}
            </option>
          ))}
        </select>
        {q.requestId && <input type="hidden" name="requestId" value={q.requestId} />}
        <Button type="submit" variant="secondary">
          اعمال
        </Button>
      </form>
      {items.length === 0 ? (
        <EmptyState title="مشاهده‌ای یافت نشد" />
      ) : (
        <Card className="overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>زمان مشاهده</TableHead>
                <TableHead>درخواست</TableHead>
                <TableHead>ارائه‌دهنده</TableHead>
                <TableHead>وضعیت</TableHead>
                <TableHead>صندلی / درخواستی</TableHead>
                <TableHead>کمترین قیمت</TableHead>
                <TableHead>حرکت</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((s) => {
                // Only the newest snapshot of a target can still be "current"; it is stale if not re-confirmed recently.
                const current = s.target.lastFingerprint === s.fingerprint;
                const stale = !current || isStale(s.target.lastObservedAt, s.request.checkIntervalMinutes);
                return (
                  <TableRow key={s.id}>
                    <TableCell>
                      <DateTime value={s.observedAt} />
                    </TableCell>
                    <TableCell className="max-w-56 truncate">
                      <Link href={`/requests/${s.requestId}`} className="hover:underline">
                        {s.request.title}
                      </Link>
                    </TableCell>
                    <TableCell>{s.provider.name}</TableCell>
                    <TableCell className="flex items-center gap-1">
                      <AvailabilityBadge status={s.status} stale={stale} />
                      <DataSourceBadge source={s.source} />
                    </TableCell>
                    <TableCell>
                      {fa(s.availableSeats)} / {fa(s.requestedPassengers)}
                    </TableCell>
                    <TableCell>
                      <Money rial={s.price} />
                    </TableCell>
                    <TableCell>
                      <DateTime value={s.departureTime} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination
        meta={meta}
        basePath="/availability"
        params={{ providerSlug: q.providerSlug, status: q.status, requestId: q.requestId }}
      />
    </>
  );
}
