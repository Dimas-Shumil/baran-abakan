import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHmac,createHash} from 'node:crypto';
import {once} from 'node:events';
import http from 'node:http';
import {loadProfile} from '../../scripts/db/environment.cjs';
import {createDatabase} from '../../config/database.js';
import {makePersistentThrottle,WINDOW} from '../../services/admin-login-throttle.js';
import {hashPassword} from '../../services/passwords.js';
import {createApp} from '../../app.js';

test('PostgreSQL serializes parallel failures, persists locks and expires without extending blocked retries',async()=>{
 const db=createDatabase(loadProfile('test'));
 const secret=randomBytes(32).toString('hex'), keys=[];
 const key=(scope,value)=>{const k=createHmac('sha256',secret).update(scope+'\0'+value).digest('hex');keys.push(k);return k;};
 let now=Date.now();
 const username='parallel-'+randomUUID(), resetName='reset-'+randomUUID();
 key('account',username);key('account',resetName);key('ip','198.51.100.1');key('ip','198.51.100.2');
 try{
  await db.verify();
  const make=()=>makePersistentThrottle(db.client,secret,{clock:()=>now});
  const services=[make(),make()];
  const fail=async()=>null;
  const first=await Promise.all(Array.from({length:5},(_,i)=>services[i%2].attempt(username,fail)));
  assert.equal(first.filter(x=>x.allowed).length,4);
  assert.equal(first.filter(x=>!x.allowed).length,1);
  const reopened=make();
  let called=false;
  now+=61_000;
  const denied=await reopened.attempt(username,async()=>{called=true;return {};});
  assert.equal(called,false);assert.equal(denied.retryAfter,839);
  now+=WINDOW-61_000;
  assert.equal((await reopened.attempt(username,fail)).allowed,true);
  for(let i=0;i<4;i++)assert.equal((await reopened.attempt(resetName,fail)).allowed,true);
  assert.equal((await reopened.attempt(resetName,async()=>({id:'fixture'}))).employee.id,'fixture');
  for(let i=0;i<4;i++)assert.equal((await reopened.attempt(resetName,fail)).allowed,true);
  assert.equal((await reopened.attempt(resetName,fail)).allowed,false);
  for(let i=0;i<15;i++)assert.equal((await reopened.takeIp('198.51.100.1')).allowed,true);
  assert.equal((await make().takeIp('198.51.100.1')).retryAfter,900);
  assert.equal((await make().takeIp('198.51.100.2')).allowed,true);
 }finally{
  await db.client.adminLoginThrottle.deleteMany({where:{key:{in:keys}}});
  await db.close();
 }
});

test('Real HTTP browser form: five wrong passwords, restart persists lock, SQL-like login rejected, exact expiry and recovery',async()=>{
 const config=loadProfile('test'),db=createDatabase(config);
 const origin='http://localhost:'+config.port;
 const secret=randomBytes(32).toString('hex');
 const authConfig={...config,auth:{origin,secret,secure:false},adminPreview:false};
 const username='owner-test-'+randomUUID(), password='Unique browser password '+randomUUID();
 const injection="invalid'OR'1'='1";
 const keys=[['account',username],['account',injection],['ip','127.0.0.1'],['issuance','127.0.0.1']].map(([scope,v])=>createHmac('sha256',secret).update(scope+'\0'+v).digest('hex'));
 let server, employee;
 const sessionIds=new Set();
 const start=async()=>{server=createApp({config:authConfig,database:db,logger:{info(){},error(){}}}).listen(0,'127.0.0.1');await once(server,'listening');};
 const stop=async()=>{if(server){await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});server=null;}};
 const request=(url,{method='GET',headers={},body}={})=>new Promise((resolve,reject)=>{
  const req=http.request('http://127.0.0.1:'+server.address().port+url,{method,headers:{Host:new URL(origin).host,...headers,...(body?{'Content-Length':Buffer.byteLength(body)}:{})}},res=>{
   const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString()}));
  });req.on('error',reject);req.end(body);
 });
 const recordCookie=r=>{
  const c=r.headers['set-cookie']?.[0]?.split(';')[0];
  if(c){const sid=decodeURIComponent(c.split('=')[1]).slice(2).split('.')[0];sessionIds.add(createHash('sha256').update(sid).digest('hex'));}
  return c;
 };
 try{
  await db.verify();
  employee=await db.client.employee.create({data:{username,displayName:'Fixture',role:'OWNER',passwordHash:await hashPassword(password)}});
  await start();
  const form=await request('/admin/login'), cookie=recordCookie(form), csrf=form.body.match(/name="csrf" value="([^"]+)"/)[1];
  const post=(name,pass)=>request('/api/v1/admin/auth/login',{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({username:name,password:pass,csrf}).toString()});
  assert.equal((await post(injection,password)).status,401);
  for(let i=1;i<=5;i++){
   const r=await post(username,'wrong password');
   assert.equal(r.status,i===5?429:401);
   if(i===5){assert.match(r.body,/Превышено количество попыток входа/);assert.equal(r.headers['retry-after'],'900');assert.doesNotMatch(r.body,/name="csrf"/);}
  }
  await stop();await start();
  const locked=await post(username,password);
  assert.equal(locked.status,429);
  assert.ok(Number(locked.headers['retry-after'])<=900);
  await db.client.adminLoginThrottle.update({where:{key:keys[0]},data:{expiresAt:new Date(Date.now()-1000)}});
  const success=await post(username,password);
  assert.equal(success.status,303);assert.equal(success.headers.location,'/admin');recordCookie(success);
  assert.equal((await db.client.adminLoginThrottle.findUnique({where:{key:keys[0]}})).count,0);
 }finally{
  await stop();
  await db.client.adminLoginThrottle.deleteMany({where:{key:{in:keys}}});
  if(sessionIds.size)await db.client.adminSession.deleteMany({where:{id:{in:[...sessionIds]}}});
  if(employee){await db.client.adminAuditEvent.deleteMany({where:{employeeId:employee.id}});await db.client.employee.delete({where:{id:employee.id}});}
  await db.close();
 }
});
