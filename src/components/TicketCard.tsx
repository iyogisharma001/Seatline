import QRCode from 'qrcode';
import { eventDate } from '@/lib/format';

type Props = {
  code: string;
  seat: string;
  tier: string;
  checkedInAt: Date | null;
  event: { title: string; startsAt: Date; hue: number; venue: { name: string; city: string } };
  holder: string;
};

/** A printable ticket stub with a server-rendered QR code of the ticket code. */
export async function TicketCard({ code, seat, tier, checkedInAt, event, holder }: Props) {
  const svg = await QRCode.toString(code, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#0b0b10', light: '#ffffff' } });
  return (
    <article className="flex overflow-hidden rounded-2xl border border-line bg-surface" data-testid="ticket">
      <div className="w-2 shrink-0" style={{ background: `hsl(${event.hue} 80% 60%)` }} />
      <div className="flex-1 p-5">
        <p className="text-xs tracking-wider text-muted uppercase">{eventDate(event.startsAt)}</p>
        <h3 className="mt-1 font-display text-lg leading-tight font-bold">{event.title}</h3>
        <p className="text-sm text-muted">{event.venue.name}, {event.venue.city}</p>
        <div className="mt-4 flex gap-6 text-sm">
          <div><div className="text-[11px] text-muted uppercase">Seat</div><div className="font-display text-2xl font-bold">{seat}</div></div>
          <div><div className="text-[11px] text-muted uppercase">Tier</div><div className="mt-1.5">{tier === 'PREMIUM' ? 'Premium' : 'Standard'}</div></div>
          <div><div className="text-[11px] text-muted uppercase">Holder</div><div className="mt-1.5">{holder}</div></div>
        </div>
      </div>
      <div className="flex w-40 shrink-0 flex-col items-center justify-center gap-2 border-l border-dashed border-white/15 p-4">
        <div className="w-28 rounded-lg bg-white p-2" dangerouslySetInnerHTML={{ __html: svg }} />
        <code className="text-[11px] tracking-wider text-zinc-300" data-testid="ticket-code">{code}</code>
        {checkedInAt && <span className="rounded-full bg-ok/15 px-2 py-0.5 text-[10px] font-semibold text-ok">CHECKED IN</span>}
      </div>
    </article>
  );
}
