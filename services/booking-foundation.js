'use strict';

const TZ = 'Asia/Krasnoyarsk';
const DAY = 86400000;
const MIN = 60000;
const offset = 7 * 60 * MIN; // Часовой пояс пилотного ресторана, UTC+07:00.
const knownPlans = ['left','right','fireplace','vip'];
class BookingConfigError extends Error {
  constructor(status,code,message){super(message);this.status=status;this.code=code;}
}
const invalid = message => {throw new BookingConfigError(400,'INVALID_BOOKING_CONFIGURATION',message);};
const unavailable = () => {throw new BookingConfigError(503,'BOOKING_UNAVAILABLE','Доступность временно недоступна.');};
const conflict = () => {throw new BookingConfigError(409,'BOOKING_CONFIG_CONFLICT','Настройки изменились. Обновите страницу.');};
const integer = (value,min,max) => {if(!Number.isInteger(value)||value<min||value>max)invalid('Число вне допустимого диапазона.');return value;};
const boolean = value => {if(typeof value!=='boolean')invalid('Некорректный переключатель.');return value;};
const keys = (value,allowed) => {if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k)))invalid('Недопустимые поля.');};
const uuid = value => {if(typeof value!=='string'||!/^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(value))invalid('Некорректный ID.');return value;};
function day(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))invalid('Укажите дату в формате ГГГГ-ММ-ДД.');
  const ms=Date.parse(value+'T00:00:00Z');
  if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==value||value<'2000-01-01'||value>'2100-12-31')invalid('Некорректная дата.');
  return ms;
}
const dateString = ms => new Date(ms).toISOString().slice(0,10);
const localDate = now => dateString(now.getTime()+offset);
const clock = minute => String(Math.floor(minute%1440/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
const weekday = ms => new Date(ms).getUTCDay()||7;
const dateBounds = (settings,now) => ({minDate:localDate(now),maxDate:dateString(day(localDate(now))+settings.bookingHorizonDays*DAY)});
function period(value){
  const opensMinute=integer(value.opensMinute,0,1439),closesMinute=integer(value.closesMinute,1,2879);
  if(closesMinute<=opensMinute||closesMinute>opensMinute+1440)invalid('Окончание должно быть позже начала; смена не длиннее суток.');
  return {opensMinute,closesMinute};
}
function parseSettings(input){
  keys(input,['version','visitDurationMinutes','confirmationTimeoutMinutes','cleanupDurationMinutes','bookingHorizonDays','bookingSlotMinutes','onlineBookingEnabled','workingHours','exceptions']);
  const version=integer(input.version,1,2147483646);
  const fields={
    visitDurationMinutes:integer(input.visitDurationMinutes,15,720),
    confirmationTimeoutMinutes:integer(input.confirmationTimeoutMinutes,1,120),
    cleanupDurationMinutes:integer(input.cleanupDurationMinutes,0,120),
    bookingHorizonDays:integer(input.bookingHorizonDays,1,90),
    bookingSlotMinutes:integer(input.bookingSlotMinutes,15,30),
    onlineBookingEnabled:boolean(input.onlineBookingEnabled)
  };
  if(![15,30].includes(fields.bookingSlotMinutes))invalid('Шаг времени: 15 или 30 минут.');
  if(!Array.isArray(input.workingHours)||input.workingHours.length>28||!Array.isArray(input.exceptions)||input.exceptions.length>366)invalid('Некорректное расписание.');
  const workingHours=input.workingHours.map(row=>{
    keys(row,['weekday','opensMinute','closesMinute']);
    return {weekday:integer(row.weekday,1,7),...period(row)};
  });
  const absolute=workingHours.map(row=>({start:(row.weekday-1)*1440+row.opensMinute,end:(row.weekday-1)*1440+row.closesMinute}));
  for(let i=0;i<absolute.length;i++)for(let j=i+1;j<absolute.length;j++)for(const shift of [-10080,0,10080]){
    if(absolute[i].start<absolute[j].end+shift&&absolute[i].end>absolute[j].start+shift)invalid('Рабочие интервалы пересекаются.');
  }
  const seen=new Set();
  const exceptions=input.exceptions.map(row=>{
    keys(row,['date','closed','opensMinute','closesMinute']);
    const date=new Date(day(row.date)),closed=boolean(row.closed);
    if(seen.has(row.date))invalid('Дата исключения повторяется.');seen.add(row.date);
    if(closed&&(row.opensMinute!=null||row.closesMinute!=null))invalid('В выходной время не указывается.');
    return {date,closed,...(closed?{opensMinute:null,closesMinute:null}:period(row))};
  });
  if(fields.onlineBookingEnabled&&!workingHours.length&&!exceptions.some(x=>!x.closed))invalid('Сначала настройте рабочее расписание.');
  return {version,fields,workingHours,exceptions};
}
// Исключение задаёт смену по дате начала. Закрытая дата дополнительно отсекает хвост предыдущей смены.
function slotsForDate(date,schedule,exceptions,settings,now){
  const current=day(date),exception=exceptions.find(x=>dateString(new Date(x.date).getTime())===date);
  if(exception?.closed)return [];
  const intervals=[];
  for(const anchor of [current-DAY,current]){
    const override=exceptions.find(x=>dateString(new Date(x.date).getTime())===dateString(anchor));
    const rows=override?(override.closed?[]:[override]):schedule.filter(x=>x.weekday===weekday(anchor));
    for(const row of rows){
      const start=anchor+row.opensMinute*MIN-offset;
      let end=anchor+row.closesMinute*MIN-offset;
      // Полностью закрытый следующий календарный день не допускает визита после полуночи.
      if(exceptions.some(x=>x.closed&&dateString(new Date(x.date).getTime())===dateString(anchor+DAY)))end=Math.min(end,anchor+DAY-offset);
      intervals.push({start,end});
    }
  }
  const out=[];
  const base=current-offset;
  for(let m=0;m<1440;m+=settings.bookingSlotMinutes){
    const start=base+m*MIN,end=start+settings.visitDurationMinutes*MIN;
    if(start>now.getTime()&&intervals.some(x=>start>=x.start&&end<=x.end))out.push(clock(m));
  }
  return out;
}
function parseQuery(query,settings,now){
  keys(query,['date','time','guests']);
  const bounds=dateBounds(settings,now);
  const date=query.date===undefined?bounds.minDate:query.date;
  day(date);
  if(date<bounds.minDate||date>bounds.maxDate)invalid('Дата вне горизонта записи.');
  const time=query.time;
  if(time!==undefined&&(typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)))invalid('Некорректное время.');
  const raw=query.guests??'2';
  if(typeof raw!=='string'||!/^\d{1,2}$/.test(raw))invalid('Некорректное число гостей.');
  return {...bounds,date,time,guests:integer(Number(raw),1,99)};
}
function tableState(table,hall,occupancies,guests,staff){
  if(!hall.active||!table.active||(!staff&&!table.onlineBookingEnabled)||table.capacity<guests)return 'unavailable';
  const types=new Set(occupancies.map(x=>x.type));
  return types.has('BLOCKED')?'blocked':types.has('OCCUPIED')||types.has('RESERVATION')?'busy':types.has('HOLD')?'held':'available';
}
const hallSelect={id:true,planKey:true,name:true,active:true,sortOrder:true,tables:{select:{id:true,number:true,capacity:true,active:true,onlineBookingEnabled:true,layout:true},orderBy:{number:'asc'}}};
const configFields={id:true,timezone:true,visitDurationMinutes:true,confirmationTimeoutMinutes:true,cleanupDurationMinutes:true,bookingHorizonDays:true,bookingSlotMinutes:true,onlineBookingEnabled:true,bookingConfigVersion:true};
async function settingsFrom(tx){const settings=await tx.restaurantSettings.findUnique({where:{id:1},select:configFields});if(!settings||settings.timezone!==TZ)unavailable();return settings;}
const versionOf = settings => settings.bookingConfigVersion;
async function config(tx){
  const settings=await settingsFrom(tx);
  const workingHours=await tx.workingHours.findMany({select:{weekday:true,opensMinute:true,closesMinute:true},orderBy:[{weekday:'asc'},{opensMinute:'asc'}]});
  const rows=await tx.scheduleException.findMany({select:{date:true,closed:true,opensMinute:true,closesMinute:true},orderBy:{date:'asc'}});
  return {settings,workingHours,exceptions:rows.map(x=>({...x,date:dateString(x.date.getTime())}))};
}
function createBookingFoundation(client,{acceptingBookings=false}={}){
  const snapshot = action => client.$transaction(action,{isolationLevel:'RepeatableRead'});
  async function getSettings(){return snapshot(config);}
  async function getHalls(){return snapshot(async tx=>({version:versionOf(await settingsFrom(tx)),halls:await tx.hall.findMany({where:{planKey:{in:knownPlans}},select:hallSelect,orderBy:{sortOrder:'asc'}})}));}
  async function bump(tx,version,data={}){
    const result=await tx.restaurantSettings.updateMany({where:{id:1,bookingConfigVersion:version},data:{...data,bookingConfigVersion:{increment:1}}});
    if(result.count!==1)conflict();
  }
  async function updateSettings(input,employeeId){
    const parsed=parseSettings(input);
    return client.$transaction(async tx=>{
      await bump(tx,parsed.version,parsed.fields);
      await tx.workingHours.deleteMany();if(parsed.workingHours.length)await tx.workingHours.createMany({data:parsed.workingHours});
      await tx.scheduleException.deleteMany();if(parsed.exceptions.length)await tx.scheduleException.createMany({data:parsed.exceptions});
      await tx.adminAuditEvent.create({data:{employeeId,action:'BOOKING_SETTINGS_UPDATED',objectType:'RestaurantSettings'}});
      return config(tx);
    });
  }
  async function updateHalls(input,employeeId){
    keys(input,['version','halls','tables']);const version=integer(input.version,1,2147483646);
    if(!Array.isArray(input.halls)||input.halls.length>4||!Array.isArray(input.tables)||input.tables.length>27||!input.halls.length&&!input.tables.length)invalid('Некорректный список залов или столиков.');
    const seen=new Set(),idOf=x=>{const id=uuid(x.id);if(seen.has(id))invalid('Повторяющийся ID.');seen.add(id);return id;};
    const halls=input.halls.map(x=>{keys(x,['id','active']);return {id:idOf(x),active:boolean(x.active)};});
    const tables=input.tables.map(x=>{keys(x,['id','capacity','active','onlineBookingEnabled']);const row={id:idOf(x),capacity:integer(x.capacity,1,99),active:boolean(x.active),onlineBookingEnabled:boolean(x.onlineBookingEnabled)};if(row.onlineBookingEnabled&&!row.active)invalid('Неактивный столик нельзя открыть для онлайн-записи.');return row;});
    return client.$transaction(async tx=>{
      await bump(tx,version);
      for(const {id,...data} of halls){const result=await tx.hall.updateMany({where:{id,planKey:{in:knownPlans}},data});if(result.count!==1)invalid('Зал не найден.');}
      for(const {id,...data} of tables){const result=await tx.table.updateMany({where:{id,hall:{planKey:{in:knownPlans}}},data});if(result.count!==1)invalid('Столик не найден.');}
      await tx.adminAuditEvent.create({data:{employeeId,action:'BOOKING_HALLS_UPDATED',objectType:'Hall'}});
      return {version:version+1};
    });
  }
  async function availability(query,{staff=false,now=new Date()}={}){
    return snapshot(async tx=>{
      const {settings,workingHours,exceptions}=await config(tx);
      const parsed=parseQuery(query,settings,now);
      let date=parsed.date;
      const enabled=staff||settings.onlineBookingEnabled;
      let slots=enabled?slotsForDate(date,workingHours,exceptions,settings,now):[];
      if(query.date===undefined&&enabled){while(!slots.length&&date<parsed.maxDate){date=dateString(day(date)+DAY);slots=slotsForDate(date,workingHours,exceptions,settings,now);}}
      const time=slots.includes(parsed.time)?parsed.time:slots[0]??null;
      const halls=await tx.hall.findMany({where:{planKey:{in:knownPlans}},select:hallSelect,orderBy:{sortOrder:'asc'}});
      let occupancies=[];
      if(time){
        const [h,m]=time.split(':').map(Number);
        const start=new Date(day(date)+(h*60+m)*MIN-offset);
        const blockedUntil=new Date(start.getTime()+(settings.visitDurationMinutes+settings.cleanupDurationMinutes)*MIN);
        occupancies=await tx.tableOccupancy.findMany({where:{tableId:{in:halls.flatMap(h=>h.tables.map(t=>t.id))},cancelledAt:null,startsAt:{lt:blockedUntil},blockedUntil:{gt:start},
          NOT:{type:'HOLD',booking:{is:{status:'NEW',expiresAt:{lte:now}}}}},select:{tableId:true,type:true}});
      }
      const tables=halls.flatMap(h=>h.tables.map(t=>({id:Number(t.number),tableId:t.id,zone:h.planKey,capacity:staff||enabled&&h.active&&t.active&&t.onlineBookingEnabled?t.capacity:null,status:time?tableState(t,h,occupancies.filter(x=>x.tableId===t.id),parsed.guests,staff):'unavailable'})));
      const maxGuests=Math.max(0,...tables.map(t=>t.capacity??0));
      return {minDate:parsed.minDate,maxDate:parsed.maxDate,date,time,guests:parsed.guests,slots,tables,maxGuests,enabled,acceptingBookings:!staff&&enabled&&acceptingBookings,visitDurationMinutes:settings.visitDurationMinutes,cleanupDurationMinutes:settings.cleanupDurationMinutes};
    });
  }
  return {getSettings,getHalls,updateSettings,updateHalls,availability};
}
module.exports={BookingConfigError,createBookingFoundation,parseSettings,slotsForDate,parseQuery,tableState,dateBounds,config,knownPlans};
