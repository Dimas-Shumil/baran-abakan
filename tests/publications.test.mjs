import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { content,date,validateState,visibleWhere,publicRecord,adminQuery,publicQuery,images } from '../services/publications.js';
import { createApp } from '../app.js';
import { readConfig } from '../config/env.js';

test('Publication dates strictly validate UTC, calendar and intervals',()=>{
  assert.equal(date('2027-01-01T12:00:00Z').toISOString(),'2027-01-01T12:00:00.000Z');
  assert.equal(date('2027-01-01T12:00:00.012Z').toISOString(),'2027-01-01T12:00:00.012Z');
  for(const value of ['2027-02-29T00:00:00Z','2027-04-31T12:00:00Z','2027-01-01','2027-01-01T12:00:00+07:00','2027-01-01T24:00:00Z',42])assert.throws(()=>date(value));
  const a=new Date('2027-01-01'),b=new Date('2027-01-02');
  assert.throws(()=>validateState({type:'NEWS',status:'DRAFT',visibleFrom:b,visibleUntil:a},[]));
  assert.throws(()=>validateState({type:'NEWS',status:'DRAFT',eventStartsAt:a},[]));
  assert.throws(()=>validateState({type:'EVENT',status:'DRAFT',publishedAt:b,eventStartsAt:a},[]));
  assert.throws(()=>validateState({type:'EVENT',status:'PUBLISHED',publishedAt:a},[]));
});
test('Draft can be incomplete, publish requires RU/EN and slug',()=>{
  const result=content({type:'NEWS',translations:{RU:{title:'  Новость  '}}},{create:true});
  assert.equal(result.translations[0].title,'Новость');
  const row={type:'NEWS',status:'PUBLISHED',publishedAt:new Date('2027-01-01')};
  assert.throws(()=>validateState(row,result.translations));
  const complete=['RU','EN'].map(locale=>({locale,title:'Title',description:'Text',slug:'test-slug'}));
  assert.doesNotThrow(()=>validateState(row,complete));
  assert.throws(()=>validateState({...row,visibleUntil:new Date('2027-01-02')},complete,{publishing:true,now:new Date('2027-01-03')}));
});
test('Strict input, pagination, immutable type and image allowlist',()=>{
  for(const value of [{type:'INVALID'},{type:'EVENT',status:'PUBLISHED'},{type:'EVENT',imagePath:'/site/img/../secret'},{type:'EVENT',imagePath:'https://example.com/image.jpg'},{type:'EVENT',translations:{RU:{slug:'<script>'}}},{type:'NEWS',translations:{RU:{description:'a'.repeat(5001)}}}])assert.throws(()=>content(value,{create:true}));
  assert.throws(()=>content({version:1,type:'NEWS'}));
  assert.throws(()=>content({version:0}));
  assert.doesNotThrow(()=>content({type:'NEWS',imagePath:images[0].path},{create:true}));
  assert.deepEqual(adminQuery({type:'NEWS',limit:'10',page:'2'}),{where:{type:'NEWS'},page:2,limit:10,skip:10});
  for(const q of [{page:'0'},{limit:'101'},{type:['NEWS']},{status:'invalid'},{locale:'XX'}])assert.throws(()=>adminQuery(q));
  assert.throws(()=>publicQuery({locale:'XX'}));
});
test('Public predicate excludes future, expired and past event records; DTO has no internal data',()=>{
  const now=new Date('2027-01-01');
  assert.deepEqual(visibleWhere(now,'EVENT'),{status:'PUBLISHED',publishedAt:{lte:now},type:'EVENT',AND:[
    {OR:[{visibleFrom:null},{visibleFrom:{lte:now}}]},{OR:[{visibleUntil:null},{visibleUntil:{gt:now}}]},
    {OR:[{type:{not:'EVENT'}},{eventStartsAt:{gte:now}}]}
  ]});
  const row={id:'fixture',type:'NEWS',status:'PUBLISHED',version:3,createdAt:now,publishedAt:now,translations:[{locale:'RU',title:'Title',description:'Text',slug:'title'}]};
  assert.equal(publicRecord(row,'EN'),null);
  const dto=publicRecord(row,'RU');
  for(const key of ['version','status','createdAt','translations'])assert.equal(Object.hasOwn(dto,key),false);
});
test('Routes fail closed without database and admin modules stay private',async()=>{
  const server=createApp({config:readConfig({}),logger:{info(){},error(){}}}).listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  try{
    assert.equal((await fetch(base+'/api/v1/events')).status,503);
    assert.equal((await fetch(base+'/api/v1/admin/publications')).status,404);
    assert.equal((await fetch(base+'/site/scripts/admin/publications.js')).status,404);
    assert.equal((await fetch(base+'/api/v1/events',{method:'POST'})).status,405);
    assert.equal((await fetch(base+'/api/v1/feed')).status,404);
  }finally{await new Promise(r=>{server.close(r);server.closeAllConnections();});}
});
test('Every media option exists and the production shell uses the live module',async()=>{
  for(const i of images)assert.ok((await readFile(new URL('..'+i.path,import.meta.url))).length>0);
  const shell=await readFile(new URL('../site/scripts/admin/auth-shell.js',import.meta.url),'utf8');
  assert.match(shell,/initPublications/);
  const js=await readFile(new URL('../site/scripts/admin/publications.js',import.meta.url),'utf8');
  assert.doesNotMatch(js,/\.innerHTML|localStorage|makeDemo/);
});
