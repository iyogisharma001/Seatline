import Link from 'next/link';
import { getCurrentUser } from '@/lib/auth';
import { LogoutButton } from './LogoutButton';

export async function Header() {
  const user = await getCurrentUser();
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/80 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
        <Link href="/" className="flex items-center gap-2 font-display text-lg font-bold tracking-tight">
          <span aria-hidden className="grid h-7 w-7 place-items-center rounded-lg bg-accent text-sm text-black">S</span>
          Stagepass
        </Link>
        <nav className="flex items-center gap-1 text-sm">
          <Link href="/" className="rounded-full px-3 py-1.5 text-zinc-300 hover:bg-white/5">Events</Link>
          {user && <Link href="/tickets" className="rounded-full px-3 py-1.5 text-zinc-300 hover:bg-white/5">My tickets</Link>}
          {user?.role === 'ADMIN' && (
            <Link href="/admin" className="rounded-full px-3 py-1.5 text-accent hover:bg-accent/10">Admin</Link>
          )}
          {user ? (
            <div className="ml-2 flex items-center gap-2 border-l border-line pl-3">
              <span className="hidden text-muted sm:inline">{user.name}</span>
              <LogoutButton />
            </div>
          ) : (
            <Link href="/login" className="btn-primary ml-2 !py-1.5">Sign in</Link>
          )}
        </nav>
      </div>
    </header>
  );
}
