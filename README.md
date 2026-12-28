# Seatline: event ticketing without double-booking

[![CI](https://github.com/iyogisharma001/Seatline/actions/workflows/ci.yml/badge.svg)](https://github.com/iyogisharma001/Seatline/actions/workflows/ci.yml)

A full-stack ticketing platform. Buyers pick exact seats on a live map, hold them while they pay, and get QR tickets. Organisers get a sales dashboard, event management and door check-in.

**Live demo:** [seatline-flame.vercel.app](https://seatline-flame.vercel.app) · [organiser view](https://seatline-flame.vercel.app/organiser)

**Why it is interesting:** when a popular event goes on sale, hundreds of people click the same seats in the same second. The booking engine makes sure each seat is sold once, each order is charged once and each ticket is admitted once, even when requests race, retry or arrive late.

![Seat map with two seats selected](docs/images/seat-map.png)

| Tickets | Admin console |
|---|---|
| ![QR tickets after payment](docs/images/tickets.png) | ![Sales dashboard](docs/images/admin.png) |

**Stack:** Next.js 15, React 19, TypeScript, PostgreSQL 16 with Prisma, Redis 7, Tailwind CSS, Vitest, Playwright, Docker, GitHub Actions.

## Demo

Try it at [seatline-flame.vercel.app](https://seatline-flame.vercel.app):

1. Open **Midnight Frequencies** and pick your seats.
2. Create an account with any made-up email, then hold the seats.
3. Pay with the simulated gateway. It asks for no card details, and no money moves.
4. Open **My tickets** to see your QR ticket.
5. Open the [organiser view](https://seatline-flame.vercel.app/organiser) to see the sales dashboard. It needs no login and is view only.

The first page can take a few seconds to load if nobody has visited for a while.

## Quick start

You need Docker and Node 22 or newer.

```bash
cp .env.example .env                         # then set ADMIN_EMAIL and ADMIN_PASSWORD in it
docker compose up -d --wait postgres redis   # PostgreSQL on :5434, Redis on :6380
npm install
npm run db:migrate
npm run db:seed
npm run dev                                  # http://localhost:3000
```

Or run everything in Docker: `docker compose --profile app up --build`.

The local seed adds a demo buyer with tickets: `fan@demo.test` / `fan-demo-123`. The admin login is whatever you put in `ADMIN_EMAIL` and `ADMIN_PASSWORD` (12 characters or more); there is no default. To change it, edit the values and run `npm run db:seed` again.

Payments use a simulated gateway, and no money moves. Tick "Simulate a declined card" at checkout to see the retry path.

## What it does

- **Buyers:** search and filter events, a seat map that refreshes every 4 seconds, seats that stay picked while you sign in, timed holds (8 minutes by default), checkout with retry after a decline, QR tickets and order history.
- **Organisers:** revenue and occupancy dashboard, event creation with generated seating and two price tiers, start times on the venue's own clock, publish or cancel an event, and door check-in by typed code or USB/Bluetooth scanner.
- **Visitors:** a public, view-only copy of the dashboard at `/organiser`. It covers the demo events only, leaves out drafts and anything about buyers, and never writes to the database.

## How the booking engine works

```mermaid
sequenceDiagram
  actor B as Buyer
  participant A as Next.js API
  participant R as Redis
  participant P as PostgreSQL
  participant G as Payment gateway (simulated)
  B->>A: Hold seats
  A->>R: Lua script: lock every seat or none
  R-->>A: Contended? Reject here (409)
  A->>P: SELECT ... FOR UPDATE, check, mark HELD, create order
  B->>A: Pay (Idempotency-Key)
  A->>P: Lock order, record one payment attempt
  A->>G: Charge
  A->>P: Lock order, then book seats and issue tickets, or refund
```

- **PostgreSQL decides.** Seat rows are locked in a fixed order and changed in one transaction, so a buyer gets every seat they asked for or none.
- **Redis is an optional fast path.** It turns away most losing requests before they queue on a row lock. If Redis is down, booking continues on PostgreSQL alone.
- **One charge per order.** The order row is locked while a payment attempt is recorded. Repeating an `Idempotency-Key` returns the original payment.
- **Late or repeated gateway results are safe.** A success that arrives after the hold expired is marked refunded and never booked. A repeated result is applied once.
- **Cancelling an event wins cleanly.** No payment can start afterwards, and one already processing is refunded with no ticket issued.
- **Holds expire without a scheduler.** Every read and write treats an expired hold as free.
- **Check-in is a conditional update**, so racing scanners admit a ticket once.

The data model, state machines and scaling notes are in [docs/architecture.md](docs/architecture.md).

## Measured results

`npm run bench` sends 500 simulated buyers at a production build. These are medians of four runs in each mode, with the app, databases and load generator all on one laptop (Ryzen 5 7530U, 16 GB, Windows 11, Docker Desktop).

| 500 concurrent buyers | Redis + PostgreSQL | PostgreSQL only |
|---|---|---|
| Same two seats: buyers who got them | 1 | 1 |
| 200-seat event: seats sold / double-booked | 200 / 0 | 200 / 0 |
| 200-seat event: median hold request | 1.34 s | 2.25 s |

With the Redis fast path, the median hold request was about 40% faster. Total time to sell out varied too much between runs to claim a difference. Expect other absolute times on other hardware.

## Tests

```bash
npm test                              # 91 tests on a separate <db>_test database
npm run build && npm run test:e2e     # 8 browser journeys (uses your installed Chrome)
npm run typecheck && npm run lint
```

The 24 booking scenarios run twice, with and without Redis. They cover 25 buyers racing for the same seats, overlapping selections, racing and repeated payments, declines, late payments, expired holds, an event cancelled in the middle of payments and new holds, and five scanners on one ticket. Event times are tested with the server in three timezones, and the demo seed against a database that already has real orders.

CI runs all of this on Node 22 and 24, and builds the Docker image, on every pull request and every push to `main`.

## API

All JSON. Browser sessions use an HttpOnly cookie. Errors are `{ "error": { "code", "message" } }`.

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/register` · `/api/auth/login` · `/api/auth/logout` | Accounts and sessions |
| GET | `/api/auth/me` | Current user |
| GET | `/api/events?category=&q=` | Upcoming events with availability |
| GET | `/api/events/:id/seats` | Live seat map |
| POST | `/api/orders` | Hold seats `{ eventId, seatIds[] }` → PENDING order |
| GET / DELETE | `/api/orders/:id` | Read or cancel (release) a hold |
| POST | `/api/orders/:id/pay` | Pay; requires an `Idempotency-Key` header; `{ simulateDecline? }` |
| GET / POST | `/api/admin/events` | Admin overview / create event |
| PATCH | `/api/admin/events/:id` | Change status (`DRAFT`, `ON_SALE`, `CANCELLED`) |
| POST | `/api/admin/check-in` | `{ code, eventId? }` → `OK`, `ALREADY_CHECKED_IN`, `INVALID`, `WRONG_EVENT`, `EVENT_CANCELLED` |
| GET | `/api/health` | PostgreSQL and Redis status |

Holds, payments, logins and registrations are rate limited, in Redis when it is configured and per process otherwise.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | none | PostgreSQL connection string |
| `DATABASE_URL_UNPOOLED` | `DATABASE_URL` | Direct connection used for migrations by the Vercel build |
| `REDIS_URL` | empty | Turns on the Redis fast path and shared rate limits |
| `HOLD_MINUTES` | `8` | How long seats stay held during checkout |
| `BOOKING_FEE_CENTS` | `3000` | Fee per ticket, in paise (₹30) |
| `MOCK_PAYMENT_FAILURE_RATE` | `0` | Chance that the demo gateway declines at random |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | empty | Admin login, applied each time the seed runs. Without them there is no admin |
| `SEED_DEMO_DATA` | none | `true` seeds demo data when the container starts |
| `INSECURE_COOKIES` | none | `true` allows session cookies over plain HTTP in production mode |

## Deploying to Vercel

`vercel.json` sets the build command and region. A production deploy applies migrations over `DATABASE_URL_UNPOOLED`, builds, then updates the admin login and runs the demo seed. The seed adds whichever of the six demo events are missing, months ahead, and moves the ones on sale further ahead when any is less than 30 days away. It also moves demo seats that can still be bought from their old dollar prices to rupees, once. It never changes orders, tickets, events made in the admin console, or the status of a demo event you cancelled or unpublished. Migrations must stay additive, because the previous version keeps running until the new one is ready. Preview deploys only build, so a branch can never migrate the live database.

Set `DATABASE_URL` (pooled), `DATABASE_URL_UNPOOLED` (direct), `REDIS_URL`, `ADMIN_EMAIL` and `ADMIN_PASSWORD` for the **Production** environment only. There is no background worker to host, because expired holds are released when an event is viewed or a seat is held.

## Project layout

```
src/lib/           booking engine, seat locks, payments, auth, rate limits
src/app/api/       REST route handlers
src/app/           pages: events, checkout, orders, tickets, organiser view, admin
src/components/    seat picker, checkout panel, tickets, admin widgets
prisma/            schema, migrations, demo seed
tests/             unit/ (Vitest, real PostgreSQL) and e2e/ (Playwright)
scripts/           Vercel build, on-sale benchmark
```

## Limits

- The payment gateway and refunds are simulated. A real one needs signed webhooks, reconciliation and a job that sends refunds.
- Cancelling an event stops sales and check-in, and refunds payments still processing, but does not refund tickets already paid for.
- There is no email verification, password reset or ticket email yet.
- Per-address rate limits rely on a reverse proxy adding the client address. Login is also limited per account, which does not.
