BEGIN;
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('NEW', 'CONFIRMED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BookingSource" AS ENUM ('ONLINE', 'MANUAL');

-- CreateEnum
CREATE TYPE "OccupancyType" AS ENUM ('HOLD', 'RESERVATION', 'OCCUPIED', 'BLOCKED');

-- CreateTable
CREATE TABLE "RestaurantSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Krasnoyarsk',
    "visitDurationMinutes" INTEGER NOT NULL DEFAULT 90,
    "confirmationTimeoutMinutes" INTEGER NOT NULL DEFAULT 15,
    "cleanupDurationMinutes" INTEGER NOT NULL DEFAULT 15,
    "bookingHorizonDays" INTEGER NOT NULL DEFAULT 30,
    "onlineBookingEnabled" BOOLEAN NOT NULL DEFAULT false,
    "menuUrl" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RestaurantSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkingHours" (
    "id" UUID NOT NULL,
    "weekday" INTEGER NOT NULL,
    "opensMinute" INTEGER NOT NULL,
    "closesMinute" INTEGER NOT NULL,

    CONSTRAINT "WorkingHours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleException" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "closed" BOOLEAN NOT NULL DEFAULT false,
    "opensMinute" INTEGER,
    "closesMinute" INTEGER,

    CONSTRAINT "ScheduleException_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Hall" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Hall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Table" (
    "id" UUID NOT NULL,
    "hallId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "layout" JSONB,
    "onlineBookingEnabled" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Table_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Booking" (
    "id" UUID NOT NULL,
    "guestName" TEXT NOT NULL,
    "guestPhone" TEXT NOT NULL,
    "guestCount" INTEGER NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "requestedTableId" UUID,
    "assignedTableId" UUID,
    "status" "BookingStatus" NOT NULL DEFAULT 'NEW',
    "source" "BookingSource" NOT NULL,
    "expiresAt" TIMESTAMPTZ(3),
    "confirmedAt" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TableOccupancy" (
    "id" UUID NOT NULL,
    "tableId" UUID NOT NULL,
    "bookingId" UUID,
    "type" "OccupancyType" NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "blockedUntil" TIMESTAMPTZ(3) NOT NULL,
    "releasedAt" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TableOccupancy_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkingHours_weekday_opensMinute_key" ON "WorkingHours"("weekday", "opensMinute");

-- CreateIndex
CREATE UNIQUE INDEX "ScheduleException_date_key" ON "ScheduleException"("date");

-- CreateIndex
CREATE UNIQUE INDEX "Table_hallId_number_key" ON "Table"("hallId", "number");

-- CreateIndex
CREATE INDEX "Booking_status_startsAt_idx" ON "Booking"("status", "startsAt");

-- CreateIndex
CREATE INDEX "Booking_status_expiresAt_idx" ON "Booking"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "Booking_requestedTableId_idx" ON "Booking"("requestedTableId");

-- CreateIndex
CREATE INDEX "Booking_assignedTableId_idx" ON "Booking"("assignedTableId");

-- CreateIndex
CREATE INDEX "TableOccupancy_bookingId_idx" ON "TableOccupancy"("bookingId");

-- CreateIndex
CREATE INDEX "TableOccupancy_tableId_startsAt_idx" ON "TableOccupancy"("tableId", "startsAt");

-- AddForeignKey
ALTER TABLE "Table" ADD CONSTRAINT "Table_hallId_fkey" FOREIGN KEY ("hallId") REFERENCES "Hall"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_requestedTableId_fkey" FOREIGN KEY ("requestedTableId") REFERENCES "Table"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_assignedTableId_fkey" FOREIGN KEY ("assignedTableId") REFERENCES "Table"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TableOccupancy" ADD CONSTRAINT "TableOccupancy_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "Table"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TableOccupancy" ADD CONSTRAINT "TableOccupancy_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Дополнительные ограничения, не представимые в Prisma DSL.
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "RestaurantSettings" ADD CONSTRAINT settings_singleton CHECK ("id" = 1),
  ADD CONSTRAINT settings_durations CHECK ("visitDurationMinutes" > 0 AND "confirmationTimeoutMinutes" > 0 AND "cleanupDurationMinutes" >= 0 AND "bookingHorizonDays" > 0);
-- Минуты от начала локального дня; закрытие до следующих суток.
ALTER TABLE "WorkingHours" ADD CONSTRAINT working_hours_valid CHECK (
  "weekday" BETWEEN 1 AND 7 AND "opensMinute" BETWEEN 0 AND 1439
  AND "closesMinute" > "opensMinute" AND "closesMinute" <= "opensMinute" + 1440);
ALTER TABLE "ScheduleException" ADD CONSTRAINT schedule_exception_valid CHECK (
  ("closed" AND "opensMinute" IS NULL AND "closesMinute" IS NULL) OR
  (NOT "closed" AND "opensMinute" IS NOT NULL AND "closesMinute" IS NOT NULL
    AND "opensMinute" BETWEEN 0 AND 1439 AND "closesMinute" > "opensMinute"
    AND "closesMinute" <= "opensMinute" + 1440));
ALTER TABLE "Table" ADD CONSTRAINT table_capacity_positive CHECK ("capacity" > 0);
ALTER TABLE "Booking" ADD CONSTRAINT booking_guest_count CHECK ("guestCount" > 0),
  ADD CONSTRAINT booking_interval CHECK ("endsAt" > "startsAt"),
  ADD CONSTRAINT booking_status_shape CHECK (
    ("status" = 'NEW' AND "confirmedAt" IS NULL AND "cancelledAt" IS NULL) OR
    ("status" = 'CONFIRMED' AND "assignedTableId" IS NOT NULL AND "confirmedAt" IS NOT NULL AND "cancelledAt" IS NULL) OR
    ("status" = 'CANCELLED' AND "cancelledAt" IS NOT NULL));
ALTER TABLE "TableOccupancy" ADD CONSTRAINT occupancy_interval CHECK (
    "endsAt" > "startsAt" AND "blockedUntil" >= "endsAt"),
  ADD CONSTRAINT occupancy_booking_required CHECK ("type" NOT IN ('HOLD','RESERVATION') OR "bookingId" IS NOT NULL),
  ADD CONSTRAINT table_occupancy_no_overlap EXCLUDE USING gist (
    "tableId" WITH =, tstzrange("startsAt", "blockedUntil", '[)') WITH &&
  ) WHERE ("cancelledAt" IS NULL);
COMMIT;
