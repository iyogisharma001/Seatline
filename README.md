# Ticket Booking Engine · Stagepass

A full-stack event ticketing platform built with **Next.js 15, TypeScript, PostgreSQL (Prisma) and Redis**. Buyers pick exact seats on a live seat map. The seats are held while the buyer pays, and checkout issues QR tickets. Organisers get an admin console with sales, live holds, event management and door check-in.

The interesting part is the booking engine underneath: double-booking is impossible under concurrency, payments are idempotent, and holds expire safely. Integration tests cover each of these guarantees, and a browser test walks the whole journey.

## Features

| For buyers | For organisers |
|---|---|
| Browse and search upcoming events by category, venue or city | Dashboard: revenue, tickets sold, occupancy, live holds, failed/refunded payments |
| Live seat map (polls every 4s) with premium and standard tiers | Per-event sales bars (sold / held / free) and check-in progress |
| Hold up to N seats with a visible countdown (default 8 min) | Create events: the venue's seats are generated with tiered pricing |
| Checkout with a demo gateway (approve or simulate a decline) | Publish, unpublish or cancel events |
| QR tickets, ticket wallet and order history | Door check-in by code or USB/Bluetooth scanner, one admit per ticket |
| Accounts with scrypt-hashed passwords and HttpOnly sessions | Activity feed of holds, payments, refunds and check-ins |

## Quick start

Requirements: Node 22+, Docker Desktop.

```bash
cp .env.example .env
docker compose up -d postgres redis   # Postgres on :5434, Redis on :6380
npm install
npx prisma migrate deploy
npm run db:seed
npm run dev                            # http://localhost:3000
```

Demo accounts (seeded):

| Role | Email | Password |
|---|---|---|
| Buyer (has tickets) | `fan@demo.test` | `fan-demo-123` |
| Admin | `admin@demo.test` | `admin-demo-123` |

**Everything in Docker:** `docker compose --profile app up --build` builds the app image, applies migrations, seeds demo data and serves on http://localhost:3000.

## Tests

```bash
npm test          # 33 integration tests against a separate <db>_test database
npm run build && npm run test:e2e   # Playwright: the full buyer + door-staff journey in Chrome
npm run typecheck && npm run lint
```

The booking suite runs twice: once with PostgreSQL locking only and once with Redis in front, so both paths are proven. It covers:

- 25 concurrent buyers racing for the same seats: exactly one wins, and no partial holds
- overlapping seat sets (`[B1,B2]` vs `[B2,B3]`) never half-succeed
- a repeated `Idempotency-Key` replays the original payment; reusing a key on another order is rejected
- a decline keeps the hold so the buyer can retry
- an expired hold can't be charged, and its seats go back on sale
- a gateway success that arrives after expiry is refunded, never booked
- five scanners racing on one ticket admit it exactly once

GitHub Actions runs typecheck, lint, the integration tests, the build, the Playwright tests and a Docker image build on every push and PR.

## How the booking engine works

```
 Buyer ── POST /api/orders ──► Redis Lua: lock ALL seat keys or NONE (fast reject, TTL = hold)
                                   │
                                   ▼
                         PostgreSQL transaction (source of truth)
                         SELECT … FOR UPDATE (stable order) → check → UPDATE … HELD
                         INSERT Order(PENDING, expiresAt)
                                   │
 Buyer ── POST /api/orders/:id/pay (Idempotency-Key) ──► Payment(PROCESSING, unique key)
                                   │                      → gateway.charge()
                                   ▼
                         finalizePayment (row-locks the order)
                         ok + hold alive  → seats BOOKED, tickets issued, order PAID
                         declined         → payment FAILED, hold kept for retry
                         ok + hold expired→ payment REFUNDED, seats released
```

- **Correctness lives in PostgreSQL.** Seat rows are locked `FOR UPDATE` in a stable order, which avoids deadlocks, and updated with a conditional `WHERE status = AVAILABLE OR hold expired`. A single updated-row count proves all seats moved together.
- **Redis is an optimisation.** One Lua script acquires every seat key or none, so contended requests are rejected without touching a row lock. If Redis is down or unconfigured, the engine runs on PostgreSQL alone (`/api/health` reports which).
- **Holds expire lazily.** An expired `HELD` seat counts as available everywhere, and the next hold can take it. `expireStaleOrders()` tidies orders and seats whenever an event or the admin dashboard loads, so no cron job is required.
- **Payments are a small saga.** Each payment row has a unique idempotency key. `finalizePayment` is idempotent and row-locks the order, so a late or duplicate gateway success becomes a refund, never a second booking.
- **Check-in is race-safe.** `UPDATE … WHERE checkedInAt IS NULL` admits a ticket once, however many scanners fire.

See [docs/architecture.md](docs/architecture.md) for the data model, state machines and scaling notes.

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

Holds, payments, logins and registrations are rate limited (Redis-backed, with an in-process fallback).

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | – | PostgreSQL connection string |
| `REDIS_URL` | empty | Enables the Redis lock fast path and shared rate limits |
| `HOLD_MINUTES` | `8` | How long seats stay held during checkout |
| `BOOKING_FEE_CENTS` | `150` | Fee per ticket |
| `MOCK_PAYMENT_FAILURE_RATE` | `0` | Random decline probability for the demo gateway |
| `SEED_DEMO_DATA` | – | `true` seeds demo data on container start |

## Project layout

```
prisma/            schema, migrations, demo seed
src/lib/           booking engine (booking.ts), locks, payments, auth, catalog, rate limits
src/app/api/       REST route handlers
src/app/           pages: events, seat map, checkout, orders, tickets, admin
src/components/    seat picker, checkout panel, tickets, admin widgets
tests/unit/        Vitest integration tests (real PostgreSQL, optional Redis)
tests/e2e/         Playwright journey tests
```

## Limits and next steps

The payment gateway is simulated and moves no money. To take real payments, replace `charge()` in `src/lib/payments.ts` with a provider adapter, such as Stripe or Razorpay in test mode, and verify its signed webhooks into `finalizePayment()`. Other production gaps: email verification and password reset, ticket emails/PDFs, camera-based QR scanning, refunds for cancelled events, and push updates (SSE) instead of seat-map polling.
