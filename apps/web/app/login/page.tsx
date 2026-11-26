import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/session';
import { LoginForm } from './login-form';

export const metadata = { title: 'ورود' };
export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  if (await getSessionUser()) redirect('/');
  if ((await db().user.count()) === 0) redirect('/setup');
  return (
    <main className="grid min-h-dvh place-items-center bg-gradient-to-b from-accent to-background p-4">
      <LoginForm />
    </main>
  );
}
