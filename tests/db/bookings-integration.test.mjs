import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHmac} from 'node:crypto';
import {once} from 'node:events';
import {loadProfile} from '../../scripts/db/environment.cjs';
import {createDatabase} from '../../config/database.js';
import {createApp} from '../../app.js';
import {createBookingService,parseBooking,isOverlap} from '../../services/bookings.js';
import {startBookingExpiry} from '../../services/booking-expiry.js';

test('PostgreSQL: booking API, atomic reserve, idempotency, expiry, validation and concurrent requests',{timeout:90000},async()=>{
  const baseConfig=loadProfile('test'),secret=randomBytes(32).toString('hex');
  const cfg={...baseConfig,booking:{enabled:true,secret}};
  const db=createDatabase(cfg),client=db.client,service=createBookingService(client,secret);
  const marker='Test '+randomUUID(),phones=new Set();
  const tomorrow=new Date(Date.now()+7*3600000+86400000).toISOString().slice(0,10);
  const afterTomorrow=new Date(Date.now()+7*3600000+2*86400000).toISOString().slice(0,10);
  const phone=()=>{const p='+79'+randomBytes(5).readUIntBE(0,5).toString().slice(-9).padStart(9,'0');phones.add(p);return p;};
  let server,settings,weekly,exceptions,tables,hall,worker;
  const quiet={info(){},error(){}};
  const keyFor=(scope,value)=>createHmac('sha256',secret).update('booking:'+scope+'\0'+value).digest('hex');
  try {
    await db.verify();assert.equal(await db.ready(),true);
    settings=await client.restaurantSettings.findUniqueOrThrow({where:{id:1}});
    weekly=await client.workingHours.findMany();exceptions=await client.scheduleException.findMany();
    hall=await client.hall.findUniqueOrThrow({where:{planKey:'left'}});
    tables=await client.table.findMany({where:{hallId:hall.id,number:{in:['1','2']}}});
    const first=tables.find(t=>t.number==='1'),second=tables.find(t=>t.number==='2');
    await client.$transaction(async tx=>{
      await tx.restaurantSettings.update({where:{id:1},data:{onlineBookingEnabled:true,visitDurationMinutes:90,confirmationTimeoutMinutes:15,cleanupDurationMinutes:5,bookingSlotMinutes:15,bookingHorizonDays:30}});
      await tx.workingHours.deleteMany();await tx.workingHours.createMany({data:Array.from({length:7},(_,i)=>({weekday:i+1,opensMinute:660,closesMinute:1500}))});
      await tx.scheduleException.deleteMany();
      await tx.hall.update({where:{id:hall.id},data:{active:true}});
      await tx.table.updateMany({where:{id:{in:[first.id,second.id]}},data:{active:true,onlineBookingEnabled:true,capacity:4}});
    });
    server=createApp({config:cfg,database:db,logger:quiet}).listen(0,'127.0.0.1');await once(server,'listening');
    const base='http://127.0.0.1:'+server.address().port;
    const body=(patch={})=>({date:tomorrow,time:'18:00',guests:2,tableId:first.id,name:marker,phone:phone(),consent:true,website:'',...patch});
    const post=async(payload,key=randomUUID())=>{
      const response=await fetch(base+'/api/v1/bookings',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(payload)});
      const json=await response.json();assert.equal(response.headers.get('cache-control'),'no-store');
      assert.doesNotMatch(JSON.stringify(json),/guestName|guestPhone|Test [a-f0-9]/);
      return {status:response.status,json,headers:response.headers};
    };
    const availability=async()=> (await (await fetch(base+'/api/v1/booking/availability?date='+tomorrow+'&time=18:00&guests=2')).json()).data;
    assert.equal((await availability()).acceptingBookings,true);
    const [a,b]=await Promise.all([post(body()),post(body())]);
    assert.deepEqual([a.status,b.status].sort(),[201,409],JSON.stringify([a,b]));
    const accepted=[a,b].find(r=>r.status===201).json.data;
    let holds=await client.tableOccupancy.findMany({where:{bookingId:accepted.id}});
    assert.equal(holds.length,1);assert.equal(holds[0].type,'HOLD');
    assert.equal((holds[0].blockedUntil-holds[0].startsAt)/60000,95);
    assert.equal((await availability()).tables.find(t=>t.tableId===first.id).status,'held');
    const other=body({tableId:second.id}),key=randomUUID();
    const [c,d]=await Promise.all([post(other,key),post(other,key)]);
    assert.deepEqual([c.status,d.status].sort(),[200,201]);assert.equal(c.json.data.id,d.json.data.id);
    assert.equal((await post({...other,guests:3},key)).status,409);
    assert.equal((await client.booking.count({where:{guestName:marker}})),2);
    // Вариант без столика не резервирует физический интервал; новый ключ не дублирует активную заявку.
    const any=body({tableId:null,time:'20:00'}),anyKey=randomUUID(),e=await post(any,anyKey);
    assert.equal(e.status,201);const anyId=e.json.data.id;
    assert.equal(await client.tableOccupancy.count({where:{bookingId:anyId}}),0);
    assert.equal((await client.booking.findUnique({where:{id:anyId}})).requestedTableId,null);
    assert.equal((await post(any)).json.error.code,'DUPLICATE_BOOKING');
    assert.equal((await post(body({website:'spam'}))).status,400);
    // 8 запросов; ещё два не превышают IP-лимит, следующий отклонён.
    assert.equal((await post(body({time:'18:01'}))).status,409);
    assert.equal((await post(body({tableId:first.id,time:'19:30'}))).status,409);
    const limited=await post(body());assert.equal(limited.status,429);assert.ok(Number(limited.headers.get('retry-after'))>0);
    // Реальная ошибка ограничения GiST через Prisma.
    await assert.rejects(client.tableOccupancy.create({data:{tableId:first.id,type:'BLOCKED',startsAt:holds[0].startsAt,endsAt:holds[0].endsAt,blockedUntil:holds[0].blockedUntil}}),error=>{
      assert.equal(isOverlap(error),true,JSON.stringify({code:error.code,meta:error.meta}));return true;
    });
    // Фоновый цикл отменяет обе разновидности NEW.
    await client.booking.updateMany({where:{id:{in:[accepted.id,anyId]}},data:{expiresAt:new Date(Date.now()-1000)}});
    worker=startBookingExpiry(db,{logger:quiet,intervalMs:20});
    for(let i=0;i<50;i++){if((await client.booking.findUnique({where:{id:accepted.id}})).status==='CANCELLED')break;await new Promise(r=>setTimeout(r,20));}
    await worker.stop();worker=null;
    assert.equal((await client.booking.findUnique({where:{id:anyId}})).status,'CANCELLED');
    assert.ok((await client.tableOccupancy.findFirst({where:{bookingId:accepted.id}})).cancelledAt);
    // Повторная бронь сразу после истечения без ожидания фонового цикла.
    await client.booking.update({where:{id:c.json.data.id},data:{expiresAt:new Date(Date.now()-1000)}});
    const replacement=await service.create(parseBooking(body({tableId:second.id}),randomUUID()));
    assert.equal(replacement.data.status,'NEW');
    assert.equal((await client.booking.findUnique({where:{id:c.json.data.id}})).status,'CANCELLED');
    const next=await service.create(parseBooking(body({time:'19:45',tableId:second.id}),randomUUID()));
    assert.equal(next.data.status,'NEW');
    const shared=phone();
    for(const time of ['20:00','20:15','20:30'])await service.create(parseBooking(body({time,tableId:null,phone:shared}),randomUUID()));
    await assert.rejects(service.create(parseBooking(body({time:'20:45',tableId:null,phone:shared}),randomUUID())),{status:429});
    await assert.rejects(service.create(parseBooking(body({guests:99}),randomUUID())),{status:409});
    // 00:00 и визит до 01:00 не помещают 90 минут; 23:30 помещается.
    await assert.rejects(service.create(parseBooking(body({date:tomorrow,time:'00:00'}),randomUUID())),{status:409});
    await service.create(parseBooking(body({time:'23:30'}),randomUUID()));
    await client.scheduleException.create({data:{date:new Date(afterTomorrow),closed:true}});
    await assert.rejects(service.create(parseBooking(body({date:afterTomorrow}),randomUUID())),{status:409});
    // Настройки блокируются той же строкой: запрос, ожидающий коммит отключения, не создаёт бронь.
    let unlock,locked;
    const lockedPromise=new Promise(r=>{locked=r;});
    const waitForUnlock=new Promise(r=>{unlock=r;});
    const settingsChange=client.$transaction(async tx=>{
      await tx.restaurantSettings.update({where:{id:1},data:{onlineBookingEnabled:false}});
      locked();await waitForUnlock;
    });
    await lockedPromise;
    const pending=service.create(parseBooking(body({time:'22:00'}),randomUUID()));
    const rejection=assert.rejects(pending,{status:503});
    unlock();await settingsChange;await rejection;
  }finally{
    if(worker)await worker.stop();
    if(server)await new Promise(r=>{server.close(r);server.closeAllConnections();});
    try{
      const bookings=await client.booking.findMany({where:{guestName:marker},select:{id:true}});
      const ids=bookings.map(b=>b.id);
      if(ids.length){await client.tableOccupancy.deleteMany({where:{bookingId:{in:ids}}});await client.booking.deleteMany({where:{id:{in:ids}}});}
      await client.bookingThrottle.deleteMany({where:{key:{in:[keyFor('ip','127.0.0.1'),...[...phones].map(p=>keyFor('phone',p))]}}});
      if(settings&&weekly&&exceptions&&tables&&hall)await client.$transaction(async tx=>{
        const {id,createdAt,updatedAt,...data}=settings;await tx.restaurantSettings.update({where:{id},data});
        await tx.workingHours.deleteMany();if(weekly.length)await tx.workingHours.createMany({data:weekly});
        await tx.scheduleException.deleteMany();if(exceptions.length)await tx.scheduleException.createMany({data:exceptions});
        await tx.hall.update({where:{id:hall.id},data:{active:hall.active}});
        for(const t of tables)await tx.table.update({where:{id:t.id},data:{active:t.active,onlineBookingEnabled:t.onlineBookingEnabled,capacity:t.capacity}});
      });
    }finally{await db.close();}
  }
});
