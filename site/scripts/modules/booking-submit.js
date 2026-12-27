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
