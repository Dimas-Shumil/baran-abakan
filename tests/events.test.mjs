import {test} from 'node:test';
import assert from 'node:assert/strict';
import {upcomingEvents} from '../site/scripts/components/events.js';
import {sectionPalette} from '../site/scripts/modules/scroll-palette.js';
test('events exclude past and unpublished and sort without mutating source',()=>{
 const now=Date.parse('2026-12-24T00:00:00Z');
 const data=[{id:'later',published:true,startAt:'2026-12-28T00:00:00Z'},{id:'draft',published:false,startAt:'2026-12-25T00:00:00Z'},{id:'early',published:true,startAt:'2026-12-26T00:00:00Z'},{id:'past',published:true,startAt:'2026-12-23T00:00:00Z'}];
 assert.deepEqual(upcomingEvents(data,now).map(e=>e.id),['early','later']);
 assert.equal(data[0].id,'later');
});
test('palette endpoints and readable contrast at every scroll progress',()=>{
 const lum=c=>c.map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);
 const ratio=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
 assert.deepEqual(sectionPalette(0).bg,[33,23,16]);
 assert.deepEqual(sectionPalette(1).bg,[248,243,237]);
 for(let i=0;i<=1000;i++){const {bg,text,heading}=sectionPalette(i/1000);assert.ok(ratio(lum(bg),lum(text))>=4.5);assert.ok(ratio(lum(bg),lum(heading))>=4.5);}
});

test('demo event photos and New Year celebration are updated in both languages', async()=>{
 const {readFile}=await import('node:fs/promises');
 const events=JSON.parse(await readFile(new URL('../demo-data/events.json',import.meta.url),'utf8'));
 assert.equal(events[0].image,'/site/img/restaurant-about.webp');
 assert.equal(events[1].slug,'demo-new-year-kids');
 assert.equal(events[1].title.ru,'Детский новогодний праздник');
 assert.equal(events[1].title.en,'Children’s New Year celebration');
 assert.equal(events[1].image,'/site/img/restaurant-holiday.webp');
 assert.equal(events[2].image,'/site/img/event-dinner.webp');
 assert.ok(events.every(e=>e.demo===true));
 for(const event of events){
   const image=await readFile(new URL('..'+event.image,import.meta.url));
   assert.equal(image.toString('ascii',8,12),'WEBP');
 }
});
