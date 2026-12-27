import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import { loadProfile } from '../../scripts/db/environment.cjs';
import { createDatabase } from '../../config/database.js';
import { hashPassword } from '../../services/passwords.js';
import { createApp } from '../../app.js';

test('PostgreSQL employee, session and audit lifecycle through real HTTP authentication',async()=>{
 const config=loadProfile('test');
 const db=createDatabase(config);
 const username='auth-test-'+randomUUID();
 const password='Unique integration pass '+randomUUID();
 const origin='http://localhost:'+config.port;
 const authConfig={...config,auth:{origin,secret:randomBytes(32).toString('hex'),secure:false},adminPreview:false};
 let employee, server;
 const sessions=new Set();
 try{
  await db.verify();
  employee=await db.client.employee.create({data:{username,displayName:'Fixture',role:'MANAGER',passwordHash:await hashPassword(password)}});
  server=createApp({config:authConfig,database:db,logger:{info(){},error(){}}}).listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const host=new URL(origin).host;
  const request=(url,{headers={},method='GET',body}={})=>new Promise((resolve,reject)=>{
    const req=http.request(base+url,{method,headers:{Host:host,...headers,...(body?{'Content-Length':Buffer.byteLength(body)}:{})}},res=>{
      const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString()}));
    });req.on('error',reject);req.end(body);
  });
  const sessionId=c=>createHash('sha256').update(decodeURIComponent(c.split('=')[1]).slice(2).split('.')[0]).digest('hex');
  const first=await request('/api/v1/admin/auth/csrf');
  assert.equal(first.status,200);
  const anonymous=first.headers['set-cookie'][0].split(';')[0];
  const anonId=sessionId(anonymous);sessions.add(anonId);
  assert.ok(await db.client.adminSession.findUnique({where:{id:anonId}}));
  const result=await request('/api/v1/admin/auth/login',{method:'POST',headers:{Cookie:anonymous,Origin:origin,'Content-Type':'application/json','X-CSRF-Token':JSON.parse(first.body).csrf},body:JSON.stringify({username,password})});
  assert.equal(result.status,200);
  const c=result.headers['set-cookie'][0].split(';')[0],id=sessionId(c);sessions.add(id);
  assert.notEqual(id,anonId);
  assert.equal(await db.client.adminSession.findUnique({where:{id:anonId}}),null);
  const row=await db.client.adminSession.findUnique({where:{id}});
  assert.equal(row.data.principal.id,employee.id);
  assert.ok(row.expiresAt>new Date());
  assert.equal((await request('/admin/settings',{headers:{Cookie:c}})).status,200);
  assert.equal((await request('/admin/users',{headers:{Cookie:c}})).status,403);
  const settings=await request('/api/v1/admin/booking/settings',{headers:{Cookie:c}});
  assert.equal(settings.status,200);
  assert.equal(JSON.parse(settings.body).data.settings.cleanupDurationMinutes,5);
  const halls=await request('/api/v1/admin/booking/halls',{headers:{Cookie:c}});
  assert.equal(halls.status,200);
  assert.equal(JSON.parse(halls.body).data.halls.flatMap(h=>h.tables).length,27);
  assert.equal((await request('/api/v1/admin/booking/settings',{method:'PATCH',headers:{Cookie:c,Origin:origin,'Content-Type':'application/json','X-CSRF-Token':'invalid'},body:'{}'})).status,403);
  assert.equal((await request('/api/v1/admin/booking/settings')).status,401);
  const logout=await request('/api/v1/admin/auth/logout',{method:'POST',headers:{Cookie:c,Origin:origin,'Content-Type':'application/json','X-CSRF-Token':JSON.parse(result.body).csrf},body:'{}'});
  assert.equal(logout.status,204);
  assert.equal(await db.client.adminSession.findUnique({where:{id}}),null);
  const records=await db.client.adminAuditEvent.findMany({where:{employeeId:employee.id}});
  assert.deepEqual(records.map(x=>x.action).sort(),['LOGIN_SUCCESS','LOGOUT']);
 }finally{
  if(server)await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
  if(sessions.size)await db.client.adminSession.deleteMany({where:{id:{in:[...sessions]}}});
  if(employee){await db.client.adminAuditEvent.deleteMany({where:{employeeId:employee.id}});await db.client.employee.delete({where:{id:employee.id}});}
  await db.close();
 }
});
