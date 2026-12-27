'use strict';
const {createHmac}=require('node:crypto');
const WINDOW=15*60*1000;
const ACCOUNT_LIMIT=5, IP_LIMIT=15, ISSUANCE_LIMIT=60;
const seconds=(until,now)=>Math.max(1,Math.ceil((until-now)/1000));
function makePersistentThrottle(client,secret,{clock=Date.now}={}) {
  let lastCleanup=-Infinity;
  // Не сохраняем исходные логины и адреса в таблице ограничений.
  const keyFor=(scope,value)=>createHmac('sha256',secret).update(scope+'\0'+value).digest('hex');
  async function cleanup() {
    const now=clock();
    if(now-lastCleanup<60_000)return;
    lastCleanup=now;
    // Запас в сутки исключает гонку удаления с активным окном.
    await client.adminLoginThrottle.deleteMany({where:{expiresAt:{lte:new Date(now-24*60*60*1000)}}});
  }
  async function locked(scope,value,fn) {
    const key=keyFor(scope,value);
    return client.$transaction(async tx=>{
      // Параметры передаются отдельно от SQL. UPSERT удерживает блокировку строки
      // до конца транзакции, включая проверку пароля для данного логина.
      const [row]=await tx.$queryRaw`INSERT INTO "AdminLoginThrottle" ("key","count","expiresAt")
        VALUES (${key},0,${new Date(0)})
        ON CONFLICT ("key") DO UPDATE SET "key"=EXCLUDED."key"
        RETURNING "count","expiresAt"`;
      const now=clock();
      const until=row.expiresAt.getTime();
      const live=until>now;
      const state={count:live?row.count:0,until:live?until:now+WINDOW};
      const save=(count,expiresAt)=>tx.adminLoginThrottle.update({where:{key},data:{count,expiresAt:new Date(expiresAt)}});
      return fn({tx,state,save,now});
    },{maxWait:3000,timeout:10000});
  }
  async function take(scope,value,limit) {
    await cleanup();
    return locked(scope,value,async({state,save,now})=>{
      if(state.count>=limit)return {allowed:false,retryAfter:seconds(state.until,now)};
      await save(state.count+1,state.until);
      return {allowed:true};
    });
  }
  return {
    takeIp:address=>take('ip',address,IP_LIMIT),
    takeIssuance:address=>take('issuance',address,ISSUANCE_LIMIT),
    async attempt(username,verify) {
      // Не смешиваем отсутствующий/недопустимый логин с реальным логином.
      return locked(username===null?'invalid':'account',username??'',async({tx,state,save,now})=>{
        if(state.count>=ACCOUNT_LIMIT)return {allowed:false,retryAfter:seconds(state.until,now)};
        const employee=await verify(tx);
        if(employee){
          await save(0,0);
          return {allowed:true,employee};
        }
        const count=state.count+1;
        const blocked=count>=ACCOUNT_LIMIT;
        const until=blocked?clock()+WINDOW:state.until;
        await save(count,until);
        await tx.adminAuditEvent.create({data:{action:'LOGIN_FAILED',employeeId:null}});
        if(blocked)await tx.adminAuditEvent.create({data:{action:'LOGIN_RATE_LIMITED',employeeId:null}});
        return blocked?{allowed:false,retryAfter:seconds(until,clock())}:{allowed:true,employee:null};
      });
    }
  };
}
module.exports={makePersistentThrottle,WINDOW,ACCOUNT_LIMIT,IP_LIMIT,ISSUANCE_LIMIT};
