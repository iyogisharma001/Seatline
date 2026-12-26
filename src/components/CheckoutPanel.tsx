'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

function useCountdown(expiresAt: string) {
  const [left, setLeft] = useState(() => new Date(expiresAt).getTime() - Date.now());
  useEffect(() => {
    const t = setInterval(() => setLeft(new Date(expiresAt).getTime() - Date.now()), 250);
    return () => clearInterval(t);
  }, [expiresAt]);
  return Math.max(0, left);
}

export function CheckoutPanel({ orderId, expiresAt, totalLabel, holdMs, eventSlug }: {
  orderId: string; expiresAt: string; totalLabel: string; holdMs: number; eventSlug: string;
}) {
  const router = useRouter();
  const left = useCountdown(expiresAt);
  const expired = left <= 0;
  const [decline, setDecline] = useState(false);
  const [busy, setBusy] = useState<'pay' | 'cancel' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // One idempotency key per payment attempt: a network retry of the same click reuses it,
  // so the gateway can never charge twice for one intent.
  const attemptKey = useRef<string | null>(null);

  const mm = String(Math.floor(left / 60000)).padStart(2, '0');
  const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, '0');
  const pct = Math.min(100, (left / holdMs) * 100);

  async function pay() {
    setBusy('pay');
    setError(null);
    attemptKey.current ??= crypto.randomUUID();
    try {
      const res = await fetch(`/api/orders/${orderId}/pay`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': attemptKey.current },
        body: JSON.stringify({ simulateDecline: decline }),
      });
      const data = await res.json();
      if (res.ok && data.payment?.status === 'SUCCEEDED') {
        router.push(`/orders/${orderId}?new=1`);
        router.refresh();
        return;
      }
      attemptKey.current = null; // this attempt is finished; a retry is a new intent
      setError(data.payment?.failureReason ?? data.error?.message ?? 'Payment failed.');
      if (data.payment?.status === 'REFUNDED' || ['HOLD_EXPIRED', 'ORDER_CLOSED', 'NOT_ON_SALE'].includes(data.error?.code)) router.refresh();
    } catch {
      setError('Network problem. Your card was not charged twice. Press Pay again to retry safely.');
    } finally {
      setBusy(null);
    }
  }

  async function cancel() {
    setBusy('cancel');
    await fetch(`/api/orders/${orderId}`, { method: 'DELETE' });
    router.push(`/events/${eventSlug}`);
    router.refresh();
  }

  return (
    <div className="card p-6">
      <div className="flex items-center justify-between">
        <span className="font-semibold">Seats held for</span>
        <span data-testid="countdown" className={`display -mr-2 px-2 py-1 text-2xl tabular-nums ${left < 60_000 ? 'bg-accent-2' : ''}`}>
          {mm}:{ss}
        </span>
      </div>
      <div className="mt-3 h-3 bg-canvas inset-ring-2 inset-ring-ink">
        <div className={`h-full origin-left ${left < 60_000 ? 'bg-accent-2' : 'bg-accent'} inset-ring-2 inset-ring-ink`} style={{ transform: `scaleX(${pct / 100})` }} />
      </div>

      {expired ? (
        <div className="mt-6 space-y-4">
          <p className="notice-bad">Your hold expired and the seats went back on sale.</p>
          <button type="button" className="btn-primary w-full" onClick={() => router.push(`/events/${eventSlug}`)}>Pick seats again</button>
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          <div className="border-t border-line pt-4">
            <div className="font-semibold">Demo payment gateway</div>
            <p className="mt-1 text-sm text-muted">No card details needed and no money moves. Payments are approved unless you choose to simulate a decline.</p>
            <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-3">
              <input type="checkbox" checked={decline} onChange={(e) => setDecline(e.target.checked)} className="size-6 shrink-0 accent-ink" />
              Simulate a declined card
            </label>
          </div>
          {error && <p role="alert" className="notice-bad">{error}</p>}
          <button type="button" className="btn-primary w-full text-lg" disabled={!!busy} onClick={pay}>
            {busy === 'pay' ? 'Processing payment…' : `Pay ${totalLabel}`}
          </button>
          <button type="button" className="btn-ghost w-full" disabled={!!busy} onClick={cancel}>
            {busy === 'cancel' ? 'Releasing seats…' : 'Cancel and release seats'}
          </button>
        </div>
      )}
    </div>
  );
}
