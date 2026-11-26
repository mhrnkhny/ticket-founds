'use client';

import { Loader2, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { type SetupState, bootstrapAdmin } from './actions';

export function SetupForm() {
  const [state, setState] = useState<SetupState>({ ok: false });
  const [pending, startTransition] = useTransition();
  // onSubmit (not a form action) so React does not reset the inputs when the server returns an error.
  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(async () => setState(await bootstrapAdmin(state, data)));
  }
  if (state.ok) {
    return (
      <Card className="w-full max-w-md text-center">
        <CardHeader>
          <CardTitle>مدیر سیستم ایجاد شد</CardTitle>
          <CardDescription>اکنون ADMIN_BOOTSTRAP_SECRET را از محیط حذف کنید.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild className="w-full">
            <Link href="/login">ورود</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }
  return (
    <Card className="w-full max-w-md shadow-lg">
      <CardHeader>
        <span className="grid size-12 place-items-center rounded-xl bg-primary text-primary-foreground">
          <ShieldCheck />
        </span>
        <CardTitle className="text-xl">راه‌اندازی اولیه</CardTitle>
        <CardDescription>
          ایجاد حساب مدیر سیستم. این صفحه فقط تا زمانی که هیچ کاربری وجود ندارد و با کلید
          ADMIN_BOOTSTRAP_SECRET کار می‌کند.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">نام</Label>
            <Input id="name" name="name" required maxLength={80} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="email">ایمیل</Label>
            <Input id="email" name="email" type="email" dir="ltr" autoComplete="username" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">رمز عبور (حداقل ۱۲ کاراکتر)</Label>
            <Input
              id="password"
              name="password"
              type="password"
              dir="ltr"
              minLength={12}
              autoComplete="new-password"
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="secret">کلید راه‌اندازی</Label>
            <Input id="secret" name="secret" type="password" dir="ltr" autoComplete="off" required />
          </div>
          {state.error && (
            <Alert variant="destructive">
              <AlertDescription>{state.error}</AlertDescription>
            </Alert>
          )}
          <Button type="submit" className="w-full" disabled={pending}>
            {pending && <Loader2 className="animate-spin" />}
            ایجاد مدیر سیستم
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
