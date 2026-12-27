import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderGrid,renderCatalog,detail } from '../services/public-content-views.js';
import { fetchNearestEvent } from '../site/scripts/modules/public-content.js';
import { pickNearestEvent } from '../site/scripts/modules/countdown.js';

const row={locale:'RU',type:'EVENT',slug:'test-gastro',title:'Тест <img onerror=alert(1)> $&',description:'<script>alert(1)</script>',eventStartsAt:'2027-01-01T12:00:00Z',imagePath:'https://bad.example/x.jpg'};
test('SSR cards are escaped, linked, have local fallback image and correct restaurant time',async()=>{
  for(const file of ['index.html','events.html']){
    const template=await readFile(new URL('../public/'+file,import.meta.url),'utf8');
    const html=renderGrid(template,[row],'RU');
    assert.match(html,/href="\/events\/test-gastro"/);
    assert.match(html,/Тест &lt;img onerror=alert\(1\)&gt; \$&amp;/);
    assert.doesNotMatch(html,/<script>alert\(1\)<\/script>|https:\/\/bad.example/);
    assert.match(html,/restaurant-about.webp/);
    assert.match(html,/19:00/);
    assert.match(html,/data-events-empty hidden/);
    assert.match(renderGrid(template,[],'RU'),/Пока нет актуальных публикаций/);
    assert.match(renderGrid(template,[],'RU',true),/Публикации временно недоступны/);
  }
  assert.match(detail(row,{...row,locale:'EN',slug:'test-dinner'}),/href="\/en\/events\/test-dinner"/);
  assert.match(detail(row,null),/name="robots" content="noindex,nofollow"/);
});
test('catalog filters, localized links and pagination retain category',async()=>{
  const html=await readFile(new URL('../public/en/events.html',import.meta.url),'utf8');
  const rendered=renderCatalog(html,{data:[],meta:{page:2,total:48,limit:12}},'EN','EVENT');
  assert.match(rendered,/href="\/en\/events\?type=events" aria-current="page"/);
  assert.match(rendered,/href="\/en\/events\?type=events&amp;page=3"/);
  assert.match(rendered,/href="\/events\?type=events&amp;page=2"/);
});
test('timer uses actual event API, excludes non-events and expires at visibility end',async()=>{
  const now=Date.parse('2026-12-27T00:00:00Z');
  const record={...row,visibleUntil:'2026-12-28T00:00:00Z'};
  const events=await fetchNearestEvent('en',async(url,options)=>{
    assert.equal(url,'/api/v1/events/nearest?locale=en');
    assert.equal(options.cache,'no-store');
    return {ok:true,json:async()=>({data:record})};
  });
  assert.equal(pickNearestEvent(events,now).slug,'test-gastro');
  assert.equal(pickNearestEvent(events,Date.parse(record.visibleUntil)),null);
  await assert.rejects(fetchNearestEvent('ru',async()=>({ok:true,json:async()=>({data:{...row,type:'NEWS'}})})));
  assert.deepEqual(await fetchNearestEvent('ru',async()=>({ok:true,json:async()=>({data:null})})),[]);
});
