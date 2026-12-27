import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { loadProfile } from '../../scripts/db/environment.cjs';
import { createDatabase } from '../../config/database.js';
import { createApp } from '../../app.js';
import { createPublicationService } from '../../services/publications.js';
test('Real PostgreSQL: public home, combined catalog, categories and localized slug lifecycle',async()=>{
  const config=loadProfile('test'),db=createDatabase(config),service=createPublicationService(db.client);
  const marker=randomUUID(),ids=[];let server,employee;
  try{
    await db.verify();
    employee=await db.client.employee.create({data:{username:'ssr-'+marker,displayName:'SSR test',passwordHash:'not-used',role:'OWNER'}});
    server=createApp({config,database:db,logger:{info(){},error(){}}}).listen(0,'127.0.0.1');
    await once(server,'listening');const base='http://127.0.0.1:'+server.address().port;
    const get=async path=>{const r=await fetch(base+path);return {status:r.status,body:await r.text()};};
    const types=['EVENT','PROMOTION','NEWS'];
    const routes=['events','promotions','news'];
    for(let i=0;i<types.length;i++){
      const type=types[i],slug=routes[i]+'-'+marker;
      const row=await service.create({type,translations:{RU:{title:'RU-'+slug,description:'<script>unsafe</script>',slug},EN:{title:'EN-'+slug,description:'English',slug:'en-'+slug}},...(i===0?{eventStartsAt:new Date(Date.now()+86400000).toISOString()}: {})},employee.id);
      ids.push(row.id);
      assert.equal((await get('/'+routes[i]+'/'+slug)).status,404);
      const published=await service.mutate(row.id,{version:row.version},employee.id,'publish');
      const detail=await get('/'+routes[i]+'/'+slug);
      assert.equal(detail.status,200);assert.match(detail.body,/&lt;script&gt;unsafe&lt;\/script&gt;/);
      assert.ok((await get('/en/'+routes[i]+'/en-'+slug)).body.includes('EN-'+slug));
      assert.ok((await get('/events')).body.includes('RU-'+slug));
      const filtered=await get(i===0?'/events?type=events':'/'+routes[i]);
      assert.ok(filtered.body.includes('RU-'+slug));
      assert.ok((await get('/')).body.includes('RU-'+slug));
      assert.ok((await get('/en/')).body.includes('EN-'+slug));
      if(i===2){
        await service.mutate(row.id,{version:published.version},employee.id,'archive');
        assert.equal((await get('/news/'+slug)).status,404);
        assert.ok(!(await get('/events')).body.includes('RU-'+slug));
        assert.ok(!(await get('/')).body.includes('RU-'+slug));
      }
    }
    assert.ok(!(await get('/events?type=events')).body.includes('RU-promotions-'+marker));
    assert.equal((await get('/events?page=abc')).status,400);
  }finally{
    if(server)await new Promise(r=>{server.close(r);server.closeAllConnections();});
    if(employee)await db.client.adminAuditEvent.deleteMany({where:{employeeId:employee.id}});
    if(ids.length)await db.client.publication.deleteMany({where:{id:{in:ids}}});
    if(employee)await db.client.employee.delete({where:{id:employee.id}});
    await db.close();
  }
});
