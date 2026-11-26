import { Activity, BellRing, CheckCircle2, ListChecks, Plus, Radar, XCircle } from 'lucide-react';
import Link from 'next/link';
import {
  DateTime,
  DeliveryBadge,
  EmptyState,
  PageHeader,
  ProviderStatusBadge,
  Relative,
  RunStatusBadge,
  StatCard,
  fa,
} from '@/components/display';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { requestNow } from '@/lib/now';
import { overview } from '@/lib/queries';
import { requireUser } from '@/lib/session';

export const metadata = { title: 'نمای کلی' };

export default async function OverviewPage() {
  const user = await requireUser();
  const o = await overview(user.id);
  const minutesAgo = o.lastRun
    ? Math.round((requestNow().getTime() - o.lastRun.startedAt.getTime()) / 60_000)
    : null;

  return (
    <>
      <PageHeader
        title="نمای کلی"
        description="وضعیت درخواست‌های پایش، ورکر و ارائه‌دهندگان"
        actions={
          <Button asChild>
            <Link href="/requests/new">
              <Plus /> درخواست جدید
            </Link>
          </Button>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="کل درخواست‌ها" value={fa(o.total)} icon={ListChecks} />
        <StatCard label="درخواست‌های فعال" value={fa(o.active)} icon={Radar} />
        <StatCard label="دارای ظرفیت" value={fa(o.withCapacity)} hint="کامل یا ناقص" icon={BellRing} />
        <StatCard label="بررسی موفق" value={fa(o.ok24)} hint="۲۴ ساعت اخیر" icon={CheckCircle2} />
        <StatCard label="بررسی ناموفق" value={fa(o.failed24)} hint="۲۴ ساعت اخیر" icon={XCircle} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Activity className="size-4" /> آخرین اجرای ورکر
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {o.lastRun ? (
              <>
                <div className="flex items-center justify-between">
                  <RunStatusBadge status={o.lastRun.status} />
                  <Relative value={o.lastRun.startedAt} />
                </div>
                <dl className="grid grid-cols-2 gap-2 text-muted-foreground">
                  <dt>شروع</dt>
                  <dd className="text-foreground">
                    <DateTime value={o.lastRun.startedAt} />
                  </dd>
                  <dt>بررسی‌ها</dt>
                  <dd className="text-foreground">
                    {fa(o.lastRun.successfulChecks)} موفق / {fa(o.lastRun.failedChecks)} ناموفق
                  </dd>
                  <dt>اعلان ارسالی</dt>
                  <dd className="text-foreground">{fa(o.lastRun.notificationsSent)}</dd>
                </dl>
                {minutesAgo !== null && minutesAgo > 35 && (
                  <p className="rounded-md bg-amber-50 p-2 text-amber-800">
                    بیش از {fa(minutesAgo)} دقیقه از آخرین اجرا گذشته است. زمان‌بندی GitHub Actions تضمینی
                    نیست؛ صفحه سلامت سیستم را ببینید.
                  </p>
                )}
              </>
            ) : (
              <p className="text-muted-foreground">ورکر هنوز اجرا نشده است.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">سلامت ارائه‌دهندگان</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm">
              {o.providers.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2">
                  <span className={p.enabled ? '' : 'text-muted-foreground'}>{p.name}</span>
                  <ProviderStatusBadge status={p.healthStatus} />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">اعلان‌های اخیر</CardTitle>
          </CardHeader>
          <CardContent>
            {o.recentNotifications.length ? (
              <ul className="space-y-3 text-sm">
                {o.recentNotifications.map((n) => (
                  <li key={n.id} className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate">{n.request?.title ?? 'سیستم'}</p>
                      <p className="text-xs text-muted-foreground">
                        {n.provider?.name ?? n.type} · <Relative value={n.createdAt} />
                      </p>
                    </div>
                    <DeliveryBadge status={n.deliveryStatus} />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="اعلانی ثبت نشده" />
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
