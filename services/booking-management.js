'use strict';
const {BookingError,isOverlap,lockSettings,expireInTransaction,transactionOptions}=require('./bookings');
const {config,dateBounds,slotsForDate,knownPlans}=require('./booking-foundation');
const MIN=60000, OFFSET=420*MIN;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const error=(status,code,message)=>new BookingError(status,code,message);
const invalid=()=>error(400,'INVALID_BOOKING','Проверьте данные и время.');
const conflict=()=>error(409,'BOOKING_CONFLICT','Данные изменились или столик недоступен. Обновите список.');
const missing=()=>error(404,'NOT_FOUND','Запись не найдена.');
const id=v=>{if(typeof v!=='string'||!uuid.test(v))throw invalid();return v.toLowerCase();};
const count=v=>{if(!Number.isInteger(v)||v<1||v>99)throw invalid();return v;};
const keys=(obj,allowed)=>{if(!obj||typeof obj!=='object'||Array.isArray(obj)||Object.keys(obj).some(k=>!allowed.includes(k)))throw invalid();};
const plus=(date,min)=>new Date(date.getTime()+min*MIN);
const local=d=>new Date(d.getTime()+OFFSET).toISOString().slice(0,16);
function parseLocal(v){
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v))throw invalid();
  const d=new Date(v+':00+07:00');
  if(!Number.isFinite(d.getTime())||local(d)!==v||v<'2000'||v>'2101')throw invalid();
  return d;
}
function contact(name,phone){
  if(typeof name!=='string'||name.trim().length<2||name.length>100||/[\x00-\x1f\x7f]/.test(name)||typeof phone!=='string'||phone.length>32||!/^\+?[\d\s()\-]+$/.test(phone.trim()))throw invalid();
  let digits=phone.replace(/\D/g,'');if(!/^\d{7,15}$/.test(digits))throw invalid();
  if(!phone.trim().startsWith('+')){if(digits.length===10)digits='7'+digits;else if(digits.length===11&&digits.startsWith('8'))digits='7'+digits.slice(1);}
  return {guestName:name.trim(),guestPhone:'+'+digits};
}
const duration=v=>{if(!Number.isInteger(v)||v<1||v>720)throw invalid();return v;};
const tableSelect={id:true,number:true,capacity:true,hall:{select:{id:true,name:true}}};
const include={requestedTable:{select:tableSelect},assignedTable:{select:tableSelect},occupancies:{orderBy:{createdAt:'asc'}}};
function interval(input,cfg,now,{immediate=false,block=false}={}){
  const startsAt=immediate?now:parseLocal(input.startsAt);
  const endsAt=parseLocal(input.endsAt);
  const minutes=Math.ceil((endsAt-startsAt)/MIN);
  duration(minutes);
  const {settings,workingHours,exceptions}=cfg;
  const [date,time]=local(startsAt).split('T'),bounds=dateBounds(settings,now);
  if(startsAt<now||date<bounds.minDate||date>bounds.maxDate)throw invalid();
  if(!block){
    if(!immediate&&((Number(time.slice(0,2))*60+Number(time.slice(3)))%settings.bookingSlotMinutes!==0))throw invalid();
    const floor=new Date(Math.floor(startsAt.getTime()/MIN)*MIN);
    const needed=Math.ceil((endsAt-floor)/MIN);
    if(!slotsForDate(date,workingHours,exceptions,{...settings,bookingSlotMinutes:1,visitDurationMinutes:needed},plus(floor,-1)).includes(time))throw conflict();
  }
  return {startsAt,endsAt,blockedUntil:plus(endsAt,block?0:settings.cleanupDurationMinutes)};
}
function bookingDto(b){
  const {id,status,source,guestName,guestPhone,guestCount,startsAt,endsAt,expiresAt,requestedTable,assignedTable,confirmedAt,cancelledAt,archivedAt,createdAt,occupancies}=b;
  return {id,status,source,guestName,guestPhone,guestCount,startsAt,endsAt,expiresAt,requestedTable,assignedTable,confirmedAt,cancelledAt,archivedAt,createdAt,occupancies};
}
function createBookingManagement(client){
  async function run(fn){
    try{
      const out=await client.$transaction(async tx=>{
        const now=await lockSettings(tx);
        await expireInTransaction(tx,now);
        return fn(tx,now);
      },transactionOptions);
      if(out?.expired)throw error(409,'BOOKING_EXPIRED','Срок подтверждения истёк.');
      return out;
    }catch(e){if(isOverlap(e)||e?.code==='P2034')throw conflict();throw e;}
  }
  async function audit(tx,employeeId,action,objectType,objectId){await tx.adminAuditEvent.create({data:{employeeId,action,objectType,objectId}});}
  async function booking(tx,value,{includeArchived=false}={}){const b=await tx.booking.findUnique({where:{id:id(value)},include});if(!b||b.archivedAt&&!includeArchived)throw missing();return b;}
  async function candidates(tx,range,guests,exclude,tableId){
    return tx.table.findMany({where:{...(tableId?{id:tableId}:{}),active:true,capacity:{gte:guests},hall:{active:true,planKey:{in:knownPlans}},
      occupancies:{none:{cancelledAt:null,startsAt:{lt:range.blockedUntil},blockedUntil:{gt:range.startsAt},...(exclude?{id:{not:exclude}}:{})}}},select:tableSelect,orderBy:[{capacity:'asc'},{number:'asc'}]});
  }
  function confirmationRange(b,cfg,minutes){
    const hold=b.occupancies.find(o=>o.type==='HOLD'&&!o.cancelledAt);
    const endsAt=minutes===undefined?b.endsAt:plus(b.startsAt,duration(minutes));
    const cleanup=hold?(hold.blockedUntil-hold.endsAt)/MIN:cfg.settings.cleanupDurationMinutes;
    if(minutes!==undefined){
      const [date,time]=local(b.startsAt).split('T');
      if(!slotsForDate(date,cfg.workingHours,cfg.exceptions,{...cfg.settings,visitDurationMinutes:minutes,bookingSlotMinutes:1},plus(b.startsAt,-1)).includes(time))throw conflict();
    }
    return {hold,startsAt:b.startsAt,endsAt,blockedUntil:plus(endsAt,cleanup)};
  }
  async function list(query,canArchive=false){
    keys(query,['date','status','search','page','scope']);
    const scope=query.scope??'active';
    if(!['active','archive'].includes(scope))throw invalid();
    if(scope==='archive'&&!canArchive)throw error(403,'FORBIDDEN','Недостаточно прав.');
    const status=query.status||'ALL';
    if(!['ALL','NEW','CONFIRMED','CANCELLED'].includes(status)||typeof (query.search??'')!=='string'||(query.search??'').length>100||!/^\d{1,5}$/.test(query.page??'1')||Number(query.page??1)<1)throw invalid();
    const page=Number(query.page??1),search=query.search?.trim();
    const where={archivedAt:scope==='archive'?{not:null}:null,...(status==='ALL'?{}:{status}),...(query.date?{startsAt:{gte:parseLocal(query.date+'T00:00'),lt:plus(parseLocal(query.date+'T00:00'),1440)}}:{}),
      ...(search?{OR:[{guestName:{contains:search,mode:'insensitive'}},{guestPhone:{contains:search}},{requestedTable:{number:{contains:search}}},{assignedTable:{number:{contains:search}}}]}:{})};
    return run(async(tx,now)=>({now,canArchive,scope,settings:(await config(tx)).settings,total:await tx.booking.count({where}),newCount:await tx.booking.count({where:{status:'NEW',archivedAt:null}}),page,
      items:(await tx.booking.findMany({where,include,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(page-1)*50,take:50})).map(bookingDto)}));
  }
  async function detail(value,canArchive=false){return run(async tx=>bookingDto(await booking(tx,value,{includeArchived:canArchive})));}
  async function available(value,query){
    keys(query,value?['minutes']:['startsAt','endsAt','guests','type']);
    return run(async(tx,now)=>{
      const cfg=await config(tx);
      if(value){
        const b=await booking(tx,value);if(b.status!=='NEW'||b.expiresAt<=now||b.startsAt<=now)return {expired:true};
        const range=confirmationRange(b,cfg,query.minutes===undefined?undefined:Number(query.minutes));
        return candidates(tx,range,b.guestCount,range.hold?.id,b.requestedTableId);
      }
      const type=query.type??'RESERVATION';if(!['RESERVATION','OCCUPIED','BLOCKED'].includes(type))throw invalid();
      const range=interval(query,cfg,now,{immediate:type==='OCCUPIED',block:type==='BLOCKED'});
      return candidates(tx,range,type==='BLOCKED'?1:count(Number(query.guests??1)));
    });
  }
  async function confirm(value,input,employeeId){
    keys(input,['tableId','minutes']);const tableId=id(input.tableId);
    return run(async(tx,now)=>{
      const b=await booking(tx,value);
      if(b.status==='CANCELLED'&&b.expiresAt&&b.expiresAt<=now)return {expired:true};
      if(b.status!=='NEW')throw conflict();
      if(!b.expiresAt||b.expiresAt<=now||b.startsAt<=now)return {expired:true};
      if(b.requestedTableId&&b.requestedTableId!==tableId)throw conflict();
      const range=confirmationRange(b,await config(tx),input.minutes);
      if(!(await candidates(tx,range,b.guestCount,range.hold?.id,tableId)).length)throw conflict();
      const [clock]=await tx.$queryRaw`SELECT clock_timestamp() AS now`;
      if(b.expiresAt<=clock.now||b.startsAt<=clock.now){await expireInTransaction(tx,clock.now);return {expired:true};}
      const data={type:'RESERVATION',startsAt:range.startsAt,endsAt:range.endsAt,blockedUntil:range.blockedUntil};
      if(range.hold)await tx.tableOccupancy.update({where:{id:range.hold.id},data});
      else await tx.tableOccupancy.create({data:{...data,tableId,bookingId:b.id}});
      await tx.booking.update({where:{id:b.id},data:{status:'CONFIRMED',assignedTableId:tableId,confirmedAt:clock.now,endsAt:range.endsAt}});
      await audit(tx,employeeId,'BOOKING_CONFIRMED','Booking',b.id);
      return bookingDto(await booking(tx,b.id));
    });
  }
  async function cancel(value,input,employeeId){
    keys(input,[]);
    return run(async(tx,now)=>{
      const b=await booking(tx,value);
      if(b.status==='CANCELLED')return bookingDto(b);
      if(b.status==='CONFIRMED'&&b.startsAt<=now)throw conflict();
      await tx.tableOccupancy.updateMany({where:{bookingId:b.id,cancelledAt:null},data:{cancelledAt:now}});
      await tx.booking.update({where:{id:b.id},data:{status:'CANCELLED',cancelledAt:now}});
      await audit(tx,employeeId,'BOOKING_CANCELLED','Booking',b.id);
      return bookingDto(await booking(tx,b.id));
    });
  }
  async function create(input,employeeId){
    keys(input,['tableId','startsAt','endsAt','guests','name','phone','key']);
    const tableId=id(input.tableId),key=id(input.key),guests=count(input.guests),person=contact(input.name,input.phone);
    return run(async(tx,now)=>{
      const old=await tx.booking.findUnique({where:{idempotencyKey:key},include});
      if(old){if(old.source!=='MANUAL'||old.assignedTableId!==tableId||old.guestCount!==guests||old.guestName!==person.guestName||old.guestPhone!==person.guestPhone||old.startsAt.getTime()!==parseLocal(input.startsAt).getTime()||old.endsAt.getTime()!==parseLocal(input.endsAt).getTime())throw conflict();return bookingDto(old);}
      const range=interval(input,await config(tx),now);
      if(!(await candidates(tx,range,guests,null,tableId)).length)throw conflict();
      const b=await tx.booking.create({data:{...person,guestCount:guests,startsAt:range.startsAt,endsAt:range.endsAt,assignedTableId:tableId,status:'CONFIRMED',source:'MANUAL',confirmedAt:now,idempotencyKey:key}});
      await tx.tableOccupancy.create({data:{...range,tableId,bookingId:b.id,type:'RESERVATION'}});
      await audit(tx,employeeId,'BOOKING_CREATED','Booking',b.id);
      return bookingDto(await booking(tx,b.id));
    });
  }
  async function occupancies(query){
    keys(query,['date']);
    return run(async(tx,now)=>{
      const start=query.date?parseLocal(query.date+'T00:00'):now;
      const end=query.date?plus(start,1440):plus(now,30*1440);
      return {now,items:await tx.tableOccupancy.findMany({where:{bookingId:null,cancelledAt:null,startsAt:{lt:end},blockedUntil:{gt:start}},include:{table:{select:tableSelect}},orderBy:{startsAt:'asc'},take:500})};
    });
  }
  async function occupy(input,employeeId){
    keys(input,['type','tableId','startsAt','endsAt','guests']);
    const tableId=id(input.tableId),type=input.type;
    if(!['OCCUPIED','BLOCKED'].includes(type))throw invalid();
    return run(async(tx,now)=>{
      const range=interval(input,await config(tx),now,{immediate:type==='OCCUPIED',block:type==='BLOCKED'});
      if(!(await candidates(tx,range,type==='BLOCKED'?1:count(input.guests),null,tableId)).length)throw conflict();
      const o=await tx.tableOccupancy.create({data:{...range,tableId,type,...(type==='OCCUPIED'?{arrivedAt:now,actualGuestCount:count(input.guests)}:{})}});
      await audit(tx,employeeId,'TABLE_'+type,'TableOccupancy',o.id);return o;
    });
  }
  async function arrival(value,input,employeeId){
    keys(input,['guests']);const guests=count(input.guests);
    return run(async(tx,now)=>{
      const b=await booking(tx,value);
      if(b.status!=='CONFIRMED')throw conflict();
      const o=b.occupancies.find(x=>x.type==='RESERVATION'&&!x.cancelledAt);
      if(!o)throw conflict();
      // Повтор той же операции не увеличивает статистику.
      if(o.arrivedAt){if(o.actualGuestCount===guests)return bookingDto(b);throw conflict();}
      if(o.releasedAt||o.startsAt>now||o.endsAt<=now||guests>b.assignedTable.capacity)throw conflict();
      await tx.tableOccupancy.update({where:{id:o.id},data:{arrivedAt:now,actualGuestCount:guests}});
      await audit(tx,employeeId,'BOOKING_ARRIVAL','Booking',b.id);
      return bookingDto(await booking(tx,b.id));
    });
  }
  async function archive(value,input,employeeId){
    keys(input,[]);
    return run(async(tx,now)=>{
      const b=await booking(tx,value,{includeArchived:true});
      if(b.archivedAt)return bookingDto(b);
      // Сохраняем историю, реальную посадку и уборку; активную бронь не скрываем.
      const current=b.occupancies.some(o=>!o.cancelledAt&&!o.releasedAt&&o.endsAt>now);
      const completed=b.status==='CONFIRMED'&&!current&&(b.endsAt<=now||b.occupancies.some(o=>o.type==='RESERVATION'&&o.releasedAt));
      if(current||b.status!=='CANCELLED'&&!completed)throw error(409,'BOOKING_ACTIVE','Сначала отмените или завершите бронирование.');
      await tx.booking.update({where:{id:b.id},data:{archivedAt:now}});
      await audit(tx,employeeId,'BOOKING_ARCHIVED','Booking',b.id);
      return bookingDto(await booking(tx,b.id,{includeArchived:true}));
    });
  }
  async function release(value,input,employeeId,byBooking=false){
    keys(input,[]);
    return run(async(tx,now)=>{
      let o;
      if(byBooking){const b=await booking(tx,value);if(b.status!=='CONFIRMED')throw conflict();o=b.occupancies.find(x=>x.type==='RESERVATION'&&!x.cancelledAt);}
      else o=await tx.tableOccupancy.findUnique({where:{id:id(value)}});
      if(!o||(!byBooking&&o.bookingId))throw missing();
      if(o.releasedAt||o.cancelledAt)return o;
      if(o.type==='BLOCKED'){if(o.blockedUntil<=now)throw conflict();o=await tx.tableOccupancy.update({where:{id:o.id},data:{cancelledAt:now,releasedAt:now}});}
      else {
        if(o.startsAt>=now||o.endsAt<=now)throw conflict();
        const cleanup=(o.blockedUntil-o.endsAt)/MIN;
        o=await tx.tableOccupancy.update({where:{id:o.id},data:{endsAt:now,blockedUntil:plus(now,cleanup),releasedAt:now}});
      }
      await audit(tx,employeeId,'TABLE_RELEASED','TableOccupancy',o.id);return o;
    });
  }
  return {list,detail,available,confirm,cancel,create,occupancies,occupy,arrival,archive,release};
}
module.exports={createBookingManagement,parseLocal,contact,interval};
