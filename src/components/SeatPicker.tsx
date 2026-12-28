'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { SeatView } from '@/lib/booking';
import { money } from '@/lib/format';
import { clearPicks, loadPicks, savePicks } from '@/lib/saved-picks';

/** The most seats a phone can show side by side at a size that is easy to tap. */
const SEATS_PER_BLOCK = 10;

const canPick = (seat?: SeatView) => seat?.status === 'AVAILABLE' || seat?.status === 'MINE';

const lostNotice = (labels: string[]) => (labels.length === 1
  ? `Seat ${labels[0]} is no longer available, so we removed it from your selection.`
  : `Seats ${labels.join(', ')} are no longer available, so we removed them from your selection.`);

type Props = {
  eventId: string;
  slug: string;
  initialSeats: SeatView[];
  maxPerOrder: number;
  /** The event's own prices. Sold seats keep what their buyer paid, so they cannot supply the key. */
  prices: Record<SeatView['tier'], number>;
  feeCents: number;
  holdMinutes: number;
  signedIn: boolean;
  onSale: boolean;
};

export function SeatPicker({ eventId, slug, initialSeats, maxPerOrder, prices, feeCents, holdMinutes, signedIn, onSale }: Props) {
  const router = useRouter();
  const [seats, setSeats] = useState(initialSeats);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(initialSeats.filter((s) => s.status === 'MINE').map((s) => s.id)));
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Set once the buyer changes or restores a selection; until then there is nothing worth saving.
  const unsaved = useRef(false);

  const refresh = useCallback(async () => {
    let data: { seats: SeatView[] };
    try {
      const res = await fetch(`/api/events/${eventId}/seats`, { cache: 'no-store' });
      if (!res.ok) return;
      data = await res.json();
    } catch {
      return; // offline: the next poll tries again
    }
    setSeats(data.seats);
    setSelected((prev) => {
      const byId = new Map(data.seats.map((s) => [s.id, s]));
      const lost = [...prev].filter((id) => !canPick(byId.get(id)));
      if (!lost.length) return prev;
      setNotice(lostNotice(lost.map((id) => byId.get(id)?.label ?? id)));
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
  const firstRow = rows[0]?.[1] ?? [];
  const perRow = firstRow.length;

  // Phones show the hall one block at a time, so no seat is hidden off the edge or too small to tap.
  const blockSize = Math.ceil(perRow / Math.max(1, Math.ceil(perRow / SEATS_PER_BLOCK)));
  const blocks = Array.from({ length: blockSize ? Math.ceil(perRow / blockSize) : 0 }, (_, b) => firstRow.slice(b * blockSize, (b + 1) * blockSize));
  const [block, setBlock] = useState(() => {
    const mine = rows.flatMap(([, row]) => row.findIndex((s) => s.status === 'MINE')).find((i) => i >= 0);
    return mine === undefined ? 0 : Math.floor(mine / blockSize);
  });

  // Bring back seats picked before signing in, or before a reload.
  useEffect(() => {
    if (!onSale) return;
    const saved = new Set(loadPicks(eventId));
    const known = initialSeats.filter((s) => saved.has(s.id));
    if (!known.length) return;
    const kept = known.filter(canPick).slice(0, maxPerOrder);
    const lost = known.filter((s) => !canPick(s)).map((s) => s.label);
    unsaved.current = true;
    setSelected(new Set(kept.map((s) => s.id)));
    if (lost.length) setNotice(lostNotice(lost));
    if (kept.length) setBlock(Math.floor(initialSeats.filter((s) => s.row === kept[0].row).indexOf(kept[0]) / blockSize));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per visit; polling keeps the selection current afterwards
  }, [eventId]);

  useEffect(() => {
    if (unsaved.current) savePicks(eventId, [...selected]);
  }, [eventId, selected]);

  const chosen = seats.filter((s) => selected.has(s.id));
  const subtotal = chosen.reduce((sum, s) => sum + s.priceCents, 0);
  const fees = chosen.length * feeCents;
  const tiers = [...new Set(seats.map((s) => s.tier))];

  function toggle(seat: SeatView) {
    setError(null);
    setNotice(null);
    unsaved.current = true;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(seat.id)) next.delete(seat.id);
      else if (next.size >= maxPerOrder) setNotice(`You can pick up to ${maxPerOrder} seats per order.`);
      else next.add(seat.id);
      return next;
    });
  }

  function signInFirst() {
    savePicks(eventId, [...selected]);
    router.push(`/login?next=${encodeURIComponent(`/events/${slug}`)}`);
  }

  async function hold() {
    if (!signedIn) return signInFirst();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ eventId, seatIds: [...selected] }),
      });
      const data = await res.json();
      if (res.status === 401) return signInFirst();
      if (!res.ok) {
        setError(data.error?.message ?? 'Could not hold those seats.');
        await refresh();
        return;
      }
      unsaved.current = false;
      clearPicks(eventId);
      router.push(`/checkout/${data.order.id}`);
    } catch {
      setError('We couldn’t reach Seatline. Check your connection, then press Hold again. Your selection is still here.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-x-12 xl:grid-cols-[minmax(0,1fr)_21.5rem]">
      <section className="border-t-4 border-ink pt-4 md:pt-6" aria-labelledby="pick-seats">
        <h2 id="pick-seats" className="display mb-3 text-xl md:mb-5 md:text-2xl">Pick your seats</h2>
        <div className="mx-auto w-full xl:mx-0" style={{ maxWidth: `${perRow * 2.625 + 5}rem` }}>
          {blocks.length > 1 && (
            <div className="mb-3 grid auto-cols-fr grid-flow-col inset-ring-2 inset-ring-ink sm:hidden" role="group" aria-label="Part of the hall to show">
              {blocks.map((b, i) => (
                <button key={i} type="button" aria-pressed={i === block} onClick={() => setBlock(i)}
                  className={`min-h-11 cursor-pointer font-semibold ${i === block ? 'bg-ink text-canvas' : ''}`}>
                  Seats {b[0].number} to {b[b.length - 1].number}
                </button>
              ))}
            </div>
          )}
          <div className="mx-[calc(1.125rem+0.25rem)] mb-3 bg-ink py-1 text-center font-label font-semibold text-canvas sm:mx-7 sm:mb-4">Stage</div>
          <div className="space-y-1 sm:space-y-1.5" role="group" aria-label="Seat map">
            {rows.map(([row, rowSeats]) => (
              <div key={row} className="flex items-center gap-1 sm:gap-1.5" role="group" aria-label={`Row ${row}`}>
                <span className="w-4.5 shrink-0 text-center text-sm text-muted sm:w-5.5">{row}</span>
                {rowSeats.map((s, i) => {
                  const isSel = selected.has(s.id);
                  const free = s.status === 'AVAILABLE' || s.status === 'MINE';
                  const held = s.status === 'HELD';
                  const premium = s.tier === 'PREMIUM';
                  return (
                    <button
                      key={s.id}
                      type="button"
                      disabled={!free || !onSale}
                      onClick={() => toggle(s)}
                      title={`${s.label}, ${premium ? 'Premium' : 'Standard'}, ${free ? money(s.priceCents) : held ? 'on hold' : 'sold'}`}
                      aria-label={`Seat ${s.label}, ${free ? `${premium ? 'Premium' : 'Standard'}, ${money(s.priceCents)}` : held ? 'on hold' : 'sold'}`}
                      aria-pressed={isSel}
                      data-seat={s.label}
                      className={[
                        'grid aspect-square min-w-0 flex-1 place-items-center text-sm font-semibold tabular-nums',
                        Math.floor(i / blockSize) === block ? '' : 'max-sm:hidden',
                        i === Math.floor(perRow / 2) ? 'sm:ml-5' : '',
                        free && onSale ? 'cursor-pointer' : 'cursor-not-allowed',
                        isSel
                          ? 'bg-ink text-canvas'
                          : free
                            ? premium ? 'bg-accent-2 hover:inset-ring-2 hover:inset-ring-ink' : 'bg-accent hover:inset-ring-2 hover:inset-ring-ink'
                            : held ? 'seat-held' : 'seat-sold text-transparent',
                      ].join(' ')}
                    >
                      {/* A plain patch keeps the number readable over the hatching. */}
                      {held ? <span className="bg-canvas px-0.5 leading-tight">{s.number}</span> : s.number}
                    </button>
                  );
                })}
                <span className="w-4.5 shrink-0 text-center text-sm text-muted sm:w-5.5">{row}</span>
              </div>
            ))}
          </div>
          <ul className="mt-4 mb-5 flex flex-wrap gap-x-5 gap-y-2 text-sm sm:mx-7 xl:mb-0" aria-label="Key">
            {tiers.map((tier) => (
              <Key key={tier} swatch={tier === 'PREMIUM' ? 'bg-accent-2' : 'bg-accent'}>{tier === 'PREMIUM' ? 'Premium' : 'Standard'} {money(prices[tier])}</Key>
            ))}
            <Key swatch="bg-ink">Your pick</Key>
            <Key swatch="seat-held">On hold</Key>
            <Key swatch="seat-sold">Sold</Key>
          </ul>
        </div>
      </section>

      {/* On phones and tablets this stays at the bottom of the screen, next to the map. */}
      <aside aria-labelledby="your-seats" className="card sticky bottom-0 z-20 -mx-4 h-fit px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:-mx-12 md:px-12 xl:top-22 xl:bottom-auto xl:mx-0 xl:p-6">
        <h2 id="your-seats" className="display text-2xl max-xl:sr-only">Your seats</h2>
        {notice && <p role="status" className="notice-bad mb-3 text-sm xl:mt-4">{notice}</p>}
        {error && <p role="alert" className="notice-bad mb-3 text-sm xl:mt-4">{error}</p>}
        {chosen.length > 0 && (
          <ul className="mt-3 max-xl:hidden">
            {chosen.map((s) => (
              <li key={s.id} className="flex items-baseline justify-between gap-3 border-b border-line py-2.5">
                <span><span className="display mr-1.5 text-2xl">{s.label}</span>{s.tier === 'PREMIUM' ? 'Premium' : 'Standard'}</span>
                <span className="font-semibold tabular-nums">{money(s.priceCents)}</span>
              </li>
            ))}
            <li className="flex justify-between pt-3 text-muted">
              <span>Booking fees</span><span className="tabular-nums">{money(fees)}</span>
            </li>
          </ul>
        )}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 xl:mt-3 xl:grid-cols-1">
          {chosen.length === 0 ? (
            <p className="text-sm xl:text-base">Tap seats on the map. Up to {maxPerOrder} per order.</p>
          ) : (
            <div className="xl:flex xl:items-baseline xl:justify-between">
              <span className="font-semibold max-xl:hidden">Total</span>
              <span className="display text-xl tabular-nums xl:text-2xl" data-testid="total">{money(subtotal + fees)}</span>
              <p className="truncate text-sm xl:hidden">{chosen.map((s) => s.label).join(', ')}, fees included</p>
            </div>
          )}
          <button type="button" className="btn-primary text-lg" disabled={!chosen.length || busy || !onSale} onClick={hold}>
            {busy ? 'Holding seats…' : !onSale ? 'Not on sale' : chosen.length ? `Hold ${chosen.length} seat${chosen.length > 1 ? 's' : ''}` : 'Select seats'}
          </button>
        </div>
        <p className="mt-3 text-sm text-muted max-xl:hidden">
          Seats are reserved for you for {holdMinutes} minutes while you pay.
        </p>
      </aside>
    </div>
  );
}

function Key({ swatch, children }: { swatch: string; children: React.ReactNode }) {
  return <li className="flex items-center gap-2"><i aria-hidden className={`size-4.5 ${swatch}`} />{children}</li>;
}
