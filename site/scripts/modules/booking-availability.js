// В рабочем режиме данные приходят только с сервера; при ошибке не подменяем их демоданными.
export async function fetchAvailability({date,time,guests},signal,fetcher=fetch){
  const query=new URLSearchParams();
  if(date)query.set('date',date);
  if(time)query.set('time',time);
  if(guests)query.set('guests',guests);
  const response=await fetcher('/api/v1/booking/availability?'+query,{cache:'no-store',signal});
  if(!response.ok)throw new Error('Booking availability unavailable');
  const {data}=await response.json();
  if(!data||!Array.isArray(data.slots)||!Array.isArray(data.tables)||typeof data.enabled!=='boolean'||typeof data.acceptingBookings!=='boolean')throw new Error('Invalid booking availability');
  return data;
}
