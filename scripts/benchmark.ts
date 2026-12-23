/**
 * On-sale rush against a running production server:
 *
 *   npm run build && npm start        # terminal 1
 *   npm run bench                     # terminal 2 (BUYERS=500 by default)
 *
 * 1. Hot seat: every buyer asks for the same two seats at the same moment.
 * 2. Sell-out: every buyer picks two random free seats, retries when beaten to
 *    them, and pays. The database is then checked for double-booked seats.
 *
 * It creates its own event and buyers, and deletes them afterwards.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { buildSeats } from '../src/lib/seating';

const BASE = process.env.BENCH_URL ?? 'http://localhost:3000';
const BUYERS = Number(process.env.BUYERS ?? 500);
const prisma = new PrismaClient();
const run = `bench-${randomUUID().slice(0, 8)}`;

type Buyer = { id: string; cookie: string };
type Seat = { id: string; status: string };

const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0);
};

/** Opening hundreds of sockets at once can overflow the OS accept queue. A refused request never reached the app, so it is safe to resend. */
async function send(path: string, init?: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetch(BASE + path, init);
    } catch (error) {
      const code = ((error as Error).cause as { code?: string } | undefined)?.code;
      if (code !== 'ECONNREFUSED' || attempt >= 20) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
}

async function timed(times: number[], path: string, init: RequestInit): Promise<{ status: number; body: { order?: { id: string } } }> {
  const start = performance.now();
  const res = await send(path, init);
  const body = await res.json();
  times.push(performance.now() - start);
  return { status: res.status, body };
}

const hold = (buyer: Buyer, eventId: string, seatIds: string[], times: number[]) =>
  timed(times, '/api/orders', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: buyer.cookie },
    body: JSON.stringify({ eventId, seatIds }),
  });

async function createBuyers(): Promise<Buyer[]> {
  const buyers = Array.from({ length: BUYERS }, (_, i) => ({ id: `${run}-${i}`, token: randomBytes(32).toString('base64url') }));
  await prisma.user.createMany({ data: buyers.map((b) => ({ id: b.id, email: `${b.id}@bench.test`, name: 'Bench', passwordHash: 'disabled' })) });
  await prisma.session.createMany({
    data: buyers.map((b) => ({
      userId: b.id, tokenHash: createHash('sha256').update(b.token).digest('hex'), expiresAt: new Date(Date.now() + 3_600_000),
    })),
  });
  return buyers.map((b) => ({ id: b.id, cookie: `tb_session=${b.token}` }));
}

async function createBenchEvent(venueId: string, name: string) {
  const event = await prisma.event.create({
    data: {
      slug: `${run}-${name}`, title: `Benchmark ${name}`, description: 'Temporary benchmark event', category: 'CONCERT', venueId,
      startsAt: new Date(Date.now() + 86_400_000), standardPriceCents: 1000, premiumPriceCents: 2000,
    },
  });
  const seats = buildSeats({ rows: 10, seatsPerRow: 20, premiumRows: 2, standardPriceCents: 1000, premiumPriceCents: 2000 });
  await prisma.eventSeat.createMany({ data: seats.map((s) => ({ ...s, eventId: event.id })) });
  return event.id;
}

async function hotSeat(buyers: Buyer[], eventId: string) {
  const seats = await prisma.eventSeat.findMany({ where: { eventId }, take: 2, select: { id: true } });
  const times: number[] = [];
  const results = await Promise.all(buyers.map((b) => hold(b, eventId, seats.map((s) => s.id), times)));
  const count = (status: number) => results.filter((r) => r.status === status).length;
  return {
    buyers: buyers.length, won: count(201), rejected: count(409), otherResponses: results.length - count(201) - count(409),
    holdP50Ms: percentile(times, 0.5), holdP95Ms: percentile(times, 0.95),
  };
}

async function sellOut(buyers: Buyer[], eventId: string) {
  const holdTimes: number[] = [];
  const statuses: Record<string, number> = {};
  const start = performance.now();
  await Promise.all(buyers.map(async (buyer) => {
    for (let attempt = 0; attempt < 15; attempt++) {
      const map: { seats: Seat[] } = await (await send(`/api/events/${eventId}/seats`)).json();
      const free = map.seats.filter((s) => s.status === 'AVAILABLE').sort(() => Math.random() - 0.5);
      if (free.length < 2) return;
      const { status, body } = await hold(buyer, eventId, [free[0].id, free[1].id], holdTimes);
      statuses[status] = (statuses[status] ?? 0) + 1;
      if (status !== 201 || !body.order) continue;
      await send(`/api/orders/${body.order.id}/pay`, {
        method: 'POST', headers: { cookie: buyer.cookie, 'idempotency-key': randomUUID() },
      });
      return;
    }
  }));
  const seconds = (performance.now() - start) / 1000;

  const paid = await prisma.order.findMany({ where: { eventId, status: 'PAID' }, select: { seatLabels: true } });
  const sold = paid.flatMap((o) => o.seatLabels);
  return {
    buyers: buyers.length, seats: await prisma.eventSeat.count({ where: { eventId } }),
    seatsSold: sold.length, doubleBookedSeats: sold.length - new Set(sold).size,
    ticketsIssued: await prisma.ticket.count({ where: { eventId } }),
    seconds: Number(seconds.toFixed(2)), holdRequests: holdTimes.length, holdStatuses: statuses,
    holdP50Ms: percentile(holdTimes, 0.5), holdP95Ms: percentile(holdTimes, 0.95),
  };
}

async function cleanUp() {
  const mine = { startsWith: run };
  const events = { event: { slug: mine } };
  await prisma.ticket.deleteMany({ where: events });
  await prisma.payment.deleteMany({ where: { order: events } });
  await prisma.eventSeat.deleteMany({ where: events });
  await prisma.order.deleteMany({ where: events });
  await prisma.activity.deleteMany({ where: { userId: mine } });
  await prisma.event.deleteMany({ where: { slug: mine } });
  await prisma.venue.deleteMany({ where: { id: mine } });
  await prisma.user.deleteMany({ where: { id: mine } });
}

async function main() {
  const health = await (await send('/api/health')).json();
  const venue = await prisma.venue.create({ data: { id: run, name: 'Benchmark', city: '-', address: '-', rows: 10, seatsPerRow: 20 } });
  const buyers = await createBuyers();
  const hot = await hotSeat(buyers, await createBenchEvent(venue.id, 'hot'));
  const sale = await sellOut(buyers, await createBenchEvent(venue.id, 'sale'));
  console.log(JSON.stringify({ redis: health.checks.redis, hotSeat: hot, sellOut: sale }, null, 2));
  if (hot.won !== 1 || sale.doubleBookedSeats !== 0) process.exitCode = 1;
}

main()
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(async () => { await cleanUp(); await prisma.$disconnect(); });
