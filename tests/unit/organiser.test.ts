import { afterAll, beforeAll, expect, it } from 'vitest';
import { adminOverview, publicOverview } from '@/lib/catalog';
import { prisma } from '@/lib/db';

const slugs = ['midnight-frequencies', 'jazz-after-dark', 'midnight-frequencies-c3d4'];
const email = 'private@organiser.test';

async function clean() {
  const event = { slug: { in: slugs } };
  await prisma.ticket.deleteMany({ where: { event } });
  await prisma.payment.deleteMany({ where: { order: { event } } });
  await prisma.activity.deleteMany({ where: { type: 'organiser.test' } });
  await prisma.event.updateMany({ where: event, data: { status: 'DRAFT' } });
  await prisma.eventSeat.deleteMany({ where: { event } });
  await prisma.order.deleteMany({ where: { event } });
  await prisma.event.deleteMany({ where: event });
  await prisma.user.deleteMany({ where: { email } });
}

beforeAll(async () => {
  await clean();
  const venue = await prisma.venue.create({ data: { name: 'Public Hall', city: 'Testville', address: '1 Private Road', rows: 1, seatsPerRow: 4 } });
  const make = (slug: string, title: string, status: 'ON_SALE' | 'DRAFT') => prisma.event.create({
    data: {
      slug, title, status, description: 'x', category: 'CONCERT', venueId: venue.id, startsAt: new Date(Date.now() + 86_400_000), standardPriceCents: 79900, premiumPriceCents: 199900,
      seats: { create: [1, 2, 3, 4].map((number) => ({ row: 'A', number, label: `A${number}`, tier: 'STANDARD' as const, priceCents: 79900 })) },
    },
    include: { seats: { orderBy: { number: 'asc' } } },
  });
  const demo = await make(slugs[0], 'Demo show', 'ON_SALE');
  await make(slugs[1], 'Draft demo show', 'DRAFT');
  await make(slugs[2], 'Console show', 'ON_SALE');

  const user = await prisma.user.create({ data: { email, name: 'Private Person', passwordHash: 'x' } });
  const order = (status: 'PAID' | 'PENDING', label: string, expiresAt: Date) => prisma.order.create({
    data: { userId: user.id, eventId: demo.id, status, seatLabels: [label], subtotalCents: 79900, feeCents: 3000, totalCents: 82900, expiresAt },
  });
  const past = new Date(Date.now() - 60_000);
  const paid = await order('PAID', 'A1', past);
  await prisma.payment.create({ data: { orderId: paid.id, idempotencyKey: `organiser-${paid.id}`, status: 'SUCCEEDED', amountCents: 82900 } });
  await prisma.eventSeat.update({ where: { id: demo.seats[0].id }, data: { status: 'BOOKED', orderId: paid.id } });
  await prisma.ticket.create({ data: { code: `PRIV-${paid.id}`, orderId: paid.id, eventId: demo.id, seatId: demo.seats[0].id, userId: user.id, checkedInAt: new Date() } });
  const expired = await order('PENDING', 'A2', past);
  await prisma.eventSeat.update({ where: { id: demo.seats[1].id }, data: { status: 'HELD', orderId: expired.id, heldUntil: past } });
  await prisma.activity.create({ data: { type: 'organiser.test', message: 'Checked in A1 (Private Person)', eventId: demo.id, userId: user.id } });
});

afterAll(async () => {
  await clean();
  await prisma.$disconnect();
});

it('gives the public only named sales figures for demo events that are not drafts', async () => {
  const overview = await publicOverview();
  // An exact match, so any extra field fails here.
  expect(overview).toEqual({
    rows: [{
      slug: 'midnight-frequencies', title: 'Demo show', startsAt: expect.any(String), status: 'ON_SALE', venue: { name: 'Public Hall', timezone: 'Asia/Kolkata' },
      total: 4, booked: 1, held: 0, available: 3, revenueCents: 82900, checkedIn: 1,
    }],
    totals: { revenueCents: 82900, sold: 1, capacity: 4, held: 0, paidOrders: 1, failedPayments: 0, refunds: 0 },
  });
  expect(JSON.stringify(overview)).not.toMatch(/Private|organiser\.test|PRIV-|Draft|Console/);
});

it('only reads: even an expired hold is left as it was', async () => {
  await publicOverview();
  const seat = await prisma.eventSeat.findFirstOrThrow({ where: { event: { slug: slugs[0] }, label: 'A2' }, include: { order: true } });
  expect([seat.status, seat.order?.status]).toEqual(['HELD', 'PENDING']);
});

it('still gives the admin every event and the activity feed', async () => {
  const { rows, activity } = await adminOverview();
  expect(rows.map((r) => r.slug)).toEqual(expect.arrayContaining(slugs));
  expect(rows.find((r) => r.slug === slugs[0])).toMatchObject({ booked: 1, revenueCents: 82900, checkedIn: 1 });
  expect(activity.map((a) => a.message)).toContain('Checked in A1 (Private Person)');
});
