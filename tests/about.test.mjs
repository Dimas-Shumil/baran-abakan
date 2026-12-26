import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
for(const file of ['public/index.html','public/en/index.html']){
 test(file+': Hero, About, Menu, Events order and only About has scroll palette',async()=>{
  const html=await readFile(new URL('../'+file,import.meta.url),'utf8');
  const ids=[...html.matchAll(/<section\b[^>]*\bid="([^"]+)"/g)].map(m=>m[1]);
  assert.deepEqual(ids.slice(0,4),['hero','about','menu','events']);
  assert.equal(ids.filter(id=>id==='about').length,1);
 assert.match(html,/<section\s+class="about"\s+id="about"[^>]+data-scroll-palette\s*>/);
  assert.equal((html.match(/data-scroll-palette/g) || []).length, 1);
  assert.match(html,/\/site\/img\/restaurant-hall-bar\.webp/);
 });
}
for(const file of ['public/index.html','public/en/index.html']){
 test(file+': disclosure control follows introduction and all content is preserved in panel',async()=>{
  const html=await readFile(new URL('../'+file,import.meta.url),'utf8');
  assert.match(html,/<p class="about__intro">[^<]+<\/p>\s*<button[^>]+aria-controls="about-details"[^>]+hidden/);
  assert.match(html,/<div class="about__details" id="about-details" data-about-details>[\s\S]*?<ul class="about__features">[\s\S]*?<p class="about__closing">/);
 });
}
