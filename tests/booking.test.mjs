import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { plans, zones, zoneFor, photoFor } from '../site/scripts/modules/booking-data.js';
const root = new URL('../', import.meta.url);

test('all 27 tables occur once in the full plan and their correct mobile area', () => {
  const full = plans.all.tables.map(t => t.id).sort((a,b) => a-b);
  const mobile = zones.flatMap(zone => plans[zone].tables.map(t => t.id)).sort((a,b) => a-b);
  assert.deepEqual(full, [...Array.from({length:26},(_,i)=>i+1).filter(id=>id!==5),50,100]);
  assert.deepEqual(full,mobile);
  assert.equal(new Set(full).size,27);
  assert.equal(zoneFor(50),'vip');
  assert.equal(zoneFor(100),'fireplace');
  assert.equal(zoneFor(26),'right');
  assert.equal(zoneFor(6),'left');
});
test('all visual assets exist and table rectangles fit their plans', async () => {
  for (const [key, plan] of Object.entries(plans)) {
    assert.ok((await stat(new URL('site/img/booking/'+key+'.webp',root))).size > 0);
    for (const t of plan.tables) {
      assert.ok(t.x-t.w/2>=0 && t.x+t.w/2<=100 && t.y-t.h/2>=0 && t.y+t.h/2<=100);
      assert.ok((await stat(new URL(photoFor(t.id).slice(1),root))).size > 0);
    }
  }

});
for (const page of ['public/index.html','public/en/index.html']) {
  test(page+': booking is after events and has four mobile zones, frontend booking form',async()=>{
    const html = await readFile(new URL(page,root),'utf8');
    assert.ok(html.indexOf('id="events"')<html.indexOf('id="booking"'));
    const section = html.match(/<section class="booking"[^>]*>[\s\S]*?<\/section>/)?.[0];
    assert.ok(section);
    assert.equal((section.match(/data-booking-zone="/g)||[]).length,4);
    assert.match(section,/<form class="booking__form" data-booking-form method="post">/);
    assert.match(section,/type="tel"/);
    assert.match(section,/data-booking-date/);
    assert.doesNotMatch(section,/Демонстрационная схема|Interactive preview/);
    assert.match(html,/<script type="module" src="\/site\/scripts\/main.js"><\/script>\s*<\/body>/);
  });
}
