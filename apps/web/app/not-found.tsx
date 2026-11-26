import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-8 text-center">
      <div className="space-y-3">
        <p className="text-5xl font-bold text-muted-foreground">۴۰۴</p>
        <p>صفحه موردنظر پیدا نشد.</p>
        <Link href="/" className="text-primary hover:underline">
          بازگشت به داشبورد
        </Link>
      </div>
    </main>
  );
}
