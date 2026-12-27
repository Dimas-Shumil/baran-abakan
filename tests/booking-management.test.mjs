import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLocal,contact,interval} from '../services/booking-management.js';
test('Validation: restaurant time, invalid calendar dates, contacts and intervals',()=>{
  assert.equal(parseLocal('2027-01-03T00:15').toISOString(),'2027-01-02T17:15:00.000Z');
  for(const date of ['2027-02-29T12:00','2027-01-01T24:00','2027-01-01T12:00Z'])assert.throws(()=>parseLocal(date),{status:400});
  assert.deepEqual(contact(' Иван ','8 (999) 123-45-67'),{guestName:'Иван',guestPhone:'+79991234567'});
  assert.throws(()=>contact('Иван','<script>'),{status:400});
  const now=parseLocal('2027-01-03T10:00');
  const cfg={settings:{bookingSlotMinutes:15,bookingHorizonDays:30,cleanupDurationMinutes:5},workingHours:[{weekday:7,opensMinute:660,closesMinute:1500}],exceptions:[]};
  const range=interval({startsAt:'2027-01-03T23:30',endsAt:'2027-01-04T00:30'},cfg,now);
  assert.equal(range.blockedUntil-range.endsAt,300000);
  assert.throws(()=>interval({startsAt:'2027-01-03T12:01',endsAt:'2027-01-03T13:00'},cfg,now),{status:400});
  assert.throws(()=>interval({startsAt:'2027-01-03T23:30',endsAt:'2027-01-04T01:30'},cfg,now),{status:409});
  assert.equal(interval({startsAt:'2027-01-03T12:00',endsAt:'2027-01-03T13:00'},cfg,now,{block:true}).blockedUntil.getTime(),parseLocal('2027-01-03T13:00').getTime());
});
