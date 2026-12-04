import Link from 'next/link';
import { pageAdmin } from '@/lib/page-auth';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await pageAdmin('/admin');
  return (
    <div className="pt-8">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-2xl font-extrabold tracking-tight">Admin console</h1>
        <nav className="flex gap-2">
          <Link href="/admin" className="chip">Overview</Link>
          <Link href="/admin/events/new" className="chip">New event</Link>
          <Link href="/admin/check-in" className="chip">Door check-in</Link>
        </nav>
      </div>
      {children}
    </div>
  );
}
