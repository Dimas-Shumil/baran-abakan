import { tables } from '../../modules/booking-preview.js';
export { tables };
export const zoneNames={left:'Левый зал',right:'Правый зал',fireplace:'Каминный зал',vip:'VIP-зал'};
export const statuses={NEW:'Новая',CONFIRMED:'Подтверждена',CANCELLED:'Отменена'};
export const occupancyNames={free:'Свободен',hold:'Временный резерв',occupied:'Занят',blocked:'Заблокирован'};
export const publicationStatuses={DRAFT:'Черновик',PUBLISHED:'Опубликовано',ARCHIVED:'Архив'};
export const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Krasnoyarsk',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const minute=t=>{const [h,m]=t.split(':').map(Number);return h*60+m;};
export const time=m=>String(Math.floor(m/60)%24).padStart(2,'0')+':'+String(m%60).padStart(2,'0')+(m>=1440?' (+1)':'');
export const sortBookings=items=>[...items].sort((a,b)=>(a.table??a.requested??Infinity)-(b.table??b.requested??Infinity)||a.start-b.start||a.id.localeCompare(b.id));
export function makeDemo(day=today()){
 const bookings=[
  {id:'B01',name:'Гость 01',phone:'+7 (000) 000-00-01',guests:4,requested:1,table:null,start:1080,status:'NEW'},
  {id:'B02',name:'Гость 02',phone:'+7 (000) 000-00-02',guests:2,requested:2,table:2,start:1110,status:'CONFIRMED'},
  {id:'B03',name:'Гость 03',phone:'+7 (000) 000-00-03',guests:4,requested:3,table:3,start:1140,status:'CANCELLED'},
  {id:'B04',name:'Гость 04',phone:'+7 (000) 000-00-04',guests:6,requested:9,table:null,start:1140,status:'NEW'},
  {id:'B05',name:'Гость 05',phone:'+7 (000) 000-00-05',guests:2,requested:null,table:null,start:1170,status:'NEW'},
  {id:'B06',name:'Гость 06',phone:'+7 (000) 000-00-06',guests:4,requested:10,table:10,start:1050,status:'CONFIRMED'}
 ].map(b=>({...b,date:day,end:b.start+90,source:'ONLINE',released:false,waitMinutes:15}));
 return {bookings,blocks:[{id:'O01',table:12,date:day,start:1020,end:1140,type:'occupied'},{id:'O02',table:13,date:day,start:1080,end:1260,type:'blocked'}],
  publications:[{id:'P1',kind:'events',title:'Вечер у мангала',en:'Grill evening',description:'Вечер у мангала',descriptionEn:'Grill evening',status:'PUBLISHED',date:day,until:day,eventDate:day+'T19:00',image:'/site/img/event-grill.webp'},{id:'P2',kind:'promotions',title:'Специальное предложение',en:'Special offer',description:'Специальное предложение',descriptionEn:'Special offer',status:'DRAFT',date:day,until:'',eventDate:'',image:'/site/img/menu-kitchen.webp'},{id:'P3',kind:'news',title:'Новости ресторана',en:'Restaurant news',description:'Новости ресторана',descriptionEn:'Restaurant news',status:'ARCHIVED',date:day,until:'',eventDate:'',image:'/site/img/restaurant-about.webp'}],
  media:[{name:'Вечер у мангала',url:'/site/img/event-grill.webp'},{name:'Интерьер ресторана',url:'/site/img/restaurant-about.webp'},{name:'Гастрономия',url:'/site/img/menu-kitchen.webp'},{name:'Зал ресторана',url:'/site/img/restaurant-hall.webp'},{name:'Гастроужин',url:'/site/img/event-dinner.webp'}],
  users:[{name:'Владелец',role:'Owner',active:true},{name:'Менеджер',role:'Manager',active:true},{name:'Администратор',role:'Admin',active:true}],
  settings:{name:'Баран и бисер',phone:'',address:'',menuUrl:'',timezone:'Asia/Krasnoyarsk',visit:90,wait:15,cleanup:15,horizon:30,enabled:false,hours:Array.from({length:7},()=>({open:'11:00',close:'01:00'})),exceptions:[]},
  audit:[{action:'Открыта панель управления',at:day,actor:'Владелец'}]};
}
export function intervals(state,table,date){
 return [...state.bookings.filter(b=>b.date===date&&b.status!=='CANCELLED'&&!b.released&&(b.table??b.requested)===table).map(b=>({...b,type:b.status==='NEW'?'hold':'occupied',blockedUntil:b.end+state.settings.cleanup})),...state.blocks.filter(b=>b.date===date&&b.table===table).map(b=>({...b,blockedUntil:b.end+(b.type==='occupied'?state.settings.cleanup:0)}))].sort((a,b)=>a.start-b.start);
}
export function overlap(state,table,date,start,end,ignore){
 return intervals(state,table,date).some(b=>b.id!==ignore&&b.start<end&&b.blockedUntil>start);
}
export function available(state,date,start,end,guests,ignore){
 return tables.filter(t=>t.capacity>=guests&&!overlap(state,t.id,date,start,end+state.settings.cleanup,ignore)).sort((a,b)=>a.id-b.id);
}
export function confirmBooking(state,id,table){
 const b=state.bookings.find(x=>x.id===id);
 if(!b||b.status!=='NEW'||!available(state,b.date,b.start,b.end,b.guests,id).some(t=>t.id===table))return false;
 b.table=table;b.status='CONFIRMED';return true;
}
export function cancelBooking(state,id){
 const b=state.bookings.find(x=>x.id===id);
 if(!b||b.status==='CANCELLED')return false;
 b.status='CANCELLED';return true;
}
export function releaseTable(state,id){
 const b=state.bookings.find(x=>x.id===id);
 if(b&&b.status==='CONFIRMED'&&!b.released){b.released=true;return true;}
 const index=state.blocks.findIndex(x=>x.id===id);
 if(index>=0){state.blocks.splice(index,1);return true;}
 return false;
}
