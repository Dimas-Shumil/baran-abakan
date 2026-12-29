import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID,randomBytes,createHash } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import { loadProfile } from '../../scripts/db/environment.cjs';
import { createDatabase } from '../../config/database.js';
import { hashPassword } from '../../services/passwords.js';
import { createApp } from '../../app.js';
import { createPublicationService } from '../../services/publications.js';

test('PostgreSQL publications: HTTP roles, CSRF, translations, scheduling, conflict, archive, audit',async()=>{
  const config=loadProfile('test'),db=createDatabase(config);
  const tag=randomUUID(),password='Publication fixture '+tag,origin='http://localhost:'+config.port;
  const employees=[],ids=new Set(),sessionIds=new Set();
  let server;
  try{
    await db.verify();
    const hash=await hashPassword(password);
    for(const role of ['OWNER','MANAGER','ADMIN'])employees.push(await db.client.employee.create({data:{username:'cnt-'+role+'-'+tag,displayName:role,passwordHash:hash,role}}));
    server=createApp({config:{...config,auth:{origin,secret:randomBytes(32).toString('hex'),secure:false}},database:db,logger:{info(){},error(){}}}).listen(0,'127.0.0.1');
    await once(server,'listening');
    const base='http://127.0.0.1:'+server.address().port,host=new URL(origin).host;
    async function request(url,{method='GET',auth,body,csrf=true,originValue=origin}={}){
      const payload=body===undefined?undefined:JSON.stringify(body);
      return new Promise((resolve,reject)=>{
        const headers={Host:host,...(auth?{Cookie:auth.cookie}:{})};
        if(payload!==undefined)Object.assign(headers,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload),Origin:originValue,...(csrf&&auth?{'X-CSRF-Token':auth.csrf}:{})});
        const req=http.request(base+url,{method,headers},res=>{
          const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>{
            const raw=Buffer.concat(chunks).toString();let json;try{json=JSON.parse(raw);}catch{}
            resolve({status:res.statusCode,headers:res.headers,json,raw});
          });
        });req.on('error',reject);req.end(payload);
      });
    }
    function cookieOf(res){
      const cookie=res.headers['set-cookie'][0].split(';')[0];
      sessionIds.add(createHash('sha256').update(decodeURIComponent(cookie.split('=')[1]).slice(2).split('.')[0]).digest('hex'));
      return cookie;
    }
    async function login(employee){
      const c=await request('/api/v1/admin/auth/csrf');assert.equal(c.status,200);
      const r=await request('/api/v1/admin/auth/login',{method:'POST',auth:{cookie:cookieOf(c),csrf:c.json.csrf},body:{username:employee.username,password}});
      assert.equal(r.status,200);return {cookie:cookieOf(r),csrf:r.json.csrf};
    }
    const [owner,manager,admin]=await Promise.all(employees.map(login));
    const path='/api/v1/admin/publications';
    const translations={RU:{title:'Тест <img>',description:'Описание',slug:'ru-'+tag},EN:{title:'Test',description:'Description',slug:'en-'+tag}};
    assert.equal((await request(path)).status,401);
    assert.equal((await request(path,{auth:admin})).status,403);
    assert.equal((await request(path,{auth:admin,method:'POST',body:{type:'NEWS'}})).status,403);
    assert.equal((await request(path,{auth:owner,method:'POST',body:{type:'NEWS'},csrf:false})).status,403);
    assert.equal((await request(path,{auth:owner,method:'POST',body:{type:'NEWS'},originValue:'https://evil.example'})).status,403);
    assert.equal((await request('/admin/events',{auth:owner})).raw.includes('data-publications'),true);
    assert.equal((await request('/site/scripts/admin/publications.js')).status,401);
    const created=await request(path,{auth:manager,method:'POST',body:{type:'NEWS',translations}});
    assert.equal(created.status,201,created.raw);const row=created.json.data;ids.add(row.id);
    assert.equal(row.status,'DRAFT');assert.equal(row.translations.length,2);
    const detail='/api/v1/publications/'+row.id;
    assert.equal((await request(detail)).status,404);
    const duplicate=await request(path,{auth:manager,method:'POST',body:{type:'NEWS',translations}});
    assert.equal(duplicate.status,409);
    const matches=await request(path+'?type=NEWS&status=DRAFT',{auth:owner});assert.equal(matches.status,200);
    assert.ok(matches.json.data.some(x=>x.id===row.id));
    const edit=()=>request(path+'/'+row.id,{auth:manager,method:'PATCH',body:{version:row.version,translations:{RU:translations.RU}}});
    const races=await Promise.all([edit(),edit()]);assert.deepEqual(races.map(r=>r.status).sort(),[200,409]);
    const v=races.find(r=>r.status===200).json.data.version;
    const publish=await request(path+'/'+row.id+'/publish',{auth:owner,method:'POST',body:{version:v}});
    assert.equal(publish.status,200,publish.raw);
    const visible=await request(detail+'?locale=en');assert.equal(visible.status,200);assert.equal(visible.json.data.title,'Test');assert.equal(visible.json.data.version,undefined);
    assert.equal((await request(detail+'?locale=ru')).json.data.title,'Тест <img>');
    const archive=await request(path+'/'+row.id+'/archive',{auth:owner,method:'POST',body:{version:publish.json.data.version}});
    assert.equal(archive.status,200);assert.equal((await request(detail)).status,404);
    const restore=await request(path+'/'+row.id+'/restore',{auth:manager,method:'POST',body:{version:archive.json.data.version}});
    assert.equal(restore.status,200);assert.equal(restore.json.data.status,'DRAFT');
    const audits=await db.client.adminAuditEvent.findMany({where:{objectId:row.id}});
    assert.deepEqual(audits.map(x=>x.action).sort(),['PUBLICATION_ARCHIVED','PUBLICATION_CREATED','PUBLICATION_PUBLISHED','PUBLICATION_RESTORED','PUBLICATION_UPDATED'].sort());
    assert.ok(audits.every(x=>x.objectType==='PUBLICATION'&&employees.some(e=>e.id===x.employeeId)));
    const service=createPublicationService(db.client);
    const future=new Date(Date.now()+86400000),until=new Date(Date.now()+172800000),event=new Date(Date.now()+259200000);
    const scheduled=await service.create({type:'EVENT',translations,publishedAt:future.toISOString(),visibleUntil:until.toISOString(),eventStartsAt:event.toISOString()},employees[0].id);
    ids.add(scheduled.id);
    await service.mutate(scheduled.id,{version:scheduled.version},employees[0].id,'publish');
    await assert.rejects(service.publicGet(scheduled.id,{},new Date()),{status:404});
    assert.equal((await service.publicGet(scheduled.id,{},future)).data.id,scheduled.id);
    await assert.rejects(service.publicGet(scheduled.id,{},until),{status:404});
    const nearest=await service.publicList('EVENT',{},future,true);assert.ok(nearest.data);
    const incomplete=await service.create({type:'PROMOTION'},employees[0].id);ids.add(incomplete.id);
    await assert.rejects(service.mutate(incomplete.id,{version:1},employees[0].id,'publish'),{status:400});
    assert.equal((await service.get(incomplete.id)).status,'DRAFT');
    assert.equal(await db.client.adminAuditEvent.count({where:{objectId:incomplete.id}}),1);
    await assert.rejects(db.client.publication.update({where:{id:incomplete.id},data:{visibleFrom:until,visibleUntil:future}}));
    // Удаление всех трёх типов и состояний; действующая версия обязательна.
    const republished=await request(path+'/'+row.id+'/publish',{auth:owner,method:'POST',body:{version:restore.json.data.version}});
    assert.equal(republished.status,200);
    const remove=(id,version,auth,options={})=>request(path+'/'+id,{method:'DELETE',auth,body:{version},...options});
    const version=republished.json.data.version;
    assert.equal((await remove(row.id,version,undefined)).status,401);
    assert.equal((await remove(row.id,version,admin)).status,403);
    assert.equal((await remove(row.id,version,owner,{csrf:false})).status,403);
    assert.equal((await remove(row.id,version,owner,{originValue:'https://evil.example'})).status,403);
    assert.equal((await remove(row.id,version-1,manager)).status,409);
    assert.equal((await remove(row.id,0,manager)).status,400);
    assert.equal((await request(detail)).status,200);
    const deleted=await remove(row.id,version,manager);
    assert.equal(deleted.status,200,deleted.raw);
    assert.deepEqual(deleted.json.data,{id:row.id});
    assert.equal((await request(detail)).status,404);
    assert.equal((await request(path+'/'+row.id,{auth:owner})).status,404);
    assert.equal((await remove(row.id,version,manager)).status,404);
    assert.equal((await request('/api/v1/news?locale=ru')).json.data.some(x=>x.id===row.id),false);
    await assert.rejects(service.publicBySlug('NEWS',translations.RU.slug,'RU'),{status:404});
    const archived=await service.mutate(incomplete.id,{version:1},employees[0].id,'archive');
    assert.equal((await remove(incomplete.id,archived.version,owner)).status,200);
    const scheduledVersion=(await service.get(scheduled.id)).version;
    const concurrent=await Promise.all([remove(scheduled.id,scheduledVersion,owner),remove(scheduled.id,scheduledVersion,manager)]);
    assert.equal(concurrent.filter(r=>r.status===200).length,1);
    assert.ok([404,409].includes(concurrent.find(r=>r.status!==200).status));
    for(const id of [row.id,scheduled.id,incomplete.id]){
      assert.equal(await db.client.publication.count({where:{id}}),0);
      assert.equal(await db.client.publicationTranslation.count({where:{publicationId:id}}),0);
      const deletion=await db.client.adminAuditEvent.findMany({where:{objectId:id,action:'PUBLICATION_DELETED'}});
      assert.equal(deletion.length,1);
      assert.equal(deletion[0].objectType,'PUBLICATION');
      assert.ok(employees.slice(0,2).some(e=>e.id===deletion[0].employeeId));
    }
    await assert.rejects(service.publicGet(scheduled.id,{},future),{status:404});

  }finally{
    if(server)await new Promise(r=>{server.close(r);server.closeAllConnections();});
    if(sessionIds.size)await db.client.adminSession.deleteMany({where:{id:{in:[...sessionIds]}}});
    if(employees.length)await db.client.adminAuditEvent.deleteMany({where:{employeeId:{in:employees.map(e=>e.id)}}});
    if(ids.size)await db.client.publication.deleteMany({where:{id:{in:[...ids]}}});
    if(employees.length)await db.client.employee.deleteMany({where:{id:{in:employees.map(e=>e.id)}}});
    await db.close();
  }
});
