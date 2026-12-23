import { describe, expect, it } from 'vitest';
import { buildSeats, rowLabel, slugify } from '@/lib/seating';
import { ticketCode } from '@/lib/ticket-code';
import { hashPassword, verifyPassword } from '@/lib/auth-hash';

describe('seating helpers', () => {
  it('labels rows A..Z then AA', () => {
    expect([0, 1, 25, 26, 27].map(rowLabel)).toEqual(['A', 'B', 'Z', 'AA', 'AB']);
  });

  it('prices the front rows as premium', () => {
    const seats = buildSeats({ rows: 3, seatsPerRow: 2, premiumRows: 1, standardPriceCents: 100, premiumPriceCents: 300 });
    expect(seats.map((s) => `${s.label}:${s.tier}:${s.priceCents}`)).toEqual([
      'A1:PREMIUM:300', 'A2:PREMIUM:300', 'B1:STANDARD:100', 'B2:STANDARD:100', 'C1:STANDARD:100', 'C2:STANDARD:100',
    ]);
  });

  it('slugifies titles', () => {
    expect(slugify('  Jazz After Dark: Vol. 2!  ')).toBe('jazz-after-dark-vol-2');
  });
});

describe('security helpers', () => {
  it('generates readable, unambiguous ticket codes', () => {
    const codes = new Set(Array.from({ length: 2000 }, ticketCode));
    expect(codes.size).toBe(2000);
    for (const c of codes) expect(c).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{2}$/);
  });

  it('hashes passwords with a salt and verifies them', async () => {
    const a = await hashPassword('correct horse');
    const b = await hashPassword('correct horse');
    expect(a).not.toBe(b);
    expect(await verifyPassword('correct horse', a)).toBe(true);
    expect(await verifyPassword('wrong', a)).toBe(false);
    expect(await verifyPassword('x', 'garbage')).toBe(false);
  });
});
