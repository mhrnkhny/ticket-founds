'use client';

import { Switch } from '@/components/ui/switch';
import { api, useAction } from '@/hooks/use-api';

export function ProviderToggle({
  id,
  enabled,
  disabled,
  name,
}: {
  id: string;
  enabled: boolean;
  disabled: boolean;
  name: string;
}) {
  const { run, pending } = useAction();
  return (
    <Switch
      aria-label={`فعال بودن ${name}`}
      checked={enabled}
      disabled={disabled || !!pending}
      onCheckedChange={(v) =>
        run(
          'toggle',
          () => api(`/api/v1/providers/${id}`, { method: 'PATCH', body: { enabled: v } }),
          v ? `${name} فعال شد` : `${name} غیرفعال شد`,
        )
      }
    />
  );
}
