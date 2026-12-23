import { redirect } from 'next/navigation';
import { getCurrentUser, type SessionUser } from './auth';

/** For server pages: send signed-out visitors to /login and back afterwards. */
export async function pageUser(next: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  return user;
}

export async function pageAdmin(next: string): Promise<SessionUser> {
  const user = await pageUser(next);
  if (user.role !== 'ADMIN') redirect('/');
  return user;
}
