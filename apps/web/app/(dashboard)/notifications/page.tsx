import { listNotificationsQuerySchema } from '@tm/contracts';
import Link from 'next/link';
import { DateTime, DeliveryBadge, EmptyState, PageHeader, Pagination, fa } from '@/components/display';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { RetryButton } from '@/features/notifications/retry-button';
import { listNotifications } from '@/lib/queries';
import { requireUser } from '@/lib/session';

export const metadata = { title: 'اعلان‌ها' };

const TYPES: Record<string, string> = {
  AVAILABLE: 'ظرفیت کامل',
  PARTIAL: 'ظرفیت ناقص',
  PROVIDER_ERROR: 'خطای ارائه‌دهنده',
  WORKER_HEALTH: 'سلامت ورکر',
  DAILY_SUMMARY: 'گزارش روزانه',
  TEST: 'آزمایشی',
};

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const user = await requireUser();
  const parsed = listNotificationsQuerySchema.safeParse(await searchParams);
  const q = parsed.success ? parsed.data : listNotificationsQuerySchema.parse({});
  const { items, meta } = await listNotifications(user.id, q);
  return (
    <>
      <PageHeader
        title="اعلان‌های تلگرام"
        description="صف خروجی پایدار: هر اعلان پیش از ارسال ذخیره می‌شود و تکرار با کلید یکتای حذف تکرار جلوگیری می‌شود."
      />
      <form className="mb-4 flex gap-2">
        <select
          name="status"
          defaultValue={q.status ?? ''}
          className="h-9 rounded-md border bg-card px-3 text-sm"
          aria-label="وضعیت ارسال"
        >
          <option value="">همه</option>
          <option value="PENDING">در صف</option>
          <option value="SENT">ارسال شد</option>
          <option value="FAILED">ناموفق</option>
        </select>
        <Button type="submit" variant="secondary">
          اعمال
        </Button>
      </form>
      {items.length === 0 ? (
        <EmptyState
          title="اعلانی وجود ندارد"
          description="وقتی ظرفیت جدیدی پیدا شود، اعلان اینجا و در تلگرام ثبت می‌شود."
        />
      ) : (
        <Card className="overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>ایجاد</TableHead>
                <TableHead>نوع</TableHead>
                <TableHead>درخواست</TableHead>
                <TableHead>ارائه‌دهنده</TableHead>
                <TableHead>وضعیت</TableHead>
                <TableHead>تلاش</TableHead>
                <TableHead>ارسال</TableHead>
                <TableHead>جزئیات</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((n) => (
                <TableRow key={n.id}>
                  <TableCell>
                    <DateTime value={n.createdAt} />
                  </TableCell>
                  <TableCell>
                    {TYPES[n.type] ?? n.type}
                    {n.source === 'FIXTURE' && ' (آزمایشی)'}
                  </TableCell>
                  <TableCell className="max-w-48 truncate">
                    {n.request ? (
                      <Link className="hover:underline" href={`/requests/${n.requestId}`}>
                        {n.request.title}
                      </Link>
                    ) : (
                      'سیستم'
                    )}
                  </TableCell>
                  <TableCell>{n.provider?.name ?? '—'}</TableCell>
                  <TableCell>
                    <DeliveryBadge status={n.deliveryStatus} />
                  </TableCell>
                  <TableCell>{fa(n.attempts)}</TableCell>
                  <TableCell>
                    <DateTime value={n.sentAt} />
                  </TableCell>
                  <TableCell
                    className="max-w-64 truncate text-xs text-muted-foreground"
                    title={n.failureReason ?? ''}
                  >
                    {n.possibleDuplicate && 'احتمال تکرار · '}
                    {n.failureReason ?? (n.deliveryStatus === 'PENDING' ? 'در انتظار اجرای بعدی ورکر' : '')}
                  </TableCell>
                  <TableCell>{n.deliveryStatus === 'FAILED' && <RetryButton id={n.id} />}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <Pagination meta={meta} basePath="/notifications" params={{ status: q.status }} />
    </>
  );
}
