BEGIN;
ALTER TABLE "Booking" ADD COLUMN "archivedAt" TIMESTAMPTZ(3);
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_archived_status_check" CHECK ("archivedAt" IS NULL OR status IN ('CONFIRMED','CANCELLED'));
CREATE INDEX "Booking_archivedAt_createdAt_idx" ON "Booking"("archivedAt","createdAt");
COMMIT;
