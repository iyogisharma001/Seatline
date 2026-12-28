import Link from 'next/link';
import { getCurrentUser } from '@/lib/auth';
import { LogoutButton } from './LogoutButton';

export async function Header() {
  const user = await getCurrentUser();
  const admin = user?.role === 'ADMIN';
  // The default admin account is also called "Admin", which would repeat the link beside it.
  const nameRepeatsLink = admin && user.name.trim().toLowerCase() === 'admin';
  const item = 'py-2.5 whitespace-nowrap hover:underline';
  return (
    <header className="on-ink sticky top-0 z-30 bg-ink text-canvas">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 md:h-16 md:px-12">
        <Link href="/" className="display py-2.5 text-[0.9375rem] sm:text-xl">Seatline</Link>
        <nav aria-label="Main" className="flex items-center gap-3.5 text-[0.9375rem] sm:gap-7">
          {/* On a phone an admin has four links, so Events gives way: the logo goes to the same page. */}
          <Link href="/" className={`${item} ${admin ? 'max-sm:hidden' : ''}`}>Events</Link>
          {user && <Link href="/tickets" className={item}><span className="max-sm:hidden">My tickets</span><span className="sm:hidden">Tickets</span></Link>}
          {admin && <Link href="/admin" className={item}>Admin</Link>}
          {user ? (
            <>
              {!nameRepeatsLink && <span className="max-w-40 truncate text-line max-md:hidden">{user.name}</span>}
              <LogoutButton />
            </>
          ) : (
            <Link href="/login" className="btn-primary min-h-10 px-4">Sign in</Link>
          )}
        </nav>
      </div>
    </header>
  );
}
