'use client';

import { useRef, useState } from 'react';

type Result =
  | { result: 'OK' | 'ALREADY_CHECKED_IN'; code: string; seat: string; holder: string; event: string; checkedInAt: string }
  | { result: 'INVALID' | 'WRONG_EVENT' | 'EVENT_CANCELLED'; code: string; event?: string };

const tone: Record<Result['result'], string> = {
  OK: 'border-ok/40 bg-ok/10 text-ok',
  ALREADY_CHECKED_IN: 'border-accent/40 bg-accent/10 text-accent',
  INVALID: 'border-bad/40 bg-bad/10 text-bad',
  WRONG_EVENT: 'border-bad/40 bg-bad/10 text-bad',
  EVENT_CANCELLED: 'border-bad/40 bg-bad/10 text-bad',
};

function headline(r: Result) {
  switch (r.result) {
    case 'OK': return 'Admit';
    case 'ALREADY_CHECKED_IN': return `Already used at ${new Date(r.checkedInAt).toLocaleTimeString()}`;
    case 'INVALID': return 'Not a valid ticket';
    case 'WRONG_EVENT': return `Ticket is for ${r.event}`;
    case 'EVENT_CANCELLED': return 'Event cancelled';
  }
}

export function CheckInConsole({ events }: { events: { id: string; label: string }[] }) {
  const [eventId, setEventId] = useState('');
  const [code, setCode] = useState('');
  const [history, setHistory] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    setError(null);
    const res = await fetch('/api/admin/check-in', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, eventId: eventId || undefined }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) setError(data.error?.message ?? 'Check-in failed');
    else setHistory((h) => [data as Result, ...h].slice(0, 8));
    setCode('');
    input.current?.focus();
  }

  const latest = history[0];
  return (
    <div className="space-y-5">
      <form onSubmit={submit} className="card space-y-4 p-5">
        <div>
          <label className="label" htmlFor="event">Event at this door</label>
          <select id="event" value={eventId} onChange={(e) => setEventId(e.target.value)} className="input">
            <option value="">Any event</option>
            {events.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
          </select>
        </div>
        <div className="flex gap-2">
          <input
            ref={input}
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="ABCD-EFGH-JK"
            aria-label="Ticket code"
            className="input font-mono tracking-widest"
          />
          <button className="btn-primary" disabled={busy}>Check in</button>
        </div>
      </form>

      {error && <p role="alert" className="rounded-lg bg-bad/10 p-3 text-sm text-bad">{error}</p>}

      {latest && (
        <div data-testid="checkin-result" className={`rounded-2xl border p-6 text-center ${tone[latest.result]}`}>
          <div className="font-display text-3xl font-extrabold">{headline(latest)}</div>
          {'seat' in latest && <div className="mt-2 text-zinc-200">Seat <strong>{latest.seat}</strong> · {latest.holder} · {latest.event}</div>}
          <code className="mt-2 block text-xs opacity-70">{latest.code}</code>
        </div>
      )}

      {history.length > 1 && (
        <ul className="card divide-y divide-line text-sm">
          {history.slice(1).map((r, i) => (
            <li key={i} className="flex justify-between px-4 py-2.5">
              <code>{r.code}</code><span className="text-muted">{headline(r)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
