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
      className="cursor-pointer py-2.5 whitespace-nowrap hover:underline"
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
