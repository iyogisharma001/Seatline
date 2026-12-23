#!/bin/sh
set -e

echo "Applying database migrations..."
npx prisma migrate deploy

if [ "$SEED_DEMO_DATA" = "true" ]; then
  echo "Seeding demo data (skipped automatically if events exist)..."
  npx tsx prisma/seed.ts
fi

exec npx next start -H 0.0.0.0 -p "${PORT:-3000}"
