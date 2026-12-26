import QRCode from 'qrcode';
import { eventDate, leadInk } from '@/lib/format';

type Props = {
  code: string;
  seat: string;
  tier: string;
  checkedInAt: Date | null;
  event: { title: string; startsAt: Date; hue: number; venue: { name: string; city: string; timezone: string } };
  holder: string;
};

/**
 * A printable ticket with a server-rendered QR code of the ticket code on its stub.
 * The perforated stub layout follows https://21st.dev/@ham7a311/components/ticket-card.
 */
export async function TicketCard({ code, seat, tier, checkedInAt, event, holder }: Props) {
  const svg = await QRCode.toString(code, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#0b0b10', light: '#ffffff' } });
  // Half-circles punched out of the ticket at both ends of the perforation.
  const notch = 'absolute size-5 rounded-full bg-canvas';
  return (
    <article className="flex flex-col sm:flex-row" data-testid="ticket">
      <div className={`flex min-w-0 flex-1 flex-col justify-between gap-6 p-5 sm:p-6 ${leadInk(event.hue) === 'teal' ? 'bg-accent' : 'bg-accent-2'}`}>
        <div>
          <h3 className="display text-xl wrap-break-word sm:text-2xl">{event.title}</h3>
          <p className="mt-3 font-semibold">{eventDate(event.startsAt, event.venue.timezone)}</p>
          <p>{event.venue.name}, {event.venue.city}</p>
        </div>
        <dl className="flex flex-wrap gap-x-8 gap-y-3">
          <div><dt className="text-sm">Seat</dt><dd className="display text-3xl">{seat}</dd></div>
          <div><dt className="text-sm">Tier</dt><dd className="mt-1 font-semibold">{tier === 'PREMIUM' ? 'Premium' : 'Standard'}</dd></div>
          <div className="min-w-0"><dt className="text-sm">Holder</dt><dd className="mt-1 font-semibold wrap-break-word">{holder}</dd></div>
        </dl>
      </div>
      <div className="relative flex shrink-0 flex-col items-center justify-center gap-2.5 border-t-3 border-dashed border-canvas bg-surface p-5 sm:w-52 sm:border-t-0 sm:border-l-3">
        <span aria-hidden className={`${notch} -top-3 -left-2.5`} />
        <span aria-hidden className={`${notch} -top-3 -right-2.5 sm:top-auto sm:right-auto sm:-bottom-2.5 sm:-left-3`} />
        {/* The white padding is the quiet zone scanners need: four modules on every side. */}
        <div className="w-52 bg-white p-7 sm:w-40 sm:p-[22px]" role="img" aria-label={`QR code for seat ${seat}`} dangerouslySetInnerHTML={{ __html: svg }} />
        <code className="text-sm" data-testid="ticket-code">{code}</code>
        {checkedInAt && <span className="bg-ink px-2 py-0.5 font-label font-semibold text-canvas">CHECKED IN</span>}
      </div>
    </article>
  );
}
