BEGIN;
ALTER TABLE "Booking" ADD COLUMN "idempotencyKey" UUID;
CREATE UNIQUE INDEX "Booking_idempotencyKey_key" ON "Booking"("idempotencyKey");
CREATE TABLE "BookingThrottle" (
  "key" VARCHAR(64) PRIMARY KEY,
  "count" INTEGER NOT NULL CHECK ("count" > 0),
  "expiresAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "BookingThrottle_expiresAt_idx" ON "BookingThrottle"("expiresAt");
COMMIT;
