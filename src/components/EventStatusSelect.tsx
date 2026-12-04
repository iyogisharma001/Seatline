'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

const labels = { DRAFT: 'Draft', ON_SALE: 'On sale', CANCELLED: 'Cancelled' } as const;

export function EventStatusSelect({ eventId, status }: { eventId: string; status: keyof typeof labels }) {
  const router = useRouter();
  const [value, setValue] = useState(status);
  const [busy, setBusy] = useState(false);

  async function change(next: keyof typeof labels) {
    if (next === 'CANCELLED' && !confirm('Cancel this event? Buyers will no longer be able to purchase or check in.')) return;
    setBusy(true);
    const res = await fetch(`/api/admin/events/${eventId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: next }),
    });
    setBusy(false);
    if (res.ok) { setValue(next); router.refresh(); }
  }

  return (
    <select
      aria-label="Event status"
      value={value}
      disabled={busy}
      onChange={(e) => change(e.target.value as keyof typeof labels)}
      className="rounded-lg border border-line bg-raised px-2 py-1.5 text-xs"
    >
      {Object.entries(labels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select>
  );
}
