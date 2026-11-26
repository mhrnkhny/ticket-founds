'use client';

import { Loader2, Pause, Pencil, Play, RefreshCw, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { api, useAction } from '@/hooks/use-api';

interface Summary {
  status: string;
  successfulChecks: number;
  failedChecks: number;
  notificationsSent: number;
}

export function RequestActions({
  id,
  status,
  compact = false,
}: {
  id: string;
  status: string;
  compact?: boolean;
}) {
  const { run, pending } = useAction();
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const base = `/api/v1/monitoring-requests/${id}`;
  const spin = (k: string, Icon: typeof Pause) =>
    pending === k ? <Loader2 className="animate-spin" /> : <Icon />;

  return (
    <div className="flex flex-wrap gap-2">
      {status !== 'EXPIRED' && (
        <Button
          size={compact ? 'sm' : 'default'}
          disabled={!!pending}
          onClick={() =>
            run(
              'check',
              async () => {
                const s = await api<Summary>(`${base}/check`, { method: 'POST' });
                return s;
              },
              'بررسی انجام شد؛ نتایج به‌روز شد',
            )
          }
        >
          {spin('check', RefreshCw)} بررسی اکنون
        </Button>
      )}
      {status === 'ACTIVE' && (
        <Button
          variant="outline"
          size={compact ? 'sm' : 'default'}
          disabled={!!pending}
          onClick={() => run('pause', () => api(`${base}/pause`, { method: 'POST' }), 'پایش متوقف شد')}
        >
          {spin('pause', Pause)} توقف
        </Button>
      )}
      {status === 'PAUSED' && (
        <Button
          variant="outline"
          size={compact ? 'sm' : 'default'}
          disabled={!!pending}
          onClick={() =>
            run('resume', () => api(`${base}/resume`, { method: 'POST' }), 'پایش از سر گرفته شد')
          }
        >
          {spin('resume', Play)} ادامه
        </Button>
      )}
      <Button variant="outline" size={compact ? 'sm' : 'default'} asChild>
        <Link href={`/requests/${id}/edit`}>
          <Pencil /> ویرایش
        </Link>
      </Button>
      <Button
        variant="outline"
        size={compact ? 'sm' : 'default'}
        className="text-destructive"
        disabled={!!pending}
        onClick={() => setConfirm(true)}
      >
        <Trash2 /> حذف
      </Button>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>حذف درخواست پایش؟</DialogTitle>
            <DialogDescription>
              تاریخچه بررسی‌ها، موجودی و اعلان‌های این درخواست هم حذف می‌شود. این کار برگشت‌پذیر نیست.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <Button variant="outline">انصراف</Button>
            </DialogClose>
            <Button
              variant="destructive"
              disabled={!!pending}
              onClick={async () => {
                const done = await run('delete', () => api(base, { method: 'DELETE' }), 'درخواست حذف شد');
                setConfirm(false);
                if (done) router.push('/requests');
              }}
            >
              {spin('delete', Trash2)} حذف
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
