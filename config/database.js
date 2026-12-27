'use strict';

const { assertIdentity } = require('./database-safety');

function createDatabase(config) {
  if (!config.database) throw new Error('DATABASE_URL is required');
  const { PrismaClient } = require('../generated/prisma');
  const { PrismaPg } = require('@prisma/adapter-pg');
  const { url, target, ...options } = config.database;
  const adapter = new PrismaPg({ connectionString: url, ...options,
    options: '-c timezone=UTC -c search_path=public' });
  const client = new PrismaClient({ adapter });
  let closing = false;
  let readiness;
  let disconnect;
  async function verify() {
    await assertIdentity(sql => client.$queryRawUnsafe(sql), target);
  }
  function ready() {
    if (closing) return Promise.resolve(false);
    if (!readiness) readiness = (async () => {
      try {
        await verify();
        const [row] = await client.$queryRaw`SELECT
          (SELECT count(*) = 10 FROM unnest(ARRAY['RestaurantSettings','WorkingHours','ScheduleException',
            'Hall','Table','Booking','TableOccupancy','Publication','PublicationTranslation','BookingThrottle']) AS names(name)
            WHERE to_regclass(format('public.%I', name)) IS NOT NULL) AS schema_ready,
          EXISTS (SELECT 1 FROM pg_constraint WHERE conname='table_occupancy_no_overlap'
            AND conrelid=to_regclass('public."TableOccupancy"') AND contype='x') AS exclusion,
          EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='public' AND tablename='Booking' AND indexname='Booking_idempotencyKey_key') AS idempotency`;
        if (!row?.schema_ready || !row.exclusion || !row.idempotency) return false;
        if (config.auth) {
          const [auth] = await client.$queryRaw`SELECT
            to_regclass('public."Employee"') IS NOT NULL AND
            to_regclass('public."AdminSession"') IS NOT NULL AND
            to_regclass('public."AdminAuditEvent"') IS NOT NULL AND
            to_regclass('public."AdminLoginThrottle"') IS NOT NULL AS ready`;
          if (!auth?.ready) return false;
        }
        const settings = await client.restaurantSettings.findUnique({ where: { id: 1 }, select: { id: true, bookingSlotMinutes: true, bookingConfigVersion: true } });
        return !closing && !!settings;
      } catch { return false; }
    })().finally(() => { readiness = undefined; });
    return readiness;
  }
  return {
    client, verify, ready,
    stop() { closing = true; },
    close() {
      closing = true;
      return disconnect ||= client.$disconnect();
    }
  };
}

module.exports = { createDatabase };
