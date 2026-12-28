import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {once} from 'node:events';
import http from 'node:http';
import {loadProfile} from '../../scripts/db/environment.cjs';
import {createDatabase} from '../../config/database.js';
import {createApp} from '../../app.js';
import {hashPassword} from '../../services/passwords.js';
import {createBookingService,parseBooking} from '../../services/bookings.js';

test('PostgreSQL: booking management HTTP authorization, lifecycle, overlap and races',{timeout:90000},async()=>{
  const cfg=loadProfile('test'),db=createDatabase(cfg),client=db.client;
  const secret=randomBytes(32).toString('hex'),origin='http://localhost:'+cfg.port;
  const mark='Management '+randomUUID(),password='Fixture '+randomUUID(),employees=[],sessions=new Set(),phones=new Set();
  const day=new Date(Date.now()+31*3600000).toISOString().slice(0,10);
  const local=d=>new Date(d.getTime()+7*3600000).toISOString().slice(0,16);
  let server,settings,weekly,exceptions,hall,tables;
  const phone=()=>{const p='+79'+randomBytes(5).readUIntBE(0,5).toString().slice(-9).padStart(9,'0');phones.add(p);return p;};
  try{
    await db.verify();
    settings=await client.restaurantSettings.findUniqueOrThrow({where:{id:1}});
    weekly=await client.workingHours.findMany();exceptions=await client.scheduleException.findMany();
    hall=await client.hall.findUniqueOrThrow({where:{planKey:'left'}});
    tables=await client.table.findMany({where:{hallId:hall.id,number:{in:['1','2','3']}}});
    const [a,b,c]=['1','2','3'].map(n=>tables.find(t=>t.number===n).id);
    await client.$transaction(async tx=>{
      await tx.restaurantSettings.update({where:{id:1},data:{onlineBookingEnabled:true,visitDurationMinutes:90,confirmationTimeoutMinutes:15,cleanupDurationMinutes:5,bookingSlotMinutes:15,bookingHorizonDays:30}});
      await tx.workingHours.deleteMany();await tx.workingHours.createMany({data:Array.from({length:7},(_,i)=>({weekday:i+1,opensMinute:0,closesMinute:1440}))});
      await tx.scheduleException.deleteMany();
      await tx.hall.update({where:{id:hall.id},data:{active:true}});
      await tx.table.updateMany({where:{id:{in:[a,b,c]}},data:{active:true,onlineBookingEnabled:true,capacity:4}});
      await tx.table.update({where:{id:c},data:{onlineBookingEnabled:false}});
    });
    const hash=await hashPassword(password);
    for(const role of ['OWNER','MANAGER','ADMIN'])employees.push(await client.employee.create({data:{username:'bm-'+role+'-'+randomUUID(),displayName:role,passwordHash:hash,role}}));
    server=createApp({config:{...cfg,auth:{origin,secret,secure:false},booking:{enabled:true,secret}},database:db,logger:{info(){},error(){}}}).listen(0,'127.0.0.1');
    await once(server,'listening');
    const base='http://127.0.0.1:'+server.address().port,host=new URL(origin).host;
    async function request(url,{method='GET',auth,body,csrf=true,originValue=origin,receipt}={}){
      const payload=body===undefined?undefined:JSON.stringify(body);
      return new Promise((resolve,reject)=>{
        const headers={Host:host,...(auth?{Cookie:auth.cookie}:{}),...(receipt?{Authorization:'Bearer '+receipt}:{})};
        if(payload!==undefined)Object.assign(headers,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload),Origin:originValue,...(csrf&&auth?{'X-CSRF-Token':auth.csrf}:{})});
        const req=http.request(base+url,{method,headers},res=>{const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>{const raw=Buffer.concat(chunks).toString();let json;try{json=JSON.parse(raw);}catch{}resolve({status:res.statusCode,headers:res.headers,json,raw});});});req.on('error',reject);req.end(payload);
      });
    }
    function cookieOf(res){const cookie=res.headers['set-cookie'][0].split(';')[0];sessions.add(createHash('sha256').update(decodeURIComponent(cookie.split('=')[1]).slice(2).split('.')[0]).digest('hex'));return cookie;}
    async function login(employee){const r=await request('/api/v1/admin/auth/csrf');const x=await request('/api/v1/admin/auth/login',{method:'POST',auth:{cookie:cookieOf(r),csrf:r.json.csrf},body:{username:employee.username,password}});assert.equal(x.status,200,x.raw);return {cookie:cookieOf(x),csrf:x.json.csrf};}
    const [owner,manager,admin]=await Promise.all(employees.map(login));
    const path='/api/v1/admin/bookings',occ='/api/v1/admin/booking/occupancies';
    const post=(route,body,auth=admin)=>request(route,{method:'POST',auth,body});
    const online=createBookingService(client,secret);
    const pub=(tableId,time='18:00')=>online.create(parseBooking({date:day,time,guests:2,tableId,name:mark,phone:phone(),consent:true,website:''},randomUUID()));
    const manual=(tableId,start='18:00',end='19:30')=>({tableId,startsAt:day+'T'+start,endsAt:day+'T'+end,guests:2,name:mark,phone:phone(),key:randomUUID()});
    const analytics='/api/v1/admin/analytics?days=7';
    assert.equal((await request(analytics)).status,401);
    assert.equal((await request(analytics,{auth:admin})).status,403);
    assert.equal((await request(analytics,{auth:manager})).status,200);
    assert.equal((await request('/api/v1/admin/analytics?days=999',{auth:owner})).status,400);
    assert.match((await request('/admin/analytics',{auth:owner})).raw,/data-analytics/);
    assert.equal((await request('/admin/analytics',{auth:admin})).status,403);
    assert.equal((await request('/site/scripts/admin/analytics.js')).status,401);
    assert.equal((await request(path)).status,401);
    assert.equal((await request(path,{auth:admin})).status,200);
    assert.equal((await request(path,{auth:owner})).status,200);
    assert.equal((await request('/admin/bookings',{auth:manager})).raw.includes('data-booking-management'),true);
    assert.equal((await request('/site/scripts/admin/booking-management.js')).status,401);
    assert.equal((await request(path,{method:'POST',auth:admin,body:manual(a),csrf:false})).status,403);
    assert.equal((await request(path,{method:'POST',auth:admin,body:manual(a),originValue:'https://evil.example'})).status,403);
    const held=(await pub(a)).data;
    const statusUrl='/api/v1/bookings/'+held.id+'/status';
    assert.equal((await request(statusUrl)).status,404);
    assert.equal((await request(statusUrl,{receipt:'0'.repeat(64)})).status,404);
    const initial=await request(statusUrl,{receipt:held.statusToken});
    assert.equal(initial.status,200,initial.raw);assert.equal(initial.json.data.status,'NEW');
    assert.equal(initial.headers['cache-control'],'no-store');assert.ok(!initial.raw.includes(mark));
    const archiveUrl=path+'/'+held.id+'/archive';
    assert.equal((await post(archiveUrl,{},admin)).status,403);
    assert.equal((await post(archiveUrl,{},manager)).status,409);
    const listed=await request(path+'?status=NEW&search='+encodeURIComponent(mark),{auth:admin});
    assert.equal(listed.status,200,listed.raw);assert.equal(listed.json.data.items[0].id,held.id);assert.equal(listed.headers['cache-control'],'no-store');
    assert.equal((await post(path,manual(a))).status,409);
    const candidate=await request(path+'/'+held.id+'/available-tables',{auth:admin});assert.equal(candidate.status,200,candidate.raw);assert.deepEqual(candidate.json.data.map(t=>t.id),[a]);
    const races=await Promise.all([post(path+'/'+held.id+'/confirm',{tableId:a},admin),post(path+'/'+held.id+'/confirm',{tableId:a},manager)]);
    assert.deepEqual(races.map(r=>r.status).sort(),[200,409],JSON.stringify(races));
    const saved=await client.booking.findUnique({where:{id:held.id},include:{occupancies:true}});
    assert.equal(saved.status,'CONFIRMED');assert.equal(saved.occupancies.length,1);assert.equal(saved.occupancies[0].type,'RESERVATION');
    assert.equal((await request(statusUrl,{receipt:held.statusToken})).json.data.status,'CONFIRMED');
    assert.equal((await post(archiveUrl,{},owner)).status,409);
    assert.equal((await post(path,manual(a,'19:30','20:30'))).status,409);
    const m=manual(a,'19:45','20:30'),created=await post(path,m);assert.equal(created.status,201,created.raw);
    assert.equal((await post(path,m)).json.data.id,created.json.data.id);
    assert.equal((await post(path+'/'+held.id+'/cancel',{})).status,200);
    assert.equal((await request(statusUrl,{receipt:held.statusToken})).json.data.status,'CANCELLED');
    const beforeArchive=(await request(analytics,{auth:owner})).json.data.totals;
    assert.equal((await post(archiveUrl,{},admin)).status,403);
    assert.equal((await request(archiveUrl,{method:'POST',auth:manager,body:{},csrf:false})).status,403);
    assert.equal((await post(archiveUrl,{},manager)).status,200);
    assert.equal((await post(archiveUrl,{},owner)).status,200);
    assert.ok((await client.booking.findUnique({where:{id:held.id}})).archivedAt);
    assert.equal((await request(path+'?scope=archive',{auth:admin})).status,403);
    assert.equal((await request(path+'/'+held.id,{auth:admin})).status,404);
    assert.equal((await request(path+'?scope=archive&search='+encodeURIComponent(mark),{auth:owner})).json.data.items[0].id,held.id);
    assert.ok(!(await request(path+'?search='+encodeURIComponent(mark),{auth:manager})).json.data.items.some(x=>x.id===held.id));
    assert.deepEqual((await request(analytics,{auth:owner})).json.data.totals,beforeArchive);
    assert.equal((await request(statusUrl,{receipt:held.statusToken})).json.data.status,'CANCELLED');
    assert.equal((await pub(a)).data.status,'NEW');
    const any=(await pub(null,'21:00')).data;
    assert.equal(await client.tableOccupancy.count({where:{bookingId:any.id}}),0);
    const selected=await post(path+'/'+any.id+'/confirm',{tableId:c,minutes:60});assert.equal(selected.status,200,selected.raw);assert.equal(selected.json.data.assignedTable.id,c);
    const exp=(await pub(b,'22:00')).data;await client.booking.update({where:{id:exp.id},data:{expiresAt:new Date(Date.now()-1000)}});
    assert.equal((await post(path+'/'+exp.id+'/confirm',{tableId:b})).status,409);
    assert.equal((await client.booking.findUnique({where:{id:exp.id}})).status,'CANCELLED');
    const x=await post(occ,{type:'BLOCKED',tableId:b,startsAt:day+'T16:00',endsAt:day+'T17:00'});assert.equal(x.status,201,x.raw);
    await assert.rejects(pub(b,'16:00'),{status:409});
    assert.equal((await post(occ+'/'+x.json.data.id+'/release',{})).status,200);
    // Разные сотрудники и публичная форма конкурируют за один столик.
    const race=await Promise.allSettled([pub(b,'14:00'),post(path,manual(b,'14:00','15:30'))]);
    const successes=race.filter(r=>r.status==='fulfilled'&&(r.value.status===201||r.value.data?.status==='NEW'));assert.equal(successes.length,1,JSON.stringify(race));
    // Досрочное освобождение текущей подтверждённой брони сохраняет статус и первоначальный конец.
    const now=new Date(),start=new Date(now-10*60000),end=new Date(now.getTime()+40*60000),blockedUntil=new Date(end.getTime()+5*60000);
    const live=await client.booking.create({data:{guestName:mark,guestPhone:phone(),guestCount:2,startsAt:start,endsAt:end,assignedTableId:c,source:'MANUAL',status:'CONFIRMED',confirmedAt:start}});
    await client.tableOccupancy.create({data:{bookingId:live.id,tableId:c,type:'RESERVATION',startsAt:start,endsAt:end,blockedUntil}});
    const before=(await request(analytics,{auth:owner})).json.data.totals;
    const arrival=path+'/'+live.id+'/arrival';
    assert.equal((await request(arrival,{method:'POST',auth:admin,body:{guests:2},csrf:false})).status,403);
    assert.equal((await post(arrival,{guests:99})).status,409);
    const arrived=await post(arrival,{guests:3});
    assert.equal(arrived.status,200,arrived.raw);
    assert.equal(arrived.json.data.occupancies[0].actualGuestCount,3);
    assert.equal((await post(arrival,{guests:3})).status,200);
    assert.equal((await post(arrival,{guests:2})).status,409);
    const released=await post(path+'/'+live.id+'/release',{});assert.equal(released.status,200,released.raw);
    assert.equal(new Date(released.json.data.blockedUntil)-new Date(released.json.data.endsAt),300000);
    assert.equal((await client.booking.findUnique({where:{id:live.id}})).status,'CONFIRMED');
    assert.equal((await client.booking.findUnique({where:{id:live.id}})).endsAt.getTime(),end.getTime());
    // Посетитель без брони: контактные данные не нужны, уборка сохраняется.
    assert.equal((await post(path+'/'+live.id+'/archive',{},owner)).status,200);
    const occupied=await post(occ,{type:'OCCUPIED',tableId:a,endsAt:local(new Date(Date.now()+20*60000)),guests:2});
    assert.equal(occupied.status,201,occupied.raw);
    assert.equal(occupied.json.data.bookingId,null);
    assert.equal(occupied.json.data.actualGuestCount,2);
    const reported=await request(analytics,{auth:manager});
    assert.equal(reported.status,200,reported.raw);
    assert.equal(reported.json.data.totals.arrivedGuests,before.arrivedGuests+3);
    assert.equal(reported.json.data.totals.walkInGuests,before.walkInGuests+2);
    assert.equal(reported.json.data.totals.visits,before.visits+2);
    assert.ok(!reported.raw.includes(mark));
    assert.equal(reported.headers['cache-control'],'no-store');
    const occupiedRelease=await post(occ+'/'+occupied.json.data.id+'/release',{});
    assert.equal(occupiedRelease.status,200,occupiedRelease.raw);
    assert.equal(new Date(occupiedRelease.json.data.blockedUntil)-new Date(occupiedRelease.json.data.endsAt),300000);
    const audit=await client.adminAuditEvent.findMany({where:{employeeId:{in:employees.map(e=>e.id)}}});
    assert.equal(audit.filter(x=>x.action==='BOOKING_CONFIRMED'&&x.objectId===held.id).length,1);assert.equal(audit.filter(x=>x.action==='BOOKING_ARCHIVED'&&x.objectId===held.id).length,1);assert.equal(audit.filter(x=>x.action==='BOOKING_ARRIVAL'&&x.objectId===live.id).length,1);assert.ok(audit.some(x=>x.action==='TABLE_RELEASED'));assert.ok(!JSON.stringify(audit).includes(mark));
    await client.employee.update({where:{id:employees[2].id},data:{active:false}});
    assert.equal((await request(path,{auth:admin})).status,401);
  }finally{
    if(server)await new Promise(r=>{server.close(r);server.closeAllConnections();});
    try{
      const ids=(await client.booking.findMany({where:{guestName:mark},select:{id:true}})).map(x=>x.id);
      if(ids.length){await client.tableOccupancy.deleteMany({where:{bookingId:{in:ids}}});await client.booking.deleteMany({where:{id:{in:ids}}});}
      if(employees.length){const emp=employees.map(e=>e.id);const audit=await client.adminAuditEvent.findMany({where:{employeeId:{in:emp},objectType:'TableOccupancy'},select:{objectId:true}});await client.tableOccupancy.deleteMany({where:{bookingId:null,id:{in:audit.map(x=>x.objectId).filter(Boolean)}}});await client.adminAuditEvent.deleteMany({where:{employeeId:{in:emp}}});await client.employee.deleteMany({where:{id:{in:emp}}});}
      if(sessions.size)await client.adminSession.deleteMany({where:{id:{in:[...sessions]}}});
      if(settings&&weekly&&exceptions&&hall&&tables)await client.$transaction(async tx=>{
        const {id,createdAt,updatedAt,...data}=settings;await tx.restaurantSettings.update({where:{id},data});
        await tx.workingHours.deleteMany();if(weekly.length)await tx.workingHours.createMany({data:weekly});
        await tx.scheduleException.deleteMany();if(exceptions.length)await tx.scheduleException.createMany({data:exceptions});
        await tx.hall.update({where:{id:hall.id},data:{active:hall.active}});
        for(const t of tables)await tx.table.update({where:{id:t.id},data:{active:t.active,capacity:t.capacity,onlineBookingEnabled:t.onlineBookingEnabled}});
      });
    }finally{await db.close();}
  }
});
