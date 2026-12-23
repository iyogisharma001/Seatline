'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { safeNextPath } from '@/lib/safe-next';

export function AuthForm({ mode, next }: { mode: 'login' | 'register'; next: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const safeNext = safeNextPath(next);

  async function submit(form: FormData) {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/auth/${mode}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(form)),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(data.error?.message ?? 'Something went wrong.');
    router.push(safeNext);
    router.refresh();
  }

  const other = mode === 'login' ? 'register' : 'login';
  const withNext = (path: string) => (safeNext !== '/' ? `${path}?next=${encodeURIComponent(safeNext)}` : path);

  return (
    <div className="mx-auto max-w-sm pt-16">
      <h1 className="font-display text-3xl font-extrabold tracking-tight">{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
      <p className="mt-2 text-sm text-muted">
        {mode === 'login' ? 'Sign in to hold seats and see your tickets.' : 'It takes ten seconds. Then pick your seats.'}
      </p>
      <form action={submit} className="card mt-8 space-y-4 p-6">
        {mode === 'register' && (
          <div><label className="label" htmlFor="name">Name</label><input id="name" name="name" required minLength={2} className="input" autoComplete="name" /></div>
        )}
        <div><label className="label" htmlFor="email">Email</label><input id="email" name="email" type="email" required className="input" autoComplete="email" /></div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <input id="password" name="password" type="password" required minLength={mode === 'register' ? 8 : 1} className="input"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
        </div>
        {error && <p role="alert" className="rounded-lg bg-bad/10 p-3 text-sm text-bad">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
      </form>
      <p className="mt-5 text-center text-sm text-muted">
        {mode === 'login' ? 'New here?' : 'Already have an account?'}{' '}
        <Link href={withNext(`/${other}`)} className="text-accent hover:underline">{mode === 'login' ? 'Create an account' : 'Sign in'}</Link>
      </p>
      {mode === 'login' && (
        <p className="mt-6 rounded-xl border border-line p-3 text-center text-xs text-muted">
          Demo accounts: <code>fan@demo.test</code> / <code>fan-demo-123</code> · admin <code>admin@demo.test</code> / <code>admin-demo-123</code>
        </p>
      )}
    </div>
  );
}
