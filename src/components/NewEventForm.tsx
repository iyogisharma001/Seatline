'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { leadInk, MAX_PRICE_PAISE } from '@/lib/format';

const CATEGORIES = [
  ['CONCERT', 'Concert'], ['COMEDY', 'Comedy'], ['THEATRE', 'Theatre'], ['SPORTS', 'Sports'], ['CONFERENCE', 'Conference'],
] as const;

export function NewEventForm({ venues }: { venues: { id: string; label: string; rows: number; timezone: string }[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hue, setHue] = useState(260);
  const [venueId, setVenueId] = useState(venues[0]?.id);
  const timezone = venues.find((v) => v.id === venueId)?.timezone;

  async function submit(form: FormData) {
    setBusy(true);
    setError(null);
    const f = Object.fromEntries(form) as Record<string, string>;
    const rupeesToPaise = (v: string) => Math.round(Number(v) * 100);
    const res = await fetch('/api/admin/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: f.title, subtitle: f.subtitle, description: f.description, category: f.category, venueId: f.venueId,
        startsAt: f.startsAt, // no zone: the server reads it on the venue's clock
        standardPriceCents: rupeesToPaise(f.standard), premiumPriceCents: rupeesToPaise(f.premium),
        premiumRows: Number(f.premiumRows), maxPerOrder: Number(f.maxPerOrder), hue, status: f.status,
      }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) return setError(data.error?.message ?? 'Could not create the event.');
    router.push(`/events/${data.event.slug}`);
  }

  return (
    <form action={submit} onReset={() => setVenueId(venues[0]?.id)} className="card space-y-5 p-6">
      <div><label className="label" htmlFor="title">Title</label><input id="title" name="title" required minLength={3} maxLength={80} className="input" /></div>
      <div><label className="label" htmlFor="subtitle">Tagline</label><input id="subtitle" name="subtitle" maxLength={120} className="input" /></div>
      <div><label className="label" htmlFor="description">Description</label><textarea id="description" name="description" required minLength={10} rows={4} className="input" /></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="category">Category</label>
          <select id="category" name="category" className="input">{CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </div>
        <div>
          <label className="label" htmlFor="venueId">Venue</label>
          <select id="venueId" name="venueId" className="input" onChange={(e) => setVenueId(e.target.value)}>{venues.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select>
        </div>
        <div>
          <label className="label" htmlFor="startsAt">Starts at</label>
          <input id="startsAt" name="startsAt" type="datetime-local" required className="input" aria-describedby="startsAt-zone" />
          <p id="startsAt-zone" className="mt-1 text-sm text-muted">Local time at the venue{timezone && ` (${timezone})`}</p>
        </div>
        <div>
          <label className="label" htmlFor="status">Publish</label>
          <select id="status" name="status" className="input"><option value="ON_SALE">On sale now</option><option value="DRAFT">Save as draft</option></select>
        </div>
        <div><label className="label" htmlFor="standard">Standard price (₹)</label><input id="standard" name="standard" type="number" min="1" max={MAX_PRICE_PAISE / 100} step="0.01" defaultValue="499" required className="input" /></div>
        <div><label className="label" htmlFor="premium">Premium price (₹)</label><input id="premium" name="premium" type="number" min="1" max={MAX_PRICE_PAISE / 100} step="0.01" defaultValue="999" required className="input" /></div>
        <div><label className="label" htmlFor="premiumRows">Premium rows (front)</label><input id="premiumRows" name="premiumRows" type="number" min="0" max="26" defaultValue="2" className="input" /></div>
        <div><label className="label" htmlFor="maxPerOrder">Max seats per order</label><input id="maxPerOrder" name="maxPerOrder" type="number" min="1" max="10" defaultValue="8" className="input" /></div>
      </div>
      <div>
        <label className="label" htmlFor="hue">Poster colour</label>
        <div className="flex items-center gap-4">
          <input id="hue" type="range" min={0} max={359} value={hue} onChange={(e) => setHue(Number(e.target.value))} className="flex-1 accent-[var(--color-accent)]" />
          <span className="bill grid h-10 w-24 grid-cols-[2fr_1fr]" data-lead={leadInk(hue)} aria-hidden><i /><i /></span>
        </div>
      </div>
      {error && <p role="alert" className="notice-bad text-sm">{error}</p>}
      <button className="btn-primary w-full" disabled={busy}>{busy ? 'Creating…' : 'Create event and generate seats'}</button>
    </form>
  );
}
