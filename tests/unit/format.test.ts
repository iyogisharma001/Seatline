import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { createEvent, createEventSchema } from '@/lib/catalog';
import { dateParts, eventDate, eventSummary, MAX_PRICE_PAISE, money, priceRange } from '@/lib/format';
import { daysAheadAt, fromLocalTime, toLocalTime } from '@/lib/timezone';

it('shows paise as rupees, with Indian commas and paise only when there are some', () => {
  expect([0, 3000, 199900, 6150, 12345678].map(money)).toEqual(['₹0', '₹30', '₹1,999', '₹61.50', '₹1,23,456.78']);
});

it('accepts seat prices from ₹1 to ₹1,00,000', () => {
  const { standardPriceCents: price } = createEventSchema.shape;
  expect(price.parse(100)).toBe(100);
  expect(price.parse(MAX_PRICE_PAISE)).toBe(10_000_000);
  expect(() => price.parse(99)).toThrow('must be at least ₹1');
  expect(() => price.parse(MAX_PRICE_PAISE + 1)).toThrow('must be at most ₹1,00,000');
});

it('sums up an event for link previews', () => {
  const event = {
    subtitle: 'Live electronic set', status: 'ON_SALE', startsAt: new Date('2027-12-24T14:30:00Z'), standardPriceCents: 79900, premiumPriceCents: 199900,
    venue: { name: 'Lumen Concert Hall', city: 'Bengaluru', timezone: 'Asia/Kolkata' },
  };
  expect(eventSummary(event)).toBe('₹799 to ₹1,999. Fri, Dec 24, 2027, 8:00 PM IST at Lumen Concert Hall, Bengaluru. Live electronic set.');
  expect(eventSummary({ ...event, subtitle: '' })).toBe('₹799 to ₹1,999. Fri, Dec 24, 2027, 8:00 PM IST at Lumen Concert Hall, Bengaluru.');
  expect(eventSummary({ ...event, status: 'CANCELLED' })).toMatch(/^This event has been cancelled\. Fri/);
  expect(priceRange({ standardPriceCents: 50000, premiumPriceCents: 50000 })).toBe('₹500');
  expect(priceRange({ standardPriceCents: 90000, premiumPriceCents: 50000 })).toBe('₹500 to ₹900');
});

const EIGHT_PM_IST = new Date('2027-12-24T14:30:00Z');

// Vercel runs in UTC and laptops do not, so nothing here may depend on the server's zone.
describe.each(['UTC', 'Asia/Kolkata', 'America/New_York'])('event times with the server in %s', (serverZone) => {
  const original = process.env.TZ;
  beforeEach(() => { process.env.TZ = serverZone; });
  afterAll(() => { if (original === undefined) delete process.env.TZ; else process.env.TZ = original; });

  it('really runs in that zone', () => {
    expect(new Date(2027, 11, 24, 20, 0).toISOString()).toBe(
      { UTC: '2027-12-24T20:00:00.000Z', 'Asia/Kolkata': '2027-12-24T14:30:00.000Z', 'America/New_York': '2027-12-25T01:00:00.000Z' }[serverZone],
    );
  });

  it('shows the venue’s clock, with the year and the zone', () => {
    expect(eventDate(EIGHT_PM_IST, 'Asia/Kolkata')).toBe('Fri, Dec 24, 2027, 8:00 PM IST');
    expect(eventDate(EIGHT_PM_IST, 'America/New_York')).toBe('Fri, Dec 24, 2027, 9:30 AM EST');
    expect(dateParts(EIGHT_PM_IST, 'Asia/Kolkata')).toMatchObject({
      day: '24', monthShort: 'Dec', year: '2027', weekdayShort: 'Fri', time: '8:00 PM', zone: 'IST',
    });
    // Late evening in UTC is already the next day in India.
    expect(dateParts('2027-12-24T20:00:00Z', 'Asia/Kolkata')).toMatchObject({ day: '25', time: '1:30 AM' });
  });

  it('reads a wall-clock time at the venue', () => {
    expect(fromLocalTime('2027-12-24T20:00', 'Asia/Kolkata')).toEqual(EIGHT_PM_IST);
    expect(toLocalTime(EIGHT_PM_IST, 'Asia/Kolkata')).toBe('2027-12-24T20:00');
    expect(toLocalTime(new Date('2027-12-24T18:30:00Z'), 'Asia/Kolkata')).toBe('2027-12-25T00:00');
  });

  it('handles daylight saving and invalid dates', () => {
    expect(fromLocalTime('2027-07-01T20:00', 'America/New_York')?.toISOString()).toBe('2027-07-02T00:00:00.000Z');
    expect(fromLocalTime('2027-03-14T02:30', 'America/New_York')).toBeNull(); // skipped when clocks go forward
    expect(fromLocalTime('2027-11-07T01:30', 'America/New_York')?.toISOString()).toBe('2027-11-07T05:30:00.000Z'); // happens twice
    expect(fromLocalTime('2027-02-30T20:00', 'Asia/Kolkata')).toBeNull();
    expect(fromLocalTime('tomorrow', 'Asia/Kolkata')).toBeNull();
  });

  it('finds the next given weekday on the venue’s clock, from any day of the week', () => {
    for (let i = 0; i < 7; i++) {
      // 20:00 UTC is already the next day in India.
      const from = new Date(Date.UTC(2026, 11, 26 + i, 20));
      const saturday = daysAheadAt(from, 10, 21, 'Asia/Kolkata', 6);
      expect(eventDate(saturday, 'Asia/Kolkata')).toMatch(/^Sat, .* 9:00 PM IST$/);
      const plain = daysAheadAt(from, 10, 21, 'Asia/Kolkata');
      expect(toLocalTime(plain, 'Asia/Kolkata')).toBe(`2027-01-${String(6 + i).padStart(2, '0')}T21:00`);
      const wait = (saturday.getTime() - plain.getTime()) / 86_400_000;
      expect(wait).toBeGreaterThanOrEqual(0);
      expect(wait).toBeLessThan(7);
    }
  });

  it('creates an event at the venue’s local time, and still accepts exact timestamps', async () => {
    const venue = await prisma.venue.create({ data: { name: 'Zone Hall', city: 'Testville', address: '1 Test St', rows: 1, seatsPerRow: 1 } });
    expect(venue.timezone).toBe('Asia/Kolkata');
    const make = (startsAt: string) => createEvent(createEventSchema.parse({
      title: 'Zone test', description: 'A show for the test suite.', category: 'CONCERT', venueId: venue.id,
      startsAt, standardPriceCents: 2000, premiumPriceCents: 5000,
    }));
    expect((await make('2027-12-24T20:00')).startsAt).toEqual(EIGHT_PM_IST);
    expect((await make('2027-12-24T20:00:00+05:30')).startsAt).toEqual(EIGHT_PM_IST);
    expect((await make('2027-12-24T14:30:00.000Z')).startsAt).toEqual(EIGHT_PM_IST);
    await expect(make('2020-01-01T20:00')).rejects.toMatchObject({ status: 400, message: 'startsAt: must be in the future' });
    expect(() => createEventSchema.parse({ startsAt: 'next week' })).toThrow('must be a local time');
  });
});

afterAll(() => prisma.$disconnect());
