import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {makeDemo,sortBookings,available,confirmBooking,cancelBooking,releaseTable,intervals,tables,today} from '../site/scripts/admin/modules/model.js';
import {bookingTable,esc,calendar,halls,settings} from '../site/scripts/admin/modules/views.js';
const require=createRequire(import.meta.url);
const {readConfig}=require('../config/env');
const {adminPages,renderAdminPage,canPreview}=require('../services/admin-preview');
const root=fileURLToPath(new URL('../',import.meta.url));
test('Admin preview requires explicit development opt-in and local request',()=>{
 const req={socket:{remoteAddress:'127.0.0.1'},headers:{host:'127.0.0.1:3000'}};
 const dev=readConfig({}, {adminPreview:true});
 assert.equal(canPreview(dev,req),true);
 assert.equal(canPreview(readConfig({}),req),false);
 assert.equal(canPreview(readConfig({ADMIN_UI_PREVIEW:'1'}),req),false);
 for(const env of [{NODE_ENV:'production'},{APP_ENV:'acceptance'},{NODE_ENV:'test'}])assert.equal(canPreview(readConfig(env,{adminPreview:true}),req),false);
 for(const headers of [{host:'example.org'},{host:'localhost:3000','x-forwarded-for':'127.0.0.1'},{host:'localhost','sec-fetch-site':'cross-site'}])assert.equal(canPreview(dev,{...req,headers}),false);
 assert.equal(canPreview(dev,{...req,socket:{remoteAddress:'10.0.0.1'}}),false);
});
test('Every admin route renders HTML layout and private assets, login is isolated',async()=>{
 assert.equal(Object.keys(adminPages).length,13);
 for(const [url,page] of Object.entries(adminPages)){
  const html=await renderAdminPage(root,page);
  assert.match(html,/<!doctype html>/);assert.match(html,/noindex,nofollow/);assert.match(html,/site\/css\/admin\/admin.css/);assert.match(html,new RegExp('data-page="'+page+'"'));
  assert.doesNotMatch(html,/\{\{[A-Z_]+\}\}/);
  if(url==='/admin/login'){assert.doesNotMatch(html,/class="sidebar"/);assert.match(html,/type="password"[^>]+disabled/);}
  else assert.match(html,/class="sidebar"/);
 }
 await assert.rejects(renderAdminPage(root,'../app'));
});
test('Booking view sorts numerically, unknown assigned table last, escapes values',()=>{
 const demo=makeDemo('2026-12-27');const sorted=sortBookings(demo.bookings);
 assert.deepEqual(sorted.map(b=>b.table??b.requested),[1,2,3,9,10,null]);
 assert.equal(esc('<img onerror="x">'),'&lt;img onerror=&quot;x&quot;&gt;');
 const html=bookingTable(sorted);assert.ok(html.indexOf('scope="col">Стол')<html.indexOf('scope="col">Гость'));
});
test('Demo confirmation requires compatible available table; release preserves status',()=>{
 const state=makeDemo('2026-12-27');assert.equal(confirmBooking(state,'B05',9),false);assert.equal(confirmBooking(state,'B05',4),true);assert.equal(state.bookings.find(b=>b.id==='B05').status,'CONFIRMED');
 assert.equal(releaseTable(state,'B05'),true);assert.equal(state.bookings.find(b=>b.id==='B05').status,'CONFIRMED');assert.equal(intervals(state,4,'2026-12-27').length,0);
 assert.equal(cancelBooking(state,'B01'),true);assert.equal(intervals(state,1,'2026-12-27').length,0);
});
test('Demo availability respects capacity and cleanup; state is isolated',()=>{
 const demo=makeDemo('2026-12-27');assert.equal(tables.length,27);assert.equal(tables.reduce((a,t)=>a+t.capacity,0),134);
 assert.equal(available(demo,'2026-12-27',1205,1295,4).some(t=>t.id===2),false);
 assert.equal(available(demo,'2026-12-27',1215,1305,4).some(t=>t.id===2),true);
 demo.settings.visit=99;assert.equal(makeDemo().settings.visit,90);
});
test('Calendar and map use all current table data; settings remain demo only',()=>{
 const demo=makeDemo(today()),filter={date:today(),time:'18:00',zone:'all'};
 assert.equal((halls(demo,filter).match(/class="map-table /g)||[]).length,27);
 assert.equal((calendar(demo,filter).match(/class="calendar-row"/g)||[]).length,27);
 assert.match(settings(demo),/Онлайн-бронирование отключено/);
});

test('Admin UI has a clear notification label and no demo wording',async()=>{
 const {readFile}=await import('node:fs/promises');
 const state=makeDemo('2026-12-27');
 const filter={date:'2026-12-27',time:'18:00',zone:'all',status:'ALL',search:''};
 for(const page of Object.values(adminPages)){
  const html=await renderAdminPage(root,page);
  assert.doesNotMatch(html,/демо/i);
 }
 const views=await import('../site/scripts/admin/modules/views.js');
 for(const html of [views.dashboard(state,filter.date),views.bookings(state,filter),views.calendar(state,filter),views.halls(state,filter),views.publications(state,'events'),views.media(state),views.users(state),views.settings(state),views.audit(state)]){
  assert.doesNotMatch(html,/демо/i);
 }
 assert.match(await renderAdminPage(root,'dashboard'),/Новые заявки<\/span><span id="new-count"/);
 assert.match(views.calendar(state,filter),/data-action="today"[^>]*>Сегодня/);
 const css=await readFile(new URL('../site/css/admin/admin.css',import.meta.url),'utf8');
 assert.match(css,/padding-right:\s*36px/);
 assert.match(css,/background-position:\s*right 12px center/);
 assert.match(css,/\.calendar-row > \.table-number\s*\{[^}]*position:\s*sticky/);
});

test('Local admin launch remains an explicit opt-in', async()=>{
 const {readFile}=await import('node:fs/promises');
 const {scripts}=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
 assert.doesNotMatch(scripts.dev,/--admin-preview/);
 assert.match(scripts['dev:admin'],/server\.js --admin-preview$/);
 assert.doesNotMatch(scripts.start,/--admin-preview/);
});
