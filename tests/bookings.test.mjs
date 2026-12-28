import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHmac} from 'node:crypto';
import {parseBooking,isOverlap,expiryDeadline,createBookingService} from '../services/bookings.js';
import {readConfig} from '../config/env.js';
import {bookingKey,sendBooking,fetchBookingStatus,validReceipt,saveReceipt,loadReceipt,clearReceipt} from '../site/scripts/modules/booking-submit.js';
import {fetchAvailability} from '../site/scripts/modules/booking-availability.js';
const key=randomUUID(),tableId=randomUUID();
const body={date:'2026-12-27',time:'18:00',guests:2,tableId,name:' Тестовый гость ',phone:'8 (999) 000-00-00',consent:true,website:''};
test('strict validation, normalized contacts, UTC and explicit null table',()=>{
  const parsed=parseBooking(body,key);
  assert.equal(parsed.phone,'+79990000000');assert.equal(parsed.name,'Тестовый гость');
  assert.equal(parsed.startsAt.toISOString(),'2026-12-27T11:00:00.000Z');
  assert.equal(parseBooking({...body,tableId:null},key).tableId,null);
  assert.equal(parseBooking({...body,phone:'9990000000'},key).phone,parsed.phone);
  for(const patch of [{date:'2026-02-30'},{time:'25:00'},{guests:'2'},{tableId:undefined},{tableId:'1'},{name:'a'},{name:'ab\ncd'},{phone:'abc'},{consent:false},{website:'spam'},{status:'CONFIRMED'}])
    assert.throws(()=>parseBooking({...body,...patch},key),{status:400});
  assert.throws(()=>parseBooking(body,'bad'),{status:400});
});
test('booking availability protocol and secure production gate',async()=>{
  for(const enabled of [true,false]){
    assert.equal((await fetchAvailability({},null,async()=>({ok:true,json:async()=>({data:{slots:[],tables:[],enabled,acceptingBookings:enabled}})}))).acceptingBookings,enabled);
  }
  assert.equal(readConfig({BOOKING_RATE_SECRET:'a'.repeat(64)}).booking.enabled,true);
  assert.equal(readConfig({NODE_ENV:'production',BOOKING_RATE_SECRET:'a'.repeat(64)}).booking.enabled,false);
  assert.equal(readConfig({}).booking.enabled,false);
});
test('submission uses one supplied key; HTTP conflict reported without leaking response',async()=>{
  const attempt=bookingKey();assert.match(attempt,/^[a-f0-9-]{36}$/);assert.notEqual(attempt,bookingKey());
  const seen=[];
  const fetcher=async(url,options)=>{seen.push({url,options});return {ok:true,json:async()=>({data:{id:key,status:'NEW'}})};};
  await sendBooking(body,attempt,fetcher);await sendBooking(body,attempt,fetcher);
  assert.equal(seen[0].url,'/api/v1/bookings');
  assert.equal(seen[0].options.headers['Idempotency-Key'],seen[1].options.headers['Idempotency-Key']);
  assert.deepEqual(JSON.parse(seen[0].options.body),body);
  await assert.rejects(sendBooking(body,attempt,async()=>({ok:false,status:409,json:async()=>({error:{code:'BOOKING_CONFLICT'}})})),{status:409,code:'BOOKING_CONFLICT'});
});
test('database conflict error shapes recognized without exposing details',()=>{
  assert.equal(isOverlap({code:'23P01'}),true);
  assert.equal(isOverlap({code:'P2010',meta:{driverAdapterError:{cause:{originalCode:'23P01'}}}}),true);
  assert.equal(isOverlap({code:'P2004',meta:{database_error:'table_occupancy_no_overlap'}}),true);
  assert.equal(isOverlap({code:'P2004',meta:{database_error:'some_other_constraint'}}),false);
});

test('hold expires at configured deadline or at arrival, whichever comes first',()=>{
  const now=new Date('2026-12-27T11:00:00Z');
  assert.equal(expiryDeadline(new Date('2026-12-27T11:05:00Z'),now,15).toISOString(),'2026-12-27T11:05:00.000Z');
  assert.equal(expiryDeadline(new Date('2026-12-27T12:00:00Z'),now,15).toISOString(),'2026-12-27T11:15:00.000Z');
});

test('Receipt status requires a signed token, returns minimal status and never contacts',async()=>{
  const secret='1'.repeat(64),id=randomUUID(),token=createHmac('sha256',secret).update('booking-status:v1:'+id).digest('hex');
  let reads=0;
  const service=createBookingService({booking:{findUnique:async({where,select})=>{reads++;assert.equal(where.id,id);assert.ok(!select.guestPhone&&!select.guestName);return {id,source:'ONLINE',status:'NEW',startsAt:new Date(),endsAt:new Date(),expiresAt:new Date(Date.now()-1000)};}}},secret);
  await assert.rejects(service.status(id,'0'.repeat(64)),{status:404});
  await assert.rejects(service.status(randomUUID(),token),{status:404});
  assert.equal(reads,0);
  const data=await service.status(id,token);
  assert.equal(data.status,'CANCELLED');assert.equal(reads,1);
  assert.deepEqual(Object.keys(data),['id','status','startsAt','endsAt','expiresAt']);
  assert.ok(validReceipt({id,statusToken:token}));
  const map=new Map(),storage={setItem:(k,v)=>map.set(k,v),getItem:k=>map.get(k),removeItem:k=>map.delete(k)};
  assert.equal(saveReceipt({id,statusToken:token,guestPhone:'private',guestName:'private'},storage),true);
  assert.deepEqual(loadReceipt(storage),{id,statusToken:token});
  assert.ok(![...map.values()][0].includes('private'));
  clearReceipt(storage);assert.equal(loadReceipt(storage),null);
  const fetched=await fetchBookingStatus({id,statusToken:token},null,async(url,options)=>{
    assert.equal(url,'/api/v1/bookings/'+id+'/status');assert.equal(options.headers.Authorization,'Bearer '+token);assert.equal(options.cache,'no-store');
    return {ok:true,json:async()=>({data})};
  });
  assert.equal(fetched.status,'CANCELLED');
});
