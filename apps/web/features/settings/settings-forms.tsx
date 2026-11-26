'use client';

import { type AppSettings, CHECK_INTERVALS, appSettingsSchema, telegramSettingsSchema } from '@tm/contracts';
import { CheckCircle2, Loader2, Search, Send, Users, XCircle } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { api, useAction } from '@/hooks/use-api';

export function TelegramSettings({
  tokenConfigured,
  chatId,
}: {
  tokenConfigured: boolean;
  chatId: string | null;
}) {
  const { run, pending } = useAction();
  const [value, setValue] = useState(chatId ?? '');
  const [error, setError] = useState<string | null>(null);
  return (
    <Card>
      <CardHeader>
        <CardTitle>تلگرام</CardTitle>
        <CardDescription>
          توکن ربات فقط از متغیر محیطی TELEGRAM_BOT_TOKEN خوانده می‌شود. شناسه چت را اینجا تنظیم کنید.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="flex items-center gap-2 text-sm">
          {tokenConfigured ? (
            <CheckCircle2 className="size-4 text-emerald-600" />
          ) : (
            <XCircle className="size-4 text-destructive" />
          )}
          {tokenConfigured ? 'توکن ربات تنظیم شده است' : 'توکن ربات تنظیم نشده است (DEPLOYMENT.md را ببینید)'}
        </p>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = telegramSettingsSchema.safeParse({ chatId: value });
            if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'نامعتبر');
            setError(null);
            void run(
              'save',
              () => api('/api/v1/settings/telegram', { method: 'PUT', body: parsed.data }),
              'شناسه چت ذخیره شد',
            );
          }}
        >
          <Label htmlFor="chatId">شناسه چت (Chat ID)</Label>
          <div className="flex gap-2">
            <Input
              id="chatId"
              dir="ltr"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="123456789 یا @channel"
            />
            <Button type="submit" variant="secondary" disabled={!!pending}>
              ذخیره
            </Button>
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
        </form>
        <GroupPicker
          disabled={!tokenConfigured}
          onPick={(id) => {
            setValue(id);
            void run(
              'save',
              () => api('/api/v1/settings/telegram', { method: 'PUT', body: { chatId: id } }),
              'گفتگو انتخاب شد',
            );
          }}
        />
        <Button
          variant="outline"
          disabled={!!pending || !tokenConfigured}
          onClick={() =>
            run('test', () => api('/api/v1/telegram/test', { method: 'POST' }), 'پیام آزمایشی ارسال شد')
          }
        >
          {pending === 'test' ? <Loader2 className="animate-spin" /> : <Send />} ارسال پیام آزمایشی
        </Button>
      </CardContent>
    </Card>
  );
}

interface Chat {
  id: string;
  title: string;
  type: 'private' | 'group' | 'supergroup' | 'channel';
}
const CHAT_TYPE: Record<Chat['type'], string> = {
  private: 'شخصی',
  group: 'گروه',
  supergroup: 'سوپرگروه',
  channel: 'کانال',
};

/** Lists chats the bot recently saw so a group can be chosen without hunting for its numeric id. */
function GroupPicker({ disabled, onPick }: { disabled: boolean; onPick: (id: string) => void }) {
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [loading, setLoading] = useState(false);
  return (
    <div className="space-y-3 rounded-lg border border-dashed p-3">
      <p className="flex items-center gap-2 text-sm font-medium">
        <Users className="size-4" /> ارسال به گروه
      </p>
      <ol className="list-inside list-decimal space-y-1 text-xs text-muted-foreground">
        <li>ربات را به گروه اضافه کنید (Add member).</li>
        <li>دکمه‌ی «یافتن گفتگوها» را بزنید و گروه را انتخاب کنید.</li>
        <li>با «ارسال پیام آزمایشی» بررسی کنید که پیام در گروه می‌رسد.</li>
      </ol>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={disabled || loading}
        onClick={async () => {
          setLoading(true);
          try {
            setChats(await api<Chat[]>('/api/v1/telegram/chats'));
          } catch (e) {
            toast.error(e instanceof Error ? e.message : 'خطا');
          } finally {
            setLoading(false);
          }
        }}
      >
        {loading ? <Loader2 className="animate-spin" /> : <Search />} یافتن گفتگوها
      </Button>
      {chats && chats.length === 0 && (
        <p className="text-xs text-muted-foreground">
          گفتگویی پیدا نشد. ربات را به گروه اضافه کنید (یا در گروه پیامی بفرستید) و دوباره امتحان کنید.
        </p>
      )}
      {chats && chats.length > 0 && (
        <ul className="divide-y rounded-md border text-sm">
          {chats.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-2 p-2">
              <span className="min-w-0">
                <span className="block truncate font-medium">{c.title}</span>
                <span className="text-xs text-muted-foreground">
                  {CHAT_TYPE[c.type]} · <span className="ltr">{c.id}</span>
                </span>
              </span>
              <Button type="button" size="sm" variant="outline" onClick={() => onPick(c.id)}>
                انتخاب
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AppSettingsForm({ initial }: { initial: AppSettings }) {
  const { run, pending } = useAction();
  const [s, setS] = useState(initial);
  const num = (k: keyof AppSettings) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setS({ ...s, [k]: Number(e.target.value) });
  return (
    <Card>
      <CardHeader>
        <CardTitle>پیش‌فرض‌ها و نگهداری داده</CardTitle>
        <CardDescription>پاک‌سازی خودکار روزی یک بار توسط ورکر انجام می‌شود.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = appSettingsSchema.safeParse(s);
            if (!parsed.success) return void toast.error('مقادیر نامعتبر است');
            void run(
              'save',
              () => api('/api/v1/settings', { method: 'PUT', body: parsed.data }),
              'تنظیمات ذخیره شد',
            );
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="interval">بازه پیش‌فرض بررسی (دقیقه)</Label>
              <select
                id="interval"
                className="h-9 w-full rounded-md border bg-card px-3 text-sm"
                value={s.defaultCheckIntervalMinutes}
                onChange={num('defaultCheckIntervalMinutes') as never}
              >
                {CHECK_INTERVALS.map((m) => (
                  <option key={m} value={m}>
                    {m.toLocaleString('fa-IR')}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="ret-a">نگهداری تاریخچه موجودی (روز)</Label>
              <Input
                id="ret-a"
                type="number"
                min={1}
                max={90}
                dir="ltr"
                value={s.availabilityRetentionDays}
                onChange={num('availabilityRetentionDays')}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ret-e">نگهداری لاگ بررسی‌ها (روز)</Label>
              <Input
                id="ret-e"
                type="number"
                min={1}
                max={30}
                dir="ltr"
                value={s.executionRetentionDays}
                onChange={num('executionRetentionDays')}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ret-n">نگهداری اعلان‌ها (روز)</Label>
              <Input
                id="ret-n"
                type="number"
                min={1}
                max={90}
                dir="ltr"
                value={s.notificationRetentionDays}
                onChange={num('notificationRetentionDays')}
              />
            </div>
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="partial">اعلان موجودی ناقص به‌صورت پیش‌فرض</Label>
            <Switch
              id="partial"
              checked={s.defaultNotifyPartial}
              onCheckedChange={(v) => setS({ ...s, defaultNotifyPartial: v })}
            />
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="health">هشدار تلگرام برای وقفه طولانی ورکر</Label>
            <Switch
              id="health"
              checked={s.workerHealthAlerts}
              onCheckedChange={(v) => setS({ ...s, workerHealthAlerts: v })}
            />
          </div>
          <div className="space-y-3 rounded-lg border border-dashed p-3">
            <div className="flex items-center justify-between">
              <Label htmlFor="summary">گزارش روزانه در تلگرام</Label>
              <Switch
                id="summary"
                checked={s.dailySummary}
                onCheckedChange={(v) => setS({ ...s, dailySummary: v })}
              />
            </div>
            {s.dailySummary && (
              <div className="flex items-center gap-2">
                <Label htmlFor="summary-hour" className="shrink-0">
                  ارسال بعد از ساعت
                </Label>
                <select
                  id="summary-hour"
                  className="h-9 rounded-md border bg-card px-3 text-sm"
                  value={s.dailySummaryHour}
                  onChange={(e) => setS({ ...s, dailySummaryHour: Number(e.target.value) })}
                >
                  {Array.from({ length: 24 }, (_, h) => (
                    <option key={h} value={h}>
                      {`${String(h).padStart(2, '0')}:۰۰`.replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]!)}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-muted-foreground">به وقت تهران</span>
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              هر روز یک پیام کوتاه: تعداد بررسی‌ها، وضعیت درخواست‌ها و خطاها؛ تا سکوت ربات با خرابی اشتباه
              گرفته نشود.
            </p>
          </div>
          <Button type="submit" disabled={!!pending}>
            {pending === 'save' && <Loader2 className="animate-spin" />} ذخیره
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
