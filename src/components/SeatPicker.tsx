'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { SeatView } from '@/lib/booking';

const money = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);

type Props = {
  eventId: string;
  slug: string;
  initialSeats: SeatView[];
  maxPerOrder: number;
  feeCents: number;
  holdMinutes: number;
  signedIn: boolean;
  onSale: boolean;
};

export function SeatPicker({ eventId, slug, initialSeats, maxPerOrder, feeCents, holdMinutes, signedIn, onSale }: Props) {
  const router = useRouter();
  const [seats, setSeats] = useState(initialSeats);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(initialSeats.filter((s) => s.status === 'MINE').map((s) => s.id)));
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/events/${eventId}/seats`, { cache: 'no-store' });
    if (!res.ok) return;
    const data: { seats: SeatView[] } = await res.json();
    setSeats(data.seats);
    setSelected((prev) => {
      const byId = new Map(data.seats.map((s) => [s.id, s]));
      const lost = [...prev].filter((id) => !['AVAILABLE', 'MINE'].includes(byId.get(id)?.status ?? ''));
      if (!lost.length) return prev;
      setNotice(`${lost.map((id) => byId.get(id)?.label).join(', ')} just sold. We removed it from your selection.`);
      return new Set([...prev].filter((id) => !lost.includes(id)));
    });
  }, [eventId]);

  // Live availability: poll while the tab is visible.
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') void refresh(); };
    const timer = setInterval(tick, 4000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [refresh]);

  const rows = useMemo(() => {
    const map = new Map<string, SeatView[]>();
    for (const s of seats) map.set(s.row, [...(map.get(s.row) ?? []), s]);
    return [...map.entries()];
  }, [seats]);
  const perRow = rows[0]?.[1].length ?? 0;

  const chosen = seats.filter((s) => selected.has(s.id));
  const subtotal = chosen.reduce((sum, s) => sum + s.priceCents, 0);
  const fees = chosen.length * feeCents;
  const prices = [...new Set(seats.map((s) => `${s.tier}:${s.priceCents}`))].map((k) => k.split(':'));

  function toggle(seat: SeatView) {
    setError(null);
    setNotice(null);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(seat.id)) next.delete(seat.id);
      else if (next.size >= maxPerOrder) setNotice(`You can pick up to ${maxPerOrder} seats per order.`);
      else next.add(seat.id);
      return next;
    });
  }

  async function hold() {
    if (!signedIn) {
      router.push(`/login?next=${encodeURIComponent(`/events/${slug}`)}`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ eventId, seatIds: [...selected] }),
      });
      const data = await res.json();
      if (res.status === 401) return router.push(`/login?next=${encodeURIComponent(`/events/${slug}`)}`);
      if (!res.ok) {
        setError(data.error?.message ?? 'Could not hold those seats.');
        await refresh();
        return;
      }
      router.push(`/checkout/${data.order.id}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="card overflow-x-auto p-5 sm:p-8">
        <div className="mx-auto mb-10 w-3/4 rounded-b-[50%] border-t-4 border-accent/70 pt-2 text-center text-[11px] font-semibold tracking-[0.4em] text-muted">
          STAGE
        </div>
        <div className="mx-auto w-max space-y-1.5" role="group" aria-label="Seat map">
          {rows.map(([row, rowSeats]) => (
            <div key={row} className="flex items-center gap-1.5" role="group" aria-label={`Row ${row}`}>
              <span className="w-6 text-right text-[11px] text-muted">{row}</span>
              {rowSeats.map((s, i) => {
                const isSel = selected.has(s.id);
                const free = s.status === 'AVAILABLE' || s.status === 'MINE';
                const premium = s.tier === 'PREMIUM';
                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={!free || !onSale}
                    onClick={() => toggle(s)}
                    title={`${s.label} · ${premium ? 'Premium' : 'Standard'} · ${money(s.priceCents)}${free ? '' : ' · taken'}`}
                    aria-label={`Seat ${s.label}, ${free ? money(s.priceCents) : 'unavailable'}`}
                    aria-pressed={isSel}
                    data-seat={s.label}
                    className={[
                      'h-6 w-6 rounded-t-lg rounded-b-sm text-[9px] font-semibold transition',
                      i === Math.floor(perRow / 2) ? 'ml-4' : '',
                      isSel
                        ? 'bg-accent text-black ring-2 ring-accent/40 scale-110'
                        : free
                          ? premium
                            ? 'bg-fuchsia-400/25 text-fuchsia-100 hover:bg-fuchsia-400/60'
                            : 'bg-sky-400/20 text-sky-100 hover:bg-sky-400/50'
                          : s.status === 'HELD'
                            ? 'cursor-not-allowed bg-zinc-600/40 text-transparent [background-image:repeating-linear-gradient(45deg,transparent_0_3px,rgba(255,255,255,.08)_3px_6px)]'
                            : 'cursor-not-allowed bg-zinc-800 text-transparent',
                    ].join(' ')}
                  >
                    {s.number}
                  </button>
                );
              })}
              <span className="w-6 text-[11px] text-muted">{row}</span>
            </div>
          ))}
        </div>
        <div className="mt-8 flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs text-muted">
          {prices.map(([tier, cents]) => (
            <span key={tier} className="flex items-center gap-1.5">
              <i className={`h-3 w-3 rounded-sm ${tier === 'PREMIUM' ? 'bg-fuchsia-400/60' : 'bg-sky-400/50'}`} />
              {tier === 'PREMIUM' ? 'Premium' : 'Standard'} {money(Number(cents))}
            </span>
          ))}
          <span className="flex items-center gap-1.5"><i className="h-3 w-3 rounded-sm bg-accent" />Selected</span>
          <span className="flex items-center gap-1.5"><i className="h-3 w-3 rounded-sm bg-zinc-600/60" />On hold</span>
          <span className="flex items-center gap-1.5"><i className="h-3 w-3 rounded-sm bg-zinc-800" />Sold</span>
        </div>
      </div>

      <aside className="card h-fit p-6 lg:sticky lg:top-24">
        <h2 className="font-display text-lg font-bold">Your seats</h2>
        {chosen.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Tap seats on the map. Up to {maxPerOrder} per order.</p>
        ) : (
          <ul className="mt-3 space-y-1.5 text-sm">
            {chosen.map((s) => (
              <li key={s.id} className="flex justify-between">
                <span>
                  {s.label} <span className="text-muted">· {s.tier === 'PREMIUM' ? 'Premium' : 'Standard'}</span>
                </span>
                <span>{money(s.priceCents)}</span>
              </li>
            ))}
            <li className="flex justify-between border-t border-line pt-2 text-muted">
              <span>Booking fees</span><span>{money(fees)}</span>
            </li>
            <li className="flex justify-between font-semibold">
              <span>Total</span><span data-testid="total">{money(subtotal + fees)}</span>
            </li>
          </ul>
        )}
        {notice && <p className="mt-4 rounded-lg bg-accent/10 p-3 text-sm text-accent">{notice}</p>}
        {error && <p role="alert" className="mt-4 rounded-lg bg-bad/10 p-3 text-sm text-bad">{error}</p>}
        <button type="button" className="btn-primary mt-5 w-full" disabled={!chosen.length || busy || !onSale} onClick={hold}>
          {busy ? 'Holding seats…' : !onSale ? 'Not on sale' : chosen.length ? `Hold ${chosen.length} seat${chosen.length > 1 ? 's' : ''}` : 'Select seats'}
        </button>
        <p className="mt-3 text-center text-xs text-muted">
          Seats are reserved for you for {holdMinutes} minutes while you pay.
        </p>
      </aside>
    </div>
  );
}
