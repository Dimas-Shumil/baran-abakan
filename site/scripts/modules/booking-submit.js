// Ключ повторной отправки остаётся в памяти вкладки, контакты не сохраняются в браузере.
export function bookingKey(){
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  const hex=[...bytes].map(b=>b.toString(16).padStart(2,'0')).join('');
  return hex.slice(0,8)+'-'+hex.slice(8,12)+'-'+hex.slice(12,16)+'-'+hex.slice(16,20)+'-'+hex.slice(20);
}
export async function sendBooking(payload,key,fetcher=fetch){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),20000);
  try {
  const response=await fetcher('/api/v1/bookings',{
    method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},
    cache:'no-store',signal:controller.signal,body:JSON.stringify(payload)
  });
  const result=await response.json();
  if(!response.ok)throw Object.assign(new Error('Booking request failed'),{status:response.status,code:result?.error?.code});
  if(!result?.data?.id||!['NEW','CONFIRMED','CANCELLED'].includes(result.data.status))throw new Error('Invalid booking response');
  return result.data;
  } finally {clearTimeout(timer);}
}
export const validReceipt=value=>!!value&&typeof value.id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value.id)&&typeof value.statusToken==='string'&&/^[a-f0-9]{64}$/.test(value.statusToken);
const receiptKey='baran.booking.receipt.v1';
// Только обезличенный идентификатор и токен последней заявки в рамках вкладки.
export function saveReceipt(value,storage){
  if(!validReceipt(value))return false;
  try{(storage??globalThis.sessionStorage).setItem(receiptKey,JSON.stringify({id:value.id,statusToken:value.statusToken}));return true;}catch{return false;}
}
export function loadReceipt(storage){
  try{const value=JSON.parse((storage??globalThis.sessionStorage).getItem(receiptKey)||'null');return validReceipt(value)?{id:value.id,statusToken:value.statusToken}:null;}catch{return null;}
}
export function clearReceipt(storage){
  try{(storage??globalThis.sessionStorage).removeItem(receiptKey);}catch{}
}
export async function fetchBookingStatus(receipt,signal,fetcher=fetch){
  if(!validReceipt(receipt))throw new Error('Invalid receipt');
  const response=await fetcher('/api/v1/bookings/'+encodeURIComponent(receipt.id)+'/status',{
    headers:{Authorization:'Bearer '+receipt.statusToken},cache:'no-store',signal
  });
  const result=await response.json();
  if(!response.ok)throw Object.assign(new Error('Booking status unavailable'),{status:response.status});
  if(result?.data?.id!==receipt.id||!['NEW','CONFIRMED','CANCELLED'].includes(result.data.status))throw new Error('Invalid booking status');
  return result.data;
}
