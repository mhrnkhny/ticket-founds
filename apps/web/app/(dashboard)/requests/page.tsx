import {
  REQUEST_STATUSES,
  REQUEST_STATUS_LABELS,
  TRANSPORT_LABELS,
  TRANSPORT_TYPES,
  cityName,
  formatFaDate,
  listRequestsQuerySchema,
} from '@tm/contracts';
import { isStale } from '@tm/monitoring/availability';
import { Plus, Search } from 'lucide-react';
import Link from 'next/link';
import {
  AvailabilityBadge,
  EmptyState,
  PageHeader,
  Pagination,
  Relative,
  RequestStatusBadge,
  TransportLabel,
  fa,
} from '@/components/display';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { RequestActions } from '@/features/requests/request-actions';
import { listRequests } from '@/lib/queries';
import { requireUser } from '@/lib/session';

export const metadata = { title: 'درخواست‌های پایش' };

export default async function RequestsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const user = await requireUser();
  const sp = await searchParams;
  const parsed = listRequestsQuerySchema.safeParse(sp);
  const q = parsed.success ? parsed.data : listRequestsQuerySchema.parse({});
  const { items, meta } = await listRequests(user.id, q);

  return (
    <>
      <PageHeader
        title="درخواست‌های پایش"
        actions={
          <Button asChild>
            <Link href="/requests/new">
              <Plus /> درخواست جدید
            </Link>
          </Button>
        }
      />
      <form className="mb-4 flex flex-wrap gap-2" role="search">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-2.5 right-3 size-4 text-muted-foreground" />
          <Input name="q" defaultValue={q.q} placeholder="جستجو در عنوان یا مسیر" className="pr-9" />
        </div>
        <select
          name="transportType"
          defaultValue={q.transportType ?? ''}
          className="h-9 rounded-md border bg-card px-3 text-sm"
          aria-label="نوع سفر"
        >
          <option value="">همه انواع سفر</option>
          {TRANSPORT_TYPES.map((t) => (
            <option key={t} value={t}>
              {TRANSPORT_LABELS[t]}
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
          {REQUEST_STATUSES.map((s) => (
            <option key={s} value={s}>
              {REQUEST_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <Button type="submit" variant="secondary">
          اعمال
        </Button>
      </form>

      {items.length === 0 ? (
        <EmptyState
          title={q.q || q.status || q.transportType ? 'نتیجه‌ای یافت نشد' : 'هنوز درخواستی ثبت نشده'}
          description="یک درخواست پایش بسازید تا موجودی بلیط به‌طور خودکار بررسی شود."
          action={
            <Button asChild>
              <Link href="/requests/new">ایجاد درخواست</Link>
            </Button>
          }
        />
      ) : (
        <Card className="overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>درخواست</TableHead>
                <TableHead>نوع</TableHead>
                <TableHead>تاریخ</TableHead>
                <TableHead>مسافر</TableHead>
                <TableHead>آخرین وضعیت</TableHead>
                <TableHead>بررسی بعدی</TableHead>
                <TableHead>وضعیت</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((r) => {
                const next = r.targets.map((t) => t.nextCheckAt).sort((a, b) => a.getTime() - b.getTime())[0];
                return (
                  <TableRow key={r.id}>
                    <TableCell className="max-w-64">
                      <Link href={`/requests/${r.id}`} className="block truncate font-medium hover:underline">
                        {r.title}
                      </Link>
                      <span className="text-xs text-muted-foreground">
                        {cityName(r.origin)} ← {cityName(r.destination)} ·{' '}
                        {r.targets
                          .map((t) => t.provider.name)
                          .filter((v, i, a) => a.indexOf(v) === i)
                          .join('، ')}
                      </span>
                    </TableCell>
                    <TableCell>
                      <TransportLabel type={r.transportType} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {formatFaDate(r.departureDate.toISOString().slice(0, 10))}
                    </TableCell>
                    <TableCell>{fa(r.adults + r.children)}</TableCell>
                    <TableCell>
                      <AvailabilityBadge
                        status={r.latestStatus}
                        stale={!!r.latestStatus && isStale(r.latestObservedAt, r.checkIntervalMinutes)}
                      />
                    </TableCell>
                    <TableCell>{r.status === 'ACTIVE' ? <Relative value={next ?? null} /> : '—'}</TableCell>
                    <TableCell>
                      <RequestStatusBadge status={r.status} />
                    </TableCell>
                    <TableCell>
                      <RequestActions id={r.id} status={r.status} compact />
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
        basePath="/requests"
        params={{ q: q.q, transportType: q.transportType, status: q.status }}
      />
    </>
  );
}
