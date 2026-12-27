import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import { loadProfile } from '../../scripts/db/environment.cjs';
import { createDatabase } from '../../config/database.js';
import { hashPassword } from '../../services/passwords.js';
import { changeLogin } from '../../services/change-login.js';
import { createApp } from '../../app.js';

test('Real PostgreSQL: rename owner, authenticate printable special characters, revoke old session',async()=>{
 const config=loadProfile('test');
 const db=createDatabase(config);
 const suffix=randomBytes(6).toString('hex');
 const old='owner-'+suffix;
 const next='Test#Owner+<>&!%$"@'+suffix+'.test';
 const password='Disposable integration password '+randomUUID();
 const origin='http://localhost:'+config.port;
 const authConfig={...config,auth:{origin,secret:randomBytes(32).toString('hex'),secure:false},adminPreview:false};
 let employee, server;
 const sessions=new Set();
 try{
  await db.verify();
  const passwordHash=await hashPassword(password);
  employee=await db.client.employee.create({data:{username:old,displayName:'Fixture',role:'OWNER',passwordHash}});
  server=createApp({config:authConfig,database:db,logger:{info(){},error(){}}}).listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const host=new URL(origin).host;
  const request=(url,{headers={},method='GET',body}={})=>new Promise((resolve,reject)=>{
    const req=http.request(base+url,{method,headers:{Host:host,...headers,...(body?{'Content-Length':Buffer.byteLength(body)}:{})}},res=>{
      const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString()}));
    });req.on('error',reject);req.end(body);
  });
  const readCookie=r=>{
    const c=r.headers['set-cookie']?.[0]?.split(';')[0];
    if(c)sessions.add(createHash('sha256').update(decodeURIComponent(c.split('=')[1]).slice(2).split('.')[0]).digest('hex'));
    return c;
  };
  async function login(username,form=false){
   const initial=await request('/api/v1/admin/auth/csrf');
   const csrf=JSON.parse(initial.body).csrf,anonymous=readCookie(initial);
   const response=await request('/api/v1/admin/auth/login',{method:'POST',headers:{Cookie:anonymous,Origin:origin,'Content-Type':form?'application/x-www-form-urlencoded':'application/json','X-CSRF-Token':csrf},body:form?new URLSearchParams({username,password,csrf}).toString():JSON.stringify({username,password})});
   return {response,cookie:readCookie(response)};
  }
  const before=await login(old);
  assert.equal(before.response.status,200);
  await changeLogin(db.client,old,next);
  const updated=await db.client.employee.findUniqueOrThrow({where:{id:employee.id}});
  assert.equal(updated.username,next);assert.equal(updated.passwordHash,passwordHash);
  assert.equal(updated.authVersion,employee.authVersion+1);assert.equal(updated.role,'OWNER');assert.equal(updated.active,true);
  assert.equal(await db.client.employee.findUnique({where:{username:old}}),null);
  assert.equal(await db.client.employee.findUnique({where:{username:next.toLowerCase()}}),null);
  assert.equal((await request('/api/v1/admin/auth/session',{headers:{Cookie:before.cookie}})).status,401);
  assert.equal((await login(old)).response.status,401);
  assert.equal((await login(next.toLowerCase())).response.status,401);
  const after=await login(next,true);
  assert.equal(after.response.status,303);assert.equal(after.response.headers.location,'/admin');
  const authenticated=await request('/api/v1/admin/auth/session',{headers:{Cookie:after.cookie}});
  assert.equal(authenticated.status,200);assert.equal(JSON.parse(authenticated.body).user.id,employee.id);
  for(const invalid of ['has space','has\tTab','has\nNewline','abc\u007f','abc\u200b','ab','x'.repeat(65)]){
   await assert.rejects(db.client.employee.update({where:{id:employee.id},data:{username:invalid}}));
  }
  assert.equal((await db.client.employee.findUniqueOrThrow({where:{id:employee.id}})).username,next);
  const audit=await db.client.adminAuditEvent.findMany({where:{employeeId:employee.id,action:'OWNER_USERNAME_CHANGED'}});
  assert.equal(audit.length,1);
 }finally{
  if(server)await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
  if(sessions.size)await db.client.adminSession.deleteMany({where:{id:{in:[...sessions]}}});
  if(employee){await db.client.adminAuditEvent.deleteMany({where:{employeeId:employee.id}});await db.client.employee.delete({where:{id:employee.id}});}
  await db.close();
 }
});
