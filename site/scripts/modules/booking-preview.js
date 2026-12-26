// Локальный расчёт подходящих столиков. Не имитирует фактическую занятость.
import { plans, zoneFor } from './booking-data.js';
const sixSeats = new Set([6,7,8,9,21,22]);
export const tables = Object.freeze(plans.all.tables.map(({id})=>Object.freeze({
  id,zone:zoneFor(id),capacity:id===50?10:id===100?12:sixSeats.has(id)?6:4
})));
const localDate=now=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Krasnoyarsk',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
const addDays=(value,days)=>{
  const date=new Date(value+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10);
};
export function dateBounds(now=new Date()){
  const minDate=localDate(now);
  return {minDate,maxDate:addDays(minDate,30)};
}
export function timeSlots(date,now=new Date()){
  const {minDate,maxDate}=dateBounds(now);
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<minDate||date>maxDate||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date)return [];
  const slots=[];
  // Открытие в 11:00, последняя посадка в 23:30, закрытие в 01:00.
  for(let m=660;m<=1410;m+=15){
    const time=String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
    if(new Date(date+'T'+time+':00+07:00')>now)slots.push(time);
  }
  return slots;
}
export function previewAvailability({date,time,guests=2}={},now=new Date()){
  const bounds=dateBounds(now);
  const initial=!date;
  let day=date||bounds.minDate;
  let slots=timeSlots(day,now);
  if(initial&&!slots.length){day=addDays(day,1);slots=timeSlots(day,now);}
  const chosen=slots.includes(time)?time:slots[0]??null;
  const count=Number(guests);
  const valid=Number.isInteger(count)&&count>=1&&count<=12;
  return {...bounds,date:day,time:chosen,slots,guests:count,tables:tables.map(table=>({
    ...table,status:chosen&&valid&&table.capacity>=count?'available':'unavailable'
  }))};
}
export function validContact(name,phone){
  return typeof name==='string'&&name.trim().length>=2&&name.trim().length<=100&&typeof phone==='string'&&phone.length<=32&&/^\+?[\d\s()\-]+$/.test(phone.trim())&&/^\d{7,15}$/.test(phone.replace(/\D/g,''));
}
