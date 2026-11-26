import { Activity, Clock, Database, HardDrive, Send, Timer } from 'lucide-react';
import {
  DateTime,
  PageHeader,
  ProviderStatusBadge,
  Relative,
  RunStatusBadge,
  StatCard,
  fa,
} from '@/components/display';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { systemHealth } from '@/lib/queries';

export const metadata = { title: 'سلامت سیستم' };

const TRIGGER: Record<string, string> = {
  SCHEDULED: 'زمان‌بندی GitHub',
  WORKFLOW_DISPATCH: 'اجرای دستی GitHub',
  CONTINUOUS: 'ورکر دائمی',
  LOCAL_ONCE: 'اجرای محلی',
  DASHBOARD: 'داشبورد',
};
const NEON_FREE_BYTES = 512 * 1024 * 1024;
const mb = (b: number) => `${fa(Math.round((b / 1024 / 1024) * 10) / 10)} MB`;

export default async function HealthPage() {
  const h = await systemHealth();
  if (!h.dbOk) {
    return (
      <>
        <PageHeader title="سلامت سیستم" />
        <Alert variant="destructive">
          <Database className="size-4" />
          <AlertTitle>پایگاه داده در دسترس نیست</AlertTitle>
          <AlertDescription>اتصال DATABASE_URL را بررسی کنید.</AlertDescription>
        </Alert>
      </>
    );
  }
  const workerLate = h.minutesSinceLastRun === null || h.minutesSinceLastRun > 35;
  return (
    <>
      <PageHeader
        title="سلامت سیستم"
        description="اجرای زمان‌بندی‌شده GitHub Actions بهترین‌تلاش است: ممکن است با تأخیر اجرا شود یا در ساعات شلوغ رد شود."
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="برنامه وب" value="فعال" hint="این صفحه از سرور پاسخ داد" icon={Activity} />
        <StatCard
          label="پایگاه داده"
          value="متصل"
          hint={`تأخیر ${fa(h.dbLatencyMs)} میلی‌ثانیه`}
          icon={Database}
        />
        <StatCard
          label="آخرین اجرای ورکر"
          value={h.lastRun ? <Relative value={h.lastRun.startedAt} /> : 'هرگز'}
          hint={h.lastRun ? TRIGGER[h.lastRun.trigger] : 'ورکر هنوز اجرا نشده'}
          icon={Clock}
        />
        <StatCard
          label="صف اعلان"
          value={fa(h.pendingOutbox)}
          hint={`${fa(h.failedOutbox)} ناموفق`}
          icon={Send}
        />
      </div>

      {(workerLate || h.missedGaps > 0 || h.overdueTargets > 0) && (
        <Alert className="mt-6 border-amber-300 bg-amber-50 text-amber-900">
          <Timer className="size-4" />
          <AlertTitle>تأخیر در اجرای ورکر</AlertTitle>
          <AlertDescription className="text-amber-900">
            {workerLate && <p>بیش از ۳۵ دقیقه از آخرین اجرای ورکر گذشته است (زمان‌بندی: هر ۱۵ دقیقه).</p>}
            {h.missedGaps > 0 && (
              <p>
                {fa(h.missedGaps)} وقفه بیش از ۳۵ دقیقه بین اجراهای زمان‌بندی‌شده اخیر (بیشترین:{' '}
                {fa(h.maxGapMinutes)} دقیقه).
              </p>
            )}
            {h.overdueTargets > 0 && (
              <p>{fa(h.overdueTargets)} بررسی بیش از ۴۵ دقیقه عقب افتاده است (در اجرای بعدی انجام می‌شود).</p>
            )}
            <p>
              برای بازیابی، workflow «Monitor» را دستی از تب Actions اجرا کنید یا وضعیت فعال بودن زمان‌بندی را
              بررسی کنید.
            </p>
          </AlertDescription>
        </Alert>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">اجراهای اخیر ورکر</CardTitle>
            <CardDescription>
              زمان زمان‌بندی‌شده، شروع واقعی و پایان واقعی جداگانه ثبت می‌شوند. اجراهای با تأخیر بیش از ۱۰
              دقیقه: {fa(h.delayedRuns)}
            </CardDescription>
          </CardHeader>
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>محرک</TableHead>
                  <TableHead>زمان‌بندی</TableHead>
                  <TableHead>شروع</TableHead>
                  <TableHead>تأخیر</TableHead>
                  <TableHead>مدت</TableHead>
                  <TableHead>نتیجه</TableHead>
                  <TableHead>بررسی‌ها</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {h.runs.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="text-xs">
                      {TRIGGER[r.trigger]}
                      {r.githubRunId && (
                        <span className="ltr block text-muted-foreground">#{r.githubRunId}</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <DateTime value={r.scheduledFor} />
                    </TableCell>
                    <TableCell>
                      <DateTime value={r.startedAt} />
                    </TableCell>
                    <TableCell>
                      {r.delayMs !== null ? `${fa(Math.round(r.delayMs / 60_000))} د` : '—'}
                    </TableCell>
                    <TableCell>
                      {r.durationMs !== null ? `${fa(Math.round(r.durationMs / 1000))} ث` : '—'}
                    </TableCell>
                    <TableCell>
                      <RunStatusBadge status={r.status} />
                    </TableCell>
                    <TableCell className="text-xs">
                      {fa(r.successfulChecks)}✓ {fa(r.failedChecks)}✗ {fa(r.skippedChecks)}↷
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">ارائه‌دهندگان</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm">
                {h.providers.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2">
                    <span>
                      {p.name}
                      {p.consecutiveFailures > 0 && (
                        <span className="text-xs text-destructive">
                          {' '}
                          · {fa(p.consecutiveFailures)} خطای پیاپی
                        </span>
                      )}
                    </span>
                    <ProviderStatusBadge status={p.healthStatus} />
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <HardDrive className="size-4" /> فضای ذخیره‌سازی
              </CardTitle>
              <CardDescription>سهم Neon Free حدود ۰٫۵ گیگابایت است.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {h.storage ? (
                <>
                  <div>
                    <div className="mb-1 flex justify-between">
                      <span>کل پایگاه داده</span>
                      <span>{mb(h.storage.databaseBytes)}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded bg-muted">
                      <div
                        className="h-full bg-primary"
                        style={{
                          width: `${Math.min(100, (h.storage.databaseBytes / NEON_FREE_BYTES) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                  <ul className="space-y-1 text-xs text-muted-foreground">
                    {h.storage.tables.slice(0, 8).map((t) => (
                      <li key={t.table} className="flex justify-between">
                        <span className="ltr">{t.table}</span>
                        <span>
                          {mb(t.bytes)} · ~{fa(t.approxRows)} ردیف
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-muted-foreground">
                    نگهداری: موجودی {fa(h.settings.availabilityRetentionDays)} روز، بررسی‌ها{' '}
                    {fa(h.settings.executionRetentionDays)} روز، اعلان‌ها{' '}
                    {fa(h.settings.notificationRetentionDays)} روز.
                  </p>
                </>
              ) : (
                <p className="text-muted-foreground">گزارش فضا در دسترس نیست.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
