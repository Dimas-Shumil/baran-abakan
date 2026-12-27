import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { parseSettings, slotsForDate, parseQuery, tableState, createBookingFoundation } from '../services/booking-foundation.js';
import { fetchAvailability } from '../site/scripts/modules/booking-availability.js';
import { createApp } from '../app.js';
import { readConfig } from '../config/env.js';

const settings={id:1,timezone:'Asia/Krasnoyarsk',visitDurationMinutes:90,confirmationTimeoutMinutes:15,cleanupDurationMinutes:5,bookingHorizonDays:30,bookingSlotMinutes:15,onlineBookingEnabled:true,bookingConfigVersion:1};
const now=new Date('2026-12-27T04:00:00Z');
const weekly=Array.from({length:7},(_,i)=>({weekday:i+1,opensMinute:660,closesMinute:1500}));
const payload={version:1,visitDurationMinutes:90,confirmationTimeoutMinutes:15,cleanupDurationMinutes:5,bookingHorizonDays:30,bookingSlotMinutes:15,onlineBookingEnabled:true,workingHours:weekly,exceptions:[]};

test('settings permit 5 minute cleaning, 15/30 minute slots, overnight schedule; reject invalid or overlapping input',()=>{
  assert.equal(parseSettings(payload).fields.cleanupDurationMinutes,5);
  for(const bad of [{cleanupDurationMinutes:-1},{bookingSlotMinutes:20},{bookingHorizonDays:0},{onlineBookingEnabled:'true'},{workingHours:[]},{workingHours:[{weekday:7,opensMinute:1320,closesMinute:1560},{weekday:1,opensMinute:0,closesMinute:180}]},{exceptions:[{date:'2026-02-30',closed:true}]},{exceptions:[{date:'2026-12-28',closed:true,opensMinute:0,closesMinute:60}]}]){
    assert.throws(()=>parseSettings({...payload,...bad}),{status:400});
  }
});
test('local dates, opening hours, previous-day shift and closing exception',()=>{
  const slots=slotsForDate('2026-12-27',weekly,[],settings,now);
  assert.equal(slots[0],'11:15');assert.equal(slots.at(-1),'23:30');
  const short={...settings,visitDurationMinutes:30};
  assert.ok(slotsForDate('2026-12-28',weekly,[],short,now).includes('00:30'));
  const closed=[{date:new Date('2026-12-28'),closed:true}];
  assert.deepEqual(slotsForDate('2026-12-28',weekly,closed,settings,now),[]);
  assert.equal(slotsForDate('2026-12-27',weekly,closed,settings,now).at(-1),'22:30');
  const special=[{date:new Date('2026-12-28'),closed:false,opensMinute:720,closesMinute:1020}];
  assert.equal(slotsForDate('2026-12-28',weekly,special,settings,now)[0],'12:00');
});
test('date and guest query are strict and limited by local booking horizon',()=>{
  assert.equal(parseQuery({},settings,now).minDate,'2026-12-27');
  assert.equal(parseQuery({},settings,now).maxDate,'2027-01-26');
  for(const q of [{date:'2027-01-27'},{date:'2026-02-30'},{time:'25:00'},{guests:'0'},{guests:['2']},{extra:'true'}])assert.throws(()=>parseQuery(q,settings,now),{status:400});
});
test('state derives from capacity, active flags, hold, reservation and block',()=>{
  const t={capacity:4,active:true,onlineBookingEnabled:true},h={active:true};
  for(const [type,expected] of [['HOLD','held'],['RESERVATION','busy'],['OCCUPIED','busy'],['BLOCKED','blocked']])assert.equal(tableState(t,h,[{type}],2,false),expected);
  assert.equal(tableState(t,h,[],2,false),'available');
  assert.equal(tableState(t,h,[],5,false),'unavailable');
  assert.equal(tableState({...t,onlineBookingEnabled:false},h,[],2,false),'unavailable');
  assert.equal(tableState({...t,onlineBookingEnabled:false},h,[],2,true),'available');
  assert.equal(tableState({...t,active:false},h,[],2,true),'unavailable');
});
test('availability uses a snapshot, 95 minute protected interval, excludes cancelled/expired holds, no guest data',async()=>{
  let filter;
  const client={$transaction:async(fn,options)=>{
    assert.equal(options.isolationLevel,'RepeatableRead');
    return fn({restaurantSettings:{findUnique:async()=>settings},workingHours:{findMany:async()=>weekly},scheduleException:{findMany:async()=>[]},
      hall:{findMany:async()=>[{id:'private',planKey:'left',active:true,tables:[{id:'one',number:'1',capacity:4,active:true,onlineBookingEnabled:true},{id:'two',number:'2',capacity:4,active:true,onlineBookingEnabled:true}]}]},
      tableOccupancy:{findMany:async({where,select})=>{filter=where;assert.deepEqual(select,{tableId:true,type:true});return [{tableId:'one',type:'HOLD'}];}}});
  }};
  const result=await createBookingFoundation(client).availability({date:'2026-12-27',time:'18:00',guests:'2'},{now});
  assert.equal(filter.startsAt.lt.toISOString(),'2026-12-27T12:35:00.000Z');
  assert.equal(filter.blockedUntil.gt.toISOString(),'2026-12-27T11:00:00.000Z');
  assert.equal(filter.cancelledAt,null);assert.equal(filter.NOT.booking.is.expiresAt.lte,now);
  assert.deepEqual(result.tables.map(t=>t.status),['held','available']);assert.equal(result.acceptingBookings,false);
  assert.doesNotMatch(JSON.stringify(result),/private|guestPhone|guestName|bookingId/);
});
test('settings writes use version checks, transaction and audit, stale request does not replace schedule',async()=>{
  const calls=[];
  const tx={restaurantSettings:{updateMany:async({where,data})=>{calls.push('version');assert.equal(where.bookingConfigVersion,1);assert.equal(data.cleanupDurationMinutes,5);return {count:0};}},
    workingHours:{deleteMany:async()=>calls.push('delete')},adminAuditEvent:{create:async()=>calls.push('audit')}};
  await assert.rejects(createBookingFoundation({$transaction:fn=>fn(tx)}).updateSettings(payload,'actor'),{status:409});
  assert.deepEqual(calls,['version']);
});
test('live availability never falls back to prototype on failure',async()=>{
  let called;
  await assert.rejects(fetchAvailability({date:'2026-12-27',time:'18:00',guests:2},undefined,async(url,options)=>{called={url,options};return {ok:false};}));
  assert.match(called.url,/^\/api\/v1\/booking\/availability\?/);
  assert.equal(called.options.method,undefined);
  const js=await readFile(new URL('../site/scripts/modules/booking.js',import.meta.url),'utf8');
  assert.match(js,/if\(!live\)/);
  assert.match(js,/sendBooking\(attempt.payload,attempt.key\)/);
});
test('without database availability fails closed; public production page never displays prototype availability',async()=>{
  const server=createApp({config:readConfig({NODE_ENV:'production'}),logger:{info(){},error(){}}}).listen(0,'127.0.0.1');
  await once(server,'listening');const url='http://127.0.0.1:'+server.address().port;
  try{
    assert.equal((await fetch(url+'/api/v1/booking/availability')).status,503);
    assert.equal((await fetch(url+'/api/v1/booking/availability',{method:'POST'})).status,405);
    assert.equal((await fetch(url+'/api/v1/bookings',{method:'POST'})).status,503);
    assert.equal((await fetch(url+'/api/v1/admin/booking/settings')).status,404);
    assert.equal((await fetch(url+'/site/scripts/admin/booking-foundation.js')).status,404);
    assert.match(await (await fetch(url+'/')).text(),/data-booking-mode="live"/);
  }finally{await new Promise(r=>{server.close(r);server.closeAllConnections();});}
});
