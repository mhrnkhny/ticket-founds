import { MobileNav, Sidebar } from '@/components/nav';
import { requireUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <div className="flex min-h-dvh">
      <Sidebar email={user.email} />
      <div className="min-w-0 flex-1">
        <MobileNav email={user.email} />
        <main className="mx-auto w-full max-w-7xl p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}
