import type { SeatTier } from '@prisma/client';

export function rowLabel(index: number): string {
  // A..Z, then AA, AB, ...
  let label = '';
  let n = index;
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}

export interface SeatSpec {
  row: string;
  number: number;
  label: string;
  tier: SeatTier;
  priceCents: number;
}

export function buildSeats(opts: {
  rows: number;
  seatsPerRow: number;
  premiumRows: number;
  standardPriceCents: number;
  premiumPriceCents: number;
}): SeatSpec[] {
  const seats: SeatSpec[] = [];
  for (let r = 0; r < opts.rows; r++) {
    const row = rowLabel(r);
    const premium = r < opts.premiumRows;
    for (let n = 1; n <= opts.seatsPerRow; n++) {
      seats.push({
        row,
        number: n,
        label: `${row}${n}`,
        tier: premium ? 'PREMIUM' : 'STANDARD',
        priceCents: premium ? opts.premiumPriceCents : opts.standardPriceCents,
      });
    }
  }
  return seats;
}

export function slugify(text: string): string {
  return text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}
