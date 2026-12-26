-- Additive only: the previous version of the site keeps running on this database during a deploy.
ALTER TABLE "Venue" ADD COLUMN "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata';
