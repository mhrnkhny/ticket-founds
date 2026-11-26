'use client';

import {
  CHECK_INTERVALS,
  type City,
  TRANSPORT_LABELS,
  type TransportType,
  createMonitoringRequestSchema,
  formatFaDate,
} from '@tm/contracts';
import { ArrowLeftRight, Bus, Loader2, Plane, TrainFront } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { ApiClientError, api } from '@/hooks/use-api';
import { cn } from '@/lib/utils';

export interface ProviderChoice {
  slug: string;
  name: string;
  usable: boolean;
  reason: string | null;
  transportTypes: TransportType[];
  supportedCities: Partial<Record<TransportType, string[]>>;
  reportsTrainCompartment: boolean;
  reportsWagonType: boolean;
}

export interface FormValues {
  title: string;
  transportType: TransportType;
  origin: string;
  destination: string;
  departureDate: string;
  roundTrip: boolean;
  returnDate: string;
  adults: number;
  children: number;
  infants: number;
  providerSlugs: string[];
  checkIntervalMinutes: number;
  priceMinToman: string;
  priceMaxToman: string;
  departureTimeFrom: string;
  departureTimeTo: string;
  trainCompartment: 'ANY' | 'FAMILY' | 'MEN' | 'WOMEN';
  trainWagon: 'ANY' | 'COMPARTMENT' | 'SALON';
  notifyPartial: boolean;
  partialMinSeats: number;
  notifyProviderErrors: boolean;
}

const ICONS: Record<TransportType, typeof Bus> = { TRAIN: TrainFront, FLIGHT: Plane, BUS: Bus };
const INTERVAL_LABEL = (m: number) =>
  m < 60 ? `هر ${m.toLocaleString('fa-IR')} دقیقه` : `هر ${(m / 60).toLocaleString('fa-IR')} ساعت`;

/** UI shape → API shape (prices are entered in Toman, stored in Rial). */
function toPayload(v: FormValues) {
  const rial = (t: string) => (t.trim() ? Math.round(Number(t.replace(/[,٬]/g, '')) * 10) : undefined);
  return {
    title: v.title.trim() || undefined,
    transportType: v.transportType,
    origin: v.origin,
    destination: v.destination,
    departureDate: v.departureDate,
    returnDate: v.roundTrip && v.returnDate ? v.returnDate : null,
    passengers: { adults: Number(v.adults), children: Number(v.children), infants: Number(v.infants) },
    providerSlugs: v.providerSlugs,
    checkIntervalMinutes: Number(v.checkIntervalMinutes),
    filters: {
      priceMin: rial(v.priceMinToman),
      priceMax: rial(v.priceMaxToman),
      departureTimeFrom: v.departureTimeFrom || undefined,
      departureTimeTo: v.departureTimeTo || undefined,
      trainCompartment:
        v.transportType === 'TRAIN' && v.trainCompartment !== 'ANY' ? v.trainCompartment : undefined,
      trainWagon: v.transportType === 'TRAIN' && v.trainWagon !== 'ANY' ? v.trainWagon : undefined,
    },
    notifications: {
      notifyPartial: v.notifyPartial,
      partialMinSeats: Number(v.partialMinSeats),
      notifyProviderErrors: v.notifyProviderErrors,
    },
  };
}

function FieldError({ errors, path }: { errors: Record<string, string>; path: string }) {
  const msg = errors[path];
  return msg ? (
    <p role="alert" className="text-xs text-destructive">
      {msg}
    </p>
  ) : null;
}

export function RequestForm({
  mode,
  requestId,
  defaults,
  providers,
  cities,
}: {
  mode: 'create' | 'edit';
  requestId?: string;
  defaults: FormValues;
  providers: ProviderChoice[];
  cities: City[];
}) {
  const router = useRouter();
  const { register, control, handleSubmit, setValue, getValues } = useForm<FormValues>({
    defaultValues: defaults,
  });
  const v = useWatch({ control }) as FormValues;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  const transport = v.transportType;
  const availableCities = useMemo(
    () => cities.filter((c) => c.modes.includes(transport)),
    [cities, transport],
  );
  const providerRows = providers
    .filter((p) => p.transportTypes.includes(transport))
    .map((p) => {
      const supported = p.supportedCities[transport] ?? [];
      const routeOk =
        (!v.origin || supported.includes(v.origin)) && (!v.destination || supported.includes(v.destination));
      return {
        ...p,
        selectable: p.usable && routeOk,
        why: !p.usable ? p.reason : routeOk ? null : 'این مسیر را پوشش نمی‌دهد',
      };
    });
  const selected = providerRows.filter((p) => v.providerSlugs?.includes(p.slug));
  const compartmentSupported = selected.length > 0 && selected.every((p) => p.reportsTrainCompartment);
  const wagonSupported = selected.length > 0 && selected.every((p) => p.reportsWagonType);
  const seats = Number(v.adults || 0) + Number(v.children || 0);

  function changeTransport(t: TransportType) {
    setValue('transportType', t);
    const ok = (id: string) => cities.find((c) => c.id === id)?.modes.includes(t);
    if (!ok(getValues('origin'))) setValue('origin', '');
    if (!ok(getValues('destination'))) setValue('destination', '');
    setValue(
      'providerSlugs',
      getValues('providerSlugs').filter((s) =>
        providers.find((p) => p.slug === s)?.transportTypes.includes(t),
      ),
    );
    if (t !== 'TRAIN') {
      setValue('trainCompartment', 'ANY');
      setValue('trainWagon', 'ANY');
    }
  }

  async function onSubmit(values: FormValues) {
    const payload = toPayload(values);
    // Drop selections that became unsupported after a route change.
    payload.providerSlugs = payload.providerSlugs.filter(
      (s) => providerRows.find((p) => p.slug === s)?.selectable,
    );
    const check = createMonitoringRequestSchema.safeParse(payload);
    if (!check.success) {
      setErrors(Object.fromEntries(check.error.issues.map((i) => [i.path.join('.'), i.message])));
      toast.error('لطفاً خطاهای فرم را برطرف کنید');
      return;
    }
    setErrors({});
    setPending(true);
    try {
      const saved = await api<{ id: string }>(
        mode === 'create' ? '/api/v1/monitoring-requests' : `/api/v1/monitoring-requests/${requestId}`,
        { method: mode === 'create' ? 'POST' : 'PATCH', body: payload },
      );
      toast.success(mode === 'create' ? 'درخواست پایش ایجاد شد' : 'تغییرات ذخیره شد');
      router.push(`/requests/${saved.id}`);
      router.refresh();
    } catch (e) {
      if (e instanceof ApiClientError && Array.isArray(e.details)) {
        setErrors(
          Object.fromEntries(
            (e.details as { path: (string | number)[]; message: string }[]).map((i) => [
              i.path.join('.'),
              i.message,
            ]),
          ),
        );
      }
      toast.error(e instanceof Error ? e.message : 'ذخیره ناموفق بود');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="grid gap-6 lg:grid-cols-3" noValidate>
      <div className="space-y-6 lg:col-span-2">
        <Card>
          <CardHeader>
            <CardTitle>سفر</CardTitle>
            <CardDescription>نوع سفر، مسیر و تاریخ</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div role="radiogroup" aria-label="نوع سفر" className="grid grid-cols-3 gap-3">
              {(['TRAIN', 'FLIGHT', 'BUS'] as const).map((t) => {
                const Icon = ICONS[t];
                return (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={transport === t}
                    onClick={() => changeTransport(t)}
                    className={cn(
                      'flex flex-col items-center gap-2 rounded-xl border p-4 text-sm transition-colors',
                      transport === t
                        ? 'border-primary bg-accent text-primary ring-2 ring-primary/20'
                        : 'hover:bg-accent/60',
                    )}
                  >
                    <Icon className="size-6" />
                    {TRANSPORT_LABELS[t]}
                  </button>
                );
              })}
            </div>

            <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
              <div className="space-y-2">
                <Label htmlFor="origin">مبدأ</Label>
                <Controller
                  control={control}
                  name="origin"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange} dir="rtl">
                      <SelectTrigger id="origin" className="w-full" aria-invalid={!!errors.origin}>
                        <SelectValue placeholder="انتخاب شهر" />
                      </SelectTrigger>
                      <SelectContent>
                        {availableCities.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.nameFa}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FieldError errors={errors} path="origin" />
              </div>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="جابه‌جایی مبدأ و مقصد"
                onClick={() => {
                  const o = getValues('origin');
                  setValue('origin', getValues('destination'));
                  setValue('destination', o);
                }}
              >
                <ArrowLeftRight />
              </Button>
              <div className="space-y-2">
                <Label htmlFor="destination">مقصد</Label>
                <Controller
                  control={control}
                  name="destination"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange} dir="rtl">
                      <SelectTrigger id="destination" className="w-full" aria-invalid={!!errors.destination}>
                        <SelectValue placeholder="انتخاب شهر" />
                      </SelectTrigger>
                      <SelectContent>
                        {availableCities
                          .filter((c) => c.id !== v.origin)
                          .map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {c.nameFa}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FieldError errors={errors} path="destination" />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="departureDate">تاریخ رفت</Label>
                <Input
                  id="departureDate"
                  type="date"
                  dir="ltr"
                  {...register('departureDate')}
                  aria-invalid={!!errors.departureDate}
                />
                {v.departureDate && /^\d{4}-\d{2}-\d{2}$/.test(v.departureDate) && (
                  <p className="text-xs text-muted-foreground">{formatFaDate(v.departureDate)}</p>
                )}
                <FieldError errors={errors} path="departureDate" />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="returnDate">تاریخ برگشت</Label>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Controller
                      control={control}
                      name="roundTrip"
                      render={({ field }) => (
                        <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} />
                      )}
                    />
                    رفت و برگشت
                  </label>
                </div>
                <Input
                  id="returnDate"
                  type="date"
                  dir="ltr"
                  disabled={!v.roundTrip}
                  {...register('returnDate')}
                />
                {v.roundTrip && v.returnDate && /^\d{4}-\d{2}-\d{2}$/.test(v.returnDate) && (
                  <p className="text-xs text-muted-foreground">{formatFaDate(v.returnDate)}</p>
                )}
                <FieldError errors={errors} path="returnDate" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>مسافران</CardTitle>
            <CardDescription>
              نوزاد (زیر ۲ سال) صندلی جداگانه نمی‌خواهد. صندلی موردنیاز: {seats.toLocaleString('fa-IR')}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-3">
            {(
              [
                ['adults', 'بزرگسال', 1],
                ['children', 'کودک', 0],
                ['infants', 'نوزاد', 0],
              ] as const
            ).map(([name, label, min]) => (
              <div key={name} className="space-y-2">
                <Label htmlFor={name}>{label}</Label>
                <Input
                  id={name}
                  type="number"
                  inputMode="numeric"
                  min={min}
                  max={9}
                  dir="ltr"
                  {...register(name, { valueAsNumber: true })}
                />
                <FieldError errors={errors} path={`passengers.${name}`} />
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>فیلترها</CardTitle>
            <CardDescription>
              فیلترها فقط روی اطلاعاتی اعمال می‌شوند که ارائه‌دهنده واقعاً گزارش می‌کند.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="priceMinToman">حداقل قیمت (تومان)</Label>
              <Input id="priceMinToman" inputMode="numeric" dir="ltr" {...register('priceMinToman')} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="priceMaxToman">حداکثر قیمت (تومان)</Label>
              <Input id="priceMaxToman" inputMode="numeric" dir="ltr" {...register('priceMaxToman')} />
              <FieldError errors={errors} path="filters.priceMax" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="departureTimeFrom">ساعت حرکت از</Label>
              <Input id="departureTimeFrom" type="time" dir="ltr" {...register('departureTimeFrom')} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="departureTimeTo">ساعت حرکت تا</Label>
              <Input id="departureTimeTo" type="time" dir="ltr" {...register('departureTimeTo')} />
            </div>
            {transport === 'TRAIN' && (
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="trainWagon">نوع واگن</Label>
                <Controller
                  control={control}
                  name="trainWagon"
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      dir="rtl"
                      disabled={!wagonSupported}
                    >
                      <SelectTrigger id="trainWagon" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ANY">فرقی ندارد</SelectItem>
                        <SelectItem value="COMPARTMENT">فقط کوپه‌ای</SelectItem>
                        <SelectItem value="SALON">فقط سالنی (اتوبوسی)</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
                <p className="text-xs text-muted-foreground">
                  با «فقط کوپه‌ای»، قطارهایی که نوع واگنشان مشخص نیست هم کنار گذاشته می‌شوند.
                </p>
                <FieldError errors={errors} path="filters.trainWagon" />
              </div>
            )}
            {transport === 'TRAIN' && (
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="trainCompartment">نوع سالن/کوپه (جنسیت)</Label>
                <Controller
                  control={control}
                  name="trainCompartment"
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      dir="rtl"
                      disabled={!compartmentSupported}
                    >
                      <SelectTrigger id="trainCompartment" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ANY">فرقی ندارد</SelectItem>
                        <SelectItem value="FAMILY">عادی / خانوادگی</SelectItem>
                        <SelectItem value="MEN">ویژه آقایان</SelectItem>
                        <SelectItem value="WOMEN">ویژه بانوان</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
                {!compartmentSupported && (
                  <p className="text-xs text-muted-foreground">
                    این فیلتر فقط وقتی فعال است که همه ارائه‌دهندگان انتخاب‌شده نوع کوپه را گزارش کنند
                    (مستربلیط، قاصدک ۲۴).
                  </p>
                )}
                <FieldError errors={errors} path="filters.trainCompartment" />
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>ارائه‌دهندگان</CardTitle>
            <CardDescription>
              فقط ارائه‌دهندگانی که {TRANSPORT_LABELS[transport]} را پشتیبانی می‌کنند.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Controller
              control={control}
              name="providerSlugs"
              render={({ field }) => (
                <>
                  {providerRows.map((p) => (
                    <label
                      key={p.slug}
                      className={cn(
                        'flex items-start gap-3 rounded-lg border p-3',
                        !p.selectable && 'opacity-60',
                      )}
                    >
                      <Checkbox
                        checked={field.value.includes(p.slug) && p.selectable}
                        disabled={!p.selectable}
                        onCheckedChange={(c) =>
                          field.onChange(
                            c === true ? [...field.value, p.slug] : field.value.filter((s) => s !== p.slug),
                          )
                        }
                      />
                      <span className="space-y-0.5">
                        <span className="block text-sm font-medium">{p.name}</span>
                        {p.why && <span className="block text-xs text-muted-foreground">{p.why}</span>}
                      </span>
                    </label>
                  ))}
                </>
              )}
            />
            <FieldError errors={errors} path="providerSlugs" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>زمان‌بندی و اعلان</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="checkIntervalMinutes">بازه بررسی</Label>
              <Controller
                control={control}
                name="checkIntervalMinutes"
                render={({ field }) => (
                  <Select
                    value={String(field.value)}
                    onValueChange={(x) => field.onChange(Number(x))}
                    dir="rtl"
                  >
                    <SelectTrigger id="checkIntervalMinutes" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CHECK_INTERVALS.map((m) => (
                        <SelectItem key={m} value={String(m)}>
                          {INTERVAL_LABEL(m)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <p className="text-xs text-muted-foreground">
                ورکر میزبانی‌شده هر ۱۵ دقیقه اجرا می‌شود (بهترین‌تلاش)؛ بازه‌ی کوتاه‌تر فقط با ورکر دائمی معنا
                دارد.
              </p>
            </div>
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="notifyPartial">اعلان موجودی ناقص</Label>
              <Controller
                control={control}
                name="notifyPartial"
                render={({ field }) => (
                  <Switch id="notifyPartial" checked={field.value} onCheckedChange={field.onChange} />
                )}
              />
            </div>
            {v.notifyPartial && (
              <div className="space-y-2">
                <Label htmlFor="partialMinSeats">حداقل صندلی برای اعلان ناقص</Label>
                <Input
                  id="partialMinSeats"
                  type="number"
                  min={1}
                  max={9}
                  dir="ltr"
                  {...register('partialMinSeats', { valueAsNumber: true })}
                />
                <FieldError errors={errors} path="notifications.partialMinSeats" />
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="notifyProviderErrors">اعلان خطای پیاپی ارائه‌دهنده</Label>
              <Controller
                control={control}
                name="notifyProviderErrors"
                render={({ field }) => (
                  <Switch id="notifyProviderErrors" checked={field.value} onCheckedChange={field.onChange} />
                )}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="title">عنوان (اختیاری)</Label>
              <Input id="title" maxLength={120} {...register('title')} />
            </div>
          </CardContent>
        </Card>

        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          {mode === 'create' ? 'ایجاد درخواست پایش' : 'ذخیره تغییرات'}
        </Button>
      </div>
    </form>
  );
}
