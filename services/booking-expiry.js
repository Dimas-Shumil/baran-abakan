'use strict';
const {createBookingService}=require('./bookings');
function startBookingExpiry(database,{logger=console,intervalMs=30000}={}) {
  const service=createBookingService(database.client,'');
  let stopped=false,timer,running;
  function tick(){
    if(stopped)return;
    running=(async()=>{
      try{
        if(!await database.ready())return;
        await service.expire();
      }catch{logger.error(JSON.stringify({event:'booking_expiry_failed'}));}
    })().finally(()=>{
      if(!stopped){timer=setTimeout(tick,intervalMs);timer.unref();}
    });
  }
  tick();
  return {async stop(){stopped=true;clearTimeout(timer);await running;}};
}
module.exports={startBookingExpiry};
