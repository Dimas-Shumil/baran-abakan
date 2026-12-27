import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadProfile } from '../../scripts/db/environment.cjs';
import { createDatabase } from '../../config/database.js';
import { verifiedConnection } from '../../scripts/db/connection.cjs';

test('Migrated schema, seed, UTC and constraints', async () => {
  const config=loadProfile('test');
  const db=createDatabase(config);
  const c=await verifiedConnection(config);
  try {
    await db.verify();
    assert.equal(await db.ready(),true);
    assert.equal((await c.query('SHOW timezone')).rows[0].TimeZone,'UTC');
    const settings=await db.client.restaurantSettings.findUniqueOrThrow({where:{id:1}});
    assert.deepEqual([settings.visitDurationMinutes,settings.confirmationTimeoutMinutes,settings.cleanupDurationMinutes,settings.bookingHorizonDays,settings.onlineBookingEnabled],[90,15,5,30,false]);
    assert.equal(settings.bookingSlotMinutes,15);
    const configuredHalls=await db.client.hall.findMany({where:{planKey:{in:['left','right','fireplace','vip']}},include:{tables:true}});
    assert.equal(configuredHalls.length,4);
    assert.equal(configuredHalls.flatMap(h=>h.tables).length,27);
    const hall=await db.client.hall.create({data:{name:'test-'+randomUUID()}});
    try {
      await assert.rejects(db.client.table.create({data:{hallId:hall.id,number:'bad',capacity:0}}));
      const table=await db.client.table.create({data:{hallId:hall.id,number:'1',capacity:4}});
      await assert.rejects(db.client.table.create({data:{hallId:hall.id,number:'1',capacity:4}}));
      await assert.rejects(db.client.table.create({data:{hallId:randomUUID(),number:'2',capacity:4}}));
      const booking=await db.client.booking.create({data:{guestName:'Fixture',guestPhone:'fixture',guestCount:2,
        startsAt:new Date('2040-01-01T18:00:00+07:00'),endsAt:new Date('2040-01-01T19:30:00+07:00'),source:'ONLINE'}});
      assert.equal(booking.assignedTableId,null);
      assert.equal(booking.startsAt.toISOString(),'2040-01-01T11:00:00.000Z');
      await assert.rejects(db.client.booking.update({where:{id:booking.id},data:{status:'CONFIRMED'}}));
      await db.client.booking.delete({where:{id:booking.id}});
      await assert.rejects(db.client.hall.delete({where:{id:hall.id}}));
      await db.client.table.delete({where:{id:table.id}});
    } finally { await db.client.hall.delete({where:{id:hall.id}}); }
    await assert.rejects(c.query('UPDATE "RestaurantSettings" SET id=2 WHERE id=1'), {code:'23514'});
    await assert.rejects(c.query('INSERT INTO "WorkingHours" (id,weekday,"opensMinute","closesMinute") VALUES ($1,8,1,2)', [randomUUID()]),{code:'23514'});
    db.stop(); assert.equal(await db.ready(),false);
  } finally { await Promise.all([db.close(),c.end()]); }
});
