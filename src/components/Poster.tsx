import { shortDate } from '@/lib/format';

const glyphs: Record<string, string> = {
  CONCERT: 'M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6Z',
  COMEDY: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-3.5 7a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm7 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3ZM7 14h10a5 5 0 0 1-10 0Z',
  THEATRE: 'M4 3h16v8a8 8 0 0 1-16 0V3Zm4 5a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm8 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm-7 5a3 3 0 0 0 6 0H9Z',
  SPORTS: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 3 3 2.2-1.1 3.6h-3.8L9 7.2 12 5Zm-6.3 6 1.9-1.4 2.6 2-.9 3.4H7.4L5.7 11Zm12.6 0-1.7 4H14.7l-.9-3.4 2.6-2 1.9 1.4Z',
  CONFERENCE: 'M4 4h16v11H4V4Zm2 2v7h12V6H6Zm3 11h6v2H9v-2Z',
};

/** Generated poster art: a per-event gradient, a category glyph and the date. */
export function Poster({
  hue, category, startsAt, title, size = 'card',
}: { hue: number; category: string; startsAt: Date | string; title: string; size?: 'card' | 'banner' }) {
  const { month, day } = shortDate(startsAt);
  const h2 = (hue + 50) % 360;
  return (
    <div
      role="img"
      aria-label={`${title} poster`}
      className={`relative overflow-hidden ${size === 'banner' ? 'h-56 rounded-3xl sm:h-72' : 'h-44 rounded-t-2xl'}`}
      style={{
        background: `radial-gradient(120% 90% at 15% 10%, hsl(${hue} 85% 62% / .95), transparent 60%),
          radial-gradient(90% 80% at 90% 100%, hsl(${h2} 90% 55% / .85), transparent 60%),
          linear-gradient(135deg, hsl(${hue} 45% 14%), hsl(${h2} 50% 10%))`,
      }}
    >
      <svg viewBox="0 0 24 24" className="absolute -right-6 -bottom-8 h-48 w-48 fill-white/15 rotate-[-12deg]" aria-hidden>
        <path d={glyphs[category] ?? glyphs.CONCERT} />
      </svg>
      <div className="absolute inset-0 bg-[repeating-linear-gradient(0deg,rgba(255,255,255,.035)_0_1px,transparent_1px_4px)]" />
      <div className="absolute top-4 left-4 rounded-xl bg-black/45 px-3 py-2 text-center backdrop-blur">
        <div className="text-[10px] font-semibold tracking-widest text-white/75">{month}</div>
        <div className="font-display text-2xl leading-none font-bold">{day}</div>
      </div>
      {size === 'banner' && (
        <h1 className="absolute bottom-5 left-6 max-w-[80%] font-display text-3xl font-extrabold tracking-tight drop-shadow-lg sm:text-5xl">
          {title}
        </h1>
      )}
    </div>
  );
}
