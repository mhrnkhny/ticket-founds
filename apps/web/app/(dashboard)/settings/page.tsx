import { PageHeader } from '@/components/display';
import { AppSettingsForm, TelegramSettings } from '@/features/settings/settings-forms';
import { systemHealth } from '@/lib/queries';
import { getSessionUser } from '@/lib/session';

export const metadata = { title: 'تنظیمات' };

export default async function SettingsPage() {
  const [h, user] = await Promise.all([systemHealth(), getSessionUser()]);
  if (!h.dbOk) throw new Error('database unavailable');
  return (
    <>
      <PageHeader title="تنظیمات" />
      <div className="grid gap-6 lg:grid-cols-2">
        <TelegramSettings tokenConfigured={h.telegram.tokenConfigured} chatId={h.telegram.chatId} />
        <AppSettingsForm initial={h.settings} />
        <div className="space-y-2 rounded-xl border bg-card p-6 text-sm lg:col-span-2">
          <h2 className="font-semibold">امنیت و سیستم</h2>
          <ul className="list-inside list-disc space-y-1 text-muted-foreground">
            <li>
              حساب مدیر: <span className="ltr">{user?.email}</span> — ثبت‌نام عمومی غیرفعال است.
            </li>
            <li>
              نشست‌ها در پایگاه داده ذخیره و پس از ۷ روز منقضی می‌شوند؛ کوکی‌ها HttpOnly و در HTTPS امن هستند.
            </li>
            <li>
              ورود به ۵ تلاش در ۵ دقیقه محدود است. همه درخواست‌های تغییر‌دهنده باید از همین مبدأ ارسال شوند
              (CSRF).
            </li>
            <li>
              توکن ربات تلگرام و رشته‌های اتصال فقط در متغیرهای محیطی نگهداری می‌شوند و در لاگ‌ها حذف می‌شوند.
            </li>
            <li>
              منطقه زمانی نمایش: Asia/Tehran (تقویم شمسی). همه زمان‌ها در پایگاه داده به UTC ذخیره می‌شوند.
            </li>
          </ul>
        </div>
      </div>
    </>
  );
}
