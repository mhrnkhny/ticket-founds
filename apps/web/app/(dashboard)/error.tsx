'use client';

import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-xl border border-destructive/30 bg-destructive/5 p-10 text-center">
      <AlertTriangle className="size-8 text-destructive" />
      <div className="space-y-1">
        <p className="font-semibold">بارگذاری این صفحه با خطا مواجه شد</p>
        <p className="text-sm text-muted-foreground">
          ممکن است پایگاه داده در دسترس نباشد. {error.digest && <span className="ltr">({error.digest})</span>}
        </p>
      </div>
      <Button onClick={reset}>تلاش دوباره</Button>
    </div>
  );
}
