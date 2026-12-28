BEGIN;
ALTER TABLE "TableOccupancy"
  ADD COLUMN "arrivedAt" TIMESTAMPTZ(3),
  ADD COLUMN "actualGuestCount" INTEGER,
  ADD CONSTRAINT "TableOccupancy_actual_visit_check" CHECK (
    ("arrivedAt" IS NULL AND "actualGuestCount" IS NULL)
    OR ("arrivedAt" IS NOT NULL AND "actualGuestCount" IS NOT NULL
      AND "actualGuestCount" BETWEEN 1 AND 99
      AND "type" IN ('RESERVATION','OCCUPIED'))
  );
CREATE INDEX "TableOccupancy_arrivedAt_idx" ON "TableOccupancy"("arrivedAt");
CREATE INDEX "Booking_createdAt_idx" ON "Booking"("createdAt");
COMMIT;
