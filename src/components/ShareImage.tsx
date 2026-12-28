import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ImageResponse } from 'next/og';

/** The size link previews use on LinkedIn, WhatsApp, X and Slack. */
export const SHARE_SIZE = { width: 1200, height: 630 };

// The poster's inks, as they print on the page. The image renderer does not know oklch() or blend modes.
const ORANGE = '#e26800';
const TEAL = '#00909d';
const OVERLAP = '#004200';
const CANVAS = '#e6e3d9';
const INK = '#120f0c';

const TITLE_WIDTH = 744;
const TITLE_HEIGHT = 330;

/**
 * The largest size at which a title fits its column. The renderer cannot measure text, so every
 * letter counts as 1.06em, the widest capital, and lines are filled word by word. A line break in
 * the title is kept.
 */
export function shareTitleSize(title: string): number {
  const parts = title.split('\n').map((part) => part.split(/\s+/));
  for (let size = 100; size > 30; size -= 2) {
    const perLine = Math.floor(TITLE_WIDTH / (size * 1.06));
    let lines = 0;
    for (const words of parts) {
      lines += 1;
      let used = 0;
      for (const word of words) {
        if (used && used + 1 + word.length > perLine) { lines += 1; used = 0; }
        used += (used ? 1 : 0) + word.length;
      }
    }
    if (parts.flat().every((w) => w.length <= perLine) && lines * size * 1.04 <= TITLE_HEIGHT) return size;
  }
  return 30;
}

// next.config.ts ships these with the image routes, and scripts/check-share-fonts.mjs checks that it did.
// They are in src/lib because the Docker image has no src/app.
const font = (file: string) => readFile(path.join(process.cwd(), 'src/lib/share-fonts', file));

/** Draws a link preview as a Seatline poster: a title, a stub beside it and a line underneath. */
export async function shareImage({ lead = 'orange', kicker, title, stub, footer, price, headers }: {
  lead?: 'orange' | 'teal'; kicker: string; title: string; stub: React.ReactNode; footer: string; price?: string; headers?: Record<string, string>;
}) {
  const [display, text] = await Promise.all([font('anybody-black-wide.ttf'), font('archivo-semibold.ttf')]);
  const [first, second] = lead === 'orange' ? [ORANGE, TEAL] : [TEAL, ORANGE];
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: CANVAS, color: INK, fontFamily: 'Text' }}>
        <div style={{ display: 'flex', height: 480 }}>
          <div style={{ width: 860, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '44px 56px 40px', background: first }}>
            <div style={{ display: 'block', width: TITLE_WIDTH, fontSize: 30, lineClamp: 1 }}>{kicker}</div>
            <div style={{ display: 'flex', flexDirection: 'column', width: TITLE_WIDTH, maxHeight: TITLE_HEIGHT + 20, overflow: 'hidden', fontFamily: 'Display', fontSize: shareTitleSize(title), lineHeight: 1.04, letterSpacing: '-0.01em', wordBreak: 'break-word' }}>
              {title.toUpperCase().split('\n').map((line, i) => <div key={i} style={{ display: 'flex' }}>{line}</div>)}
            </div>
          </div>
          <div style={{ width: 24, background: OVERLAP }} />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '44px 28px 40px 36px', background: second }}>{stub}</div>
        </div>
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 56px' }}>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontFamily: 'Display', fontSize: 34 }}>SEATLINE</div>
            <div style={{ display: 'block', width: price ? 560 : 1088, marginTop: 8, fontSize: 28, lineClamp: 1 }}>{footer}</div>
          </div>
          {price && <Price text={price} />}
        </div>
      </div>
    ),
    { ...SHARE_SIZE, headers, fonts: [{ name: 'Display', data: display, weight: 900 }, { name: 'Text', data: text, weight: 600 }] },
  );
}

/** The site's fonts have no ₹, so it is drawn here in the same heavy weight as the digits. */
function Price({ text }: { text: string }) {
  const scale = text.length > 17 ? 0.72 : 1; // room for prices with lakhs and paise
  return (
    <div style={{ display: 'flex', alignItems: 'center', fontFamily: 'Display', fontSize: 42 * scale }}>
      {text.split(/(₹|\s+)/).filter(Boolean).map((part, i) => {
        if (part === '₹') {
          return (
            <svg key={i} width={28 * scale} height={33 * scale} viewBox="0 0 28 33" fill="none" stroke={INK} strokeWidth="5.5" style={{ marginRight: 3 }}>
              <path d="M1 3H27M1 12.5H27M1 3H9C21 3 21 21 9 21H4L20 32" />
            </svg>
          );
        }
        return part.trim() ? <span key={i}>{part}</span> : <span key={i} style={{ width: 14 }} />;
      })}
    </div>
  );
}

/** Big number over smaller lines, as on the poster's date stub. */
export function DateStub({ top, day, lines, bottom }: { top: string; day: string; lines: string[]; bottom: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height: '100%' }}>
      <div style={{ display: 'flex', fontSize: 30 }}>{top}</div>
      <div style={{ display: 'flex', flexDirection: 'column', fontFamily: 'Display' }}>
        <div style={{ display: 'flex', fontSize: 108, lineHeight: 1 }}>{day}</div>
        {lines.map((l) => <div key={l} style={{ display: 'flex', fontSize: 42, lineHeight: 1.15 }}>{l.toUpperCase()}</div>)}
      </div>
      <div style={{ display: 'flex', fontSize: 30 }}>{bottom}</div>
    </div>
  );
}

/** A small seat map with two seats picked. */
export function SeatStub() {
  const sold = new Set([2, 5, 8, 15, 16, 21, 27]);
  const picked = new Set([13, 14]);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: 236 }}>
      <div style={{ display: 'flex', height: 22, marginBottom: 26, background: INK }} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
        {Array.from({ length: 30 }, (_, i) => (
          <div key={i} style={{ width: 37, height: 37, border: `4px solid ${INK}`, background: picked.has(i) ? INK : sold.has(i) ? 'transparent' : CANVAS }} />
        ))}
      </div>
    </div>
  );
}

/** Sales bars, as on the organiser dashboard. */
export function BarsStub() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: 236, height: '100%' }}>
      {[53, 57, 39, 20, 19, 38].map((percent, i) => (
        <div key={i} style={{ display: 'flex', height: 40, border: `4px solid ${INK}`, background: CANVAS }}>
          <div style={{ width: `${percent}%`, background: INK }} />
        </div>
      ))}
    </div>
  );
}
