#!/bin/sh
# Build command on Vercel. Only production deploys touch the database, so
# preview builds of a branch can never migrate or seed the live one.
set -e

if [ "$VERCEL_ENV" = "production" ]; then
  # Migrations take a session-level lock, which a transaction pooler cannot hold.
  DATABASE_URL="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}" npx prisma migrate deploy
fi

npx next build
node scripts/check-share-fonts.mjs

# Seeding comes last, so a failed build never changes the live events.
if [ "$VERCEL_ENV" = "production" ]; then
  npx tsx prisma/seed.ts --demo
fi
