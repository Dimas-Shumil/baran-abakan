import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { tables, dateBounds, timeSlots, previewAvailability, validContact } from '../site/scripts/modules/booking-preview.js';

const now=new Date('2026-12-26T04:00:00Z');
test('27 tables and 134 seats, with the supplied capacity assignments',()=>{
  assert.equal(tables.length,27);
  assert.equal(tables.reduce((sum,t)=>sum+t.capacity,0),134);
  assert.deepEqual(tables.filter(t=>t.capacity===6).map(t=>t.id).sort((a,b)=>a-b),[6,7,8,9,21,22]);
  assert.equal(tables.find(t=>t.id===50).capacity,10);
  assert.equal(tables.find(t=>t.id===100).capacity,12);
});
test('booking window uses Abakan local time and closes at 01:00',()=>{
  assert.deepEqual(dateBounds(now),{minDate:'2026-12-26',maxDate:'2027-01-25'});
  assert.equal(timeSlots('2026-12-26',now)[0],'11:15');
  assert.equal(timeSlots('2026-12-26',now).at(-1),'23:30');
  assert.equal(timeSlots('2026-12-27',now)[0],'11:00');
  assert.deepEqual(timeSlots('2027-01-26',now),[]);
  assert.equal(previewAvailability({},new Date('2026-12-26T16:45:00Z')).date,'2026-12-27');
});
test('capacity filtering never asserts a table is occupied',()=>{
  const result=previewAvailability({guests:10},now);
  assert.deepEqual(result.tables.filter(t=>t.status==='available').map(t=>t.id).sort((a,b)=>a-b),[50,100]);
  assert.equal(previewAvailability({guests:12},now).tables.filter(t=>t.status==='available')[0].id,100);
  assert.ok(result.tables.every(t=>['available','unavailable'].includes(t.status)));
  assert.equal(previewAvailability({guests:13},now).tables.filter(t=>t.status==='available').length,0);
});
test('local contact validation and no calls to a booking backend or persistent storage',async()=>{
  assert.ok(validContact('Тестовый гость','+7 (999) 000-00-00'));
  assert.ok(!validContact('А','123'));
  const js=await readFile(new URL('../site/scripts/modules/booking.js',import.meta.url),'utf8');
  assert.doesNotMatch(js,/\bfetch\(|XMLHttpRequest|navigator\.sendBeacon|localStorage|sessionStorage|\/api\/booking/);
  assert.match(js,/event\.preventDefault\(\)/);
  assert.match(js,/form\.reset\(\)/);
});
