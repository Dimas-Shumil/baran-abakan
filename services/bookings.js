'use strict';

const {createHmac,timingSafeEqual}=require('node:crypto');
const {BookingConfigError,config,knownPlans,parseQuery,slotsForDate}=require('./booking-foundation');
const MIN=60000, WINDOW=15*MIN;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
class BookingError extends Error {
  constructor(status,code,message,retryAfter){super(message);Object.assign(this,{status,code,retryAfter});}
}
const invalid=()=>new BookingError(400,'INVALID_BOOKING','Проверьте данные заявки.');
const unavailable=()=>new BookingError(409,'BOOKING_CONFLICT','Выбранное время или столик недоступны.');
const disabled=()=>new BookingError(503,'BOOKING_UNAVAILABLE','Приём заявок временно недоступен.');
function parseBooking(body,key) {
  const fields=['date','time','guests','tableId','name','phone','consent','website'];
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!fields.includes(k))||
    typeof key!=='string'||!UUID.test(key)||typeof body.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(body.date)||
    typeof body.time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(body.time)||
    !Number.isInteger(body.guests)||body.guests<1||body.guests>99||
    !(body.tableId===null||typeof body.tableId==='string'&&UUID.test(body.tableId))||
    typeof body.name!=='string'||body.name.length>100||body.name.trim().length<2||/[\u0000-\u001f\u007f]/.test(body.name)||
    typeof body.phone!=='string'||body.phone.length>32||!/^\+?[\d\s()\-]+$/.test(body.phone.trim())||
    body.consent!==true||body.website!=='')throw invalid();
  const startsAt=new Date(body.date+'T'+body.time+':00+07:00');
  const digits=body.phone.replace(/\D/g,'');
  if(!/^\d{7,15}$/.test(digits)||!Number.isFinite(startsAt.getTime())||
    new Date(startsAt.getTime()+7*60*MIN).toISOString().slice(0,10)!==body.date)throw invalid();
  // Российские номера с 8 и +7 имеют один ключ лимита; остальные сохраняются в цифровом формате.
  const phone=digits.length===11&&digits.startsWith('8')&&!body.phone.trim().startsWith('+')?'7'+digits.slice(1):digits.length===10&&!body.phone.trim().startsWith('+')?'7'+digits:digits;
  return {key:key.toLowerCase(),date:body.date,time:body.time,startsAt,guests:body.guests,
    tableId:body.tableId?.toLowerCase()??null,name:body.name.trim(),phone:'+'+phone};
}
const expiryDeadline=(startsAt,now,timeoutMinutes)=>new Date(Math.min(startsAt.getTime(),now.getTime()+timeoutMinutes*MIN));
const transactionOptions={maxWait:5000,timeout:15000,isolationLevel:'ReadCommitted'};
async function lockSettings(tx) {
  // Общая точка сериализации с изменением расписания/залов (bump в Booking Foundation).
  const rows=await tx.$queryRaw`SELECT id FROM "RestaurantSettings" WHERE id=1 FOR UPDATE`;
  if(!rows.length)throw disabled();
  const [row]=await tx.$queryRaw`SELECT clock_timestamp() AS now`;
  return row.now;
}
async function expireInTransaction(tx,now) {
  // Условное обновление статуса и освобождение интервала выполняются атомарно.
  const rows=await tx.$queryRaw`WITH expired AS (
    UPDATE "Booking" SET status='CANCELLED',"cancelledAt"=${now},"updatedAt"=${now}
    WHERE status='NEW' AND "expiresAt" <= ${now} RETURNING id
  ), released AS (
    UPDATE "TableOccupancy" o SET "cancelledAt"=${now},"updatedAt"=${now}
    FROM expired e WHERE o."bookingId"=e.id AND o.type='HOLD' AND o."cancelledAt" IS NULL
    RETURNING o.id
  ) SELECT (SELECT count(*)::int FROM expired) AS count, (SELECT count(*)::int FROM released) AS released`;
  return rows[0];
}
function createBookingService(client,secret) {
  const keyFor=(scope,value)=>createHmac('sha256',secret).update('booking:'+scope+'\0'+value).digest('hex');
  async function take(tx,scope,value,limit,now) {
    const key=keyFor(scope,value),until=new Date(now.getTime()+WINDOW);
    const [row]=await tx.$queryRaw`INSERT INTO "BookingThrottle" ("key","count","expiresAt")
      VALUES (${key},1,${until}) ON CONFLICT ("key") DO UPDATE SET
      "count"=CASE WHEN "BookingThrottle"."expiresAt" <= ${now} THEN 1 ELSE LEAST("BookingThrottle"."count"+1,${limit+1}) END,
      "expiresAt"=CASE WHEN "BookingThrottle"."expiresAt" <= ${now} THEN ${until} ELSE "BookingThrottle"."expiresAt" END
      RETURNING "count","expiresAt"`;
    if(row.count>limit)throw new BookingError(429,'BOOKING_RATE_LIMIT','Слишком много запросов. Попробуйте позже.',Math.max(1,Math.ceil((row.expiresAt-now)/1000)));
  }
  async function takeIp(ip) {
    // Отдельный коммит: некорректные запросы также расходуют лимит.
    await client.$transaction(async tx=>{
      const [row]=await tx.$queryRaw`SELECT clock_timestamp() AS now`;
      await take(tx,'ip',ip,10,row.now);
    },transactionOptions);
  }
  async function expire() {
    return client.$transaction(async tx=>{
      const now=await lockSettings(tx);
      const result=await expireInTransaction(tx,now);
      await tx.bookingThrottle.deleteMany({where:{expiresAt:{lt:new Date(now.getTime()-WINDOW)}}});
      return result;
    },transactionOptions);
  }
  const statusToken=id=>createHmac('sha256',secret).update('booking-status:v1:'+id).digest('hex');
  const receipt=b=>({id:b.id,status:b.status,startsAt:b.startsAt,endsAt:b.endsAt,expiresAt:b.expiresAt});
  const issuedReceipt=b=>({...receipt(b),statusToken:statusToken(b.id)});
  async function status(id,token){
    // Идентификатора заявки недостаточно. Проверка токена до обращения к БД.
    const notFound=()=>new BookingError(404,'BOOKING_NOT_FOUND','Заявка недоступна.');
    if(typeof id!=='string'||!UUID.test(id)||typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))throw notFound();
    id=id.toLowerCase();
    if(!timingSafeEqual(Buffer.from(token,'hex'),Buffer.from(statusToken(id),'hex')))throw notFound();
    const b=await client.booking.findUnique({where:{id},select:{id:true,source:true,status:true,startsAt:true,endsAt:true,expiresAt:true}});
    if(!b||b.source!=='ONLINE')throw notFound();
    // Истечение удержания видно сразу; фоновый процесс сохраняет отмену.
    const value=receipt(b);
    if(value.status==='NEW'&&value.expiresAt&&value.expiresAt<=new Date())value.status='CANCELLED';
    return value;
  }
  async function create(input) {
    try {
      return await client.$transaction(async tx=>{
        const now=await lockSettings(tx);
        await expireInTransaction(tx,now);
        const previous=await tx.booking.findUnique({where:{idempotencyKey:input.key}});
        if(previous){
          if(previous.guestName!==input.name||previous.guestPhone!==input.phone||previous.guestCount!==input.guests||
            previous.startsAt.getTime()!==input.startsAt.getTime()||previous.requestedTableId!==input.tableId)
            throw new BookingError(409,'IDEMPOTENCY_CONFLICT','Ключ уже использован для другой заявки.');
          return {replayed:true,data:issuedReceipt(previous)};
        }
        const {settings,workingHours,exceptions}=await config(tx);
        if(!settings.onlineBookingEnabled)throw disabled();
        try {parseQuery({date:input.date,time:input.time,guests:String(input.guests)},settings,now);}
        catch(e){if(e instanceof BookingConfigError)throw invalid();throw e;}
        if(!slotsForDate(input.date,workingHours,exceptions,settings,now).includes(input.time))throw unavailable();
        const endsAt=new Date(input.startsAt.getTime()+settings.visitDurationMinutes*MIN);
        const blockedUntil=new Date(endsAt.getTime()+settings.cleanupDurationMinutes*MIN);
        // Дополнительная защита от дубля после перезагрузки формы с новым ключом.
        const duplicate=await tx.booking.findFirst({where:{guestPhone:input.phone,guestCount:input.guests,
          startsAt:input.startsAt,requestedTableId:input.tableId,status:{in:['NEW','CONFIRMED']}},select:{id:true}});
        if(duplicate)throw new BookingError(409,'DUPLICATE_BOOKING','Такая заявка уже существует.');
        const table=await tx.table.findFirst({where:{
          ...(input.tableId?{id:input.tableId}:{}),active:true,onlineBookingEnabled:true,
          capacity:{gte:input.guests},hall:{active:true,planKey:{in:knownPlans}},
          occupancies:{none:{cancelledAt:null,startsAt:{lt:blockedUntil},blockedUntil:{gt:input.startsAt}}}
        },select:{id:true},orderBy:{id:'asc'}});
        if(!table)throw unavailable();
        const [accepted]=await tx.$queryRaw`SELECT clock_timestamp() AS now`;
        if(input.startsAt<=accepted.now)throw unavailable();
        const expiresAt=expiryDeadline(input.startsAt,accepted.now,settings.confirmationTimeoutMinutes);
        await take(tx,'phone',input.phone,3,accepted.now);
        const booking=await tx.booking.create({data:{
          idempotencyKey:input.key,guestName:input.name,guestPhone:input.phone,guestCount:input.guests,
          requestedTableId:input.tableId,startsAt:input.startsAt,endsAt,expiresAt,status:'NEW',source:'ONLINE'
        }});
        if(input.tableId)await tx.tableOccupancy.create({data:{
          tableId:table.id,bookingId:booking.id,type:'HOLD',startsAt:input.startsAt,endsAt,blockedUntil
        }});
        return {replayed:false,data:issuedReceipt(booking)};
      },transactionOptions);
    }catch(error){
      if(isOverlap(error)||error?.code==='P2034')throw unavailable();
      throw error;
    }
  }
  return {create,takeIp,expire,status};
}
function isOverlap(e) {
  return e?.code==='23P01'||e?.meta?.code==='23P01'||e?.meta?.driverAdapterError?.cause?.originalCode==='23P01'||
    e?.cause?.originalCode==='23P01'||(e?.code==='P2004'&&JSON.stringify(e.meta??{}).includes('table_occupancy_no_overlap'));
}
module.exports={BookingError,parseBooking,createBookingService,isOverlap,expiryDeadline,lockSettings,expireInTransaction,transactionOptions};
