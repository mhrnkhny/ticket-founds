'use client';

import { Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { api, useAction } from '@/hooks/use-api';

export function RetryButton({ id }: { id: string }) {
  const { run, pending } = useAction();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={!!pending}
      onClick={() =>
        run(
          'retry',
          () => api(`/api/v1/notifications/${id}/retry`, { method: 'POST' }),
          'دوباره در صف ارسال قرار گرفت',
        )
      }
    >
      {pending ? <Loader2 className="animate-spin" /> : <RotateCcw />} ارسال مجدد
    </Button>
  );
}
