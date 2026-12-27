import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const {createApp}=require('../app');
const {readConfig}=require('../config/env');
const {adminPages}=require('../services/admin-preview');
test('Admin routes and assets are private unless explicitly enabled locally',async()=>{
 const profiles=[{}, {}, {NODE_ENV:'production'}, {NODE_ENV:'production',APP_ENV:'acceptance'}, {NODE_ENV:'test'}];
 const assets=['/site/css/admin/admin.css','/site/scripts/admin/main.js','/site/scripts/admin/modules/model.js','/site/scripts/admin/modules/views.js'];
 for(const [i,env] of profiles.entries()){
  const srv=createApp({config:readConfig(env,{adminPreview:i!==1}),logger:{info(){},error(){}}}).listen(0,'127.0.0.1');
  await once(srv,'listening');const base='http://127.0.0.1:'+srv.address().port;
  try{
   for(const url of [...Object.keys(adminPages),...assets]){
    const response=await fetch(base+url);assert.equal(response.status,i===0?200:404,url);
    if(i===0){assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(response.headers.get('x-robots-tag'),'noindex, nofollow');}
    await response.arrayBuffer();
   }
   for(const url of ['/admin-pages/dashboard.html','/components/admin/layout.html','/site/scripts/%61dmin/main.js','/site/styles/admin/admin.scss','/demo-data/admin','/api/v1/admin/bookings']){
    assert.equal((await fetch(base+url)).status,404,url);
   }
   assert.equal((await fetch(base+'/admin',{method:'POST'})).status,i===0?405:404);
   assert.equal((await fetch(base+'/admin',{headers:{'x-forwarded-for':'127.0.0.1'}})).status,404);
   assert.equal((await fetch(base+'/admin',{headers:{'sec-fetch-site':'cross-site'}})).status,404);
   assert.equal((await fetch(base+'/health')).status,200);
   assert.equal((await fetch(base+'/')).status,200);
  }finally{await new Promise(resolve=>{srv.close(resolve);srv.closeAllConnections();});}
 }
});
