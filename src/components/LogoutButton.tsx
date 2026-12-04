'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

export function LogoutButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className="rounded-full px-3 py-1.5 text-zinc-300 hover:bg-white/5"
      onClick={() =>
        start(async () => {
          await fetch('/api/auth/logout', { method: 'POST' });
          router.push('/');
          router.refresh();
        })
      }
    >
      Sign out
    </button>
  );
}
