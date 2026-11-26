'use client';

import {
  Activity,
  Bell,
  History,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Plug,
  Settings,
  Ticket,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { authClient } from '@/lib/auth-client';
import { cn } from '@/lib/utils';

const ITEMS = [
  { href: '/', label: 'نمای کلی', icon: LayoutDashboard },
  { href: '/requests', label: 'درخواست‌های پایش', icon: ListChecks },
  { href: '/availability', label: 'تاریخچه موجودی', icon: History },
  { href: '/notifications', label: 'اعلان‌ها', icon: Bell },
  { href: '/providers', label: 'ارائه‌دهندگان', icon: Plug },
  { href: '/health', label: 'سلامت سیستم', icon: Activity },
  { href: '/settings', label: 'تنظیمات', icon: Settings },
];

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-1" aria-label="ناوبری اصلی">
      {ITEMS.map(({ href, label, icon: Icon }) => {
        const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors',
              active
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            <Icon className="size-4" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

function SignOut() {
  const router = useRouter();
  return (
    <Button
      variant="ghost"
      className="w-full justify-start gap-3 text-muted-foreground"
      onClick={async () => {
        await authClient.signOut();
        router.replace('/login');
        router.refresh();
      }}
    >
      <LogOut className="size-4" />
      خروج
    </Button>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2 px-2 font-bold">
      <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
        <Ticket className="size-4" />
      </span>
      Ticket Monitor
    </Link>
  );
}

export function Sidebar({ email }: { email: string }) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 border-l bg-card p-4 lg:flex">
      <Brand />
      <NavLinks />
      <div className="mt-auto space-y-2 border-t pt-4">
        <p className="ltr truncate px-3 text-xs text-muted-foreground">{email}</p>
        <SignOut />
      </div>
    </aside>
  );
}

export function MobileNav({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="lg:hidden">
      <header className="sticky top-0 z-30 flex items-center justify-between border-b bg-card/95 px-4 py-3 backdrop-blur">
        <Brand />
        <Button
          variant="ghost"
          size="icon"
          aria-label="منو"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X /> : <Menu />}
        </Button>
      </header>
      {open && (
        <div className="fixed inset-x-0 top-[57px] bottom-0 z-20 space-y-4 overflow-y-auto bg-card p-4">
          <NavLinks onNavigate={() => setOpen(false)} />
          <div className="border-t pt-4">
            <p className="ltr truncate px-3 pb-2 text-xs text-muted-foreground">{email}</p>
            <SignOut />
          </div>
        </div>
      )}
    </div>
  );
}
