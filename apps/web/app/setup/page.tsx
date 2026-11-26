import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { SetupForm } from './setup-form';

export const metadata = { title: 'راه‌اندازی' };
export const dynamic = 'force-dynamic';

export default async function SetupPage() {
  if ((await db().user.count()) > 0) redirect('/login');
  return (
    <main className="grid min-h-dvh place-items-center bg-gradient-to-b from-accent to-background p-4">
      <SetupForm />
    </main>
  );
}
