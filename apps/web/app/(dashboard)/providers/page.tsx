import { TRANSPORT_LABELS } from '@tm/contracts';
import { DateTime, PageHeader, ProviderStatusBadge, Relative, fa } from '@/components/display';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ProviderToggle } from '@/features/providers/provider-toggle';
import { providersWithMetrics } from '@/lib/queries';
import { registry } from '@/lib/registry';

export const metadata = { title: 'ارائه‌دهندگان' };

const INTEGRATION: Record<string, string> = {
  OFFICIAL_API: 'API رسمی',
  PUBLIC_API: 'API عمومی مستند',
  WEBSITE_API: 'API عمومی وب‌سایت',
  BROWSER: 'مرورگر خودکار',
  NONE: 'بدون یکپارچه‌سازی',
};

export default async function ProvidersPage() {
  const providers = await providersWithMetrics();
  return (
    <>
      <PageHeader
        title="ارائه‌دهندگان"
        description="وضعیت هر ارائه‌دهنده بر اساس تأیید واقعی و سلامت زنده تعیین می‌شود؛ وجود کد آداپتور به معنای عملیاتی بودن نیست."
      />
      <div className="grid gap-4 md:grid-cols-2">
        {providers.map((p) => {
          const adapter = registry().get(p.slug);
          const unusable =
            !adapter ||
            adapter.verification.status === 'BLOCKED' ||
            adapter.verification.status === 'UNSUPPORTED';
          const m = p.metrics7d;
          return (
            <Card key={p.id} className={p.enabled ? '' : 'opacity-80'}>
              <CardHeader>
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <CardTitle className="flex items-center gap-2">
                      {p.name}
                      <ProviderStatusBadge status={p.healthStatus} />
                    </CardTitle>
                    <CardDescription className="ltr text-right">
                      <a
                        href={p.website}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:underline"
                      >
                        {p.website.replace(/^https?:\/\//, '')}
                      </a>
                    </CardDescription>
                  </div>
                  <ProviderToggle
                    id={p.id}
                    enabled={p.enabled}
                    disabled={unusable && !p.enabled}
                    name={p.name}
                  />
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <dl className="grid grid-cols-2 gap-y-1.5">
                  <dt className="text-muted-foreground">انواع سفر</dt>
                  <dd>{p.supportedTransportTypes.map((t) => TRANSPORT_LABELS[t]).join('، ')}</dd>
                  <dt className="text-muted-foreground">روش یکپارچه‌سازی</dt>
                  <dd>{INTEGRATION[p.integrationType]}</dd>
                  <dt className="text-muted-foreground">آخرین بررسی موفق</dt>
                  <dd>
                    <Relative value={p.lastSuccessfulCheckAt} />
                  </dd>
                  <dt className="text-muted-foreground">موفقیت ۷ روز</dt>
                  <dd>
                    {m.successRate === null
                      ? '—'
                      : `${fa(Math.round(m.successRate * 100))}٪ از ${fa(m.checks)} بررسی`}
                  </dd>
                  <dt className="text-muted-foreground">میانگین زمان پاسخ</dt>
                  <dd>
                    {m.avgDurationMs === null ? '—' : `${fa(Math.round(m.avgDurationMs / 100) / 10)} ثانیه`}
                  </dd>
                  <dt className="text-muted-foreground">تایم‌اوت / مسدود</dt>
                  <dd>
                    {fa(m.timeouts)} / {fa(m.blocked)}
                  </dd>
                  <dt className="text-muted-foreground">درخواست‌های متصل</dt>
                  <dd>{fa(p.targetCount)}</dd>
                  {p.circuitOpenUntil && p.circuitOpenUntil > new Date() && (
                    <>
                      <dt className="text-muted-foreground">مدارشکن باز تا</dt>
                      <dd>
                        <DateTime value={p.circuitOpenUntil} />
                      </dd>
                    </>
                  )}
                </dl>
                {p.lastErrorCode && (
                  <p className="rounded bg-destructive/5 p-2 text-xs text-destructive">
                    آخرین خطا (<Relative value={p.lastFailureAt} />
                    ): <span className="ltr font-mono">{p.lastErrorCode}</span> — {p.lastErrorMessage}
                  </p>
                )}
                <p className="rounded bg-muted p-2 text-xs leading-relaxed text-muted-foreground">
                  <span className="font-medium text-foreground">
                    یادداشت تأیید
                    {adapter?.verification.verifiedAt ? ` (${adapter.verification.verifiedAt})` : ''}:{' '}
                  </span>
                  <span className="ltr block text-left">{p.verificationNotes}</span>
                </p>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </>
  );
}
