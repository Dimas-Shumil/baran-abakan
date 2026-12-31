import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
const require=createRequire(import.meta.url);
const {createApp}=require('../app');
const {readConfig}=require('../config/env');
const {hashPassword,verifyPassword,normalizeUsername}=require('../services/passwords');
const {canAccess,equalToken}=require('../middleware/admin-auth');
const secret=randomBytes(32).toString('hex');
const devUrl='postgresql://limerick_baran:dummy@127.0.0.1:5432/limerick_baran';
const origin='http://localhost:3000';
const password='Unique test password 2026';
const logger={info(){},error(){}};
function mockClient(employees) {
  const rows=new Map(), audits=[], buckets=new Map();
  const client={rows,audits,buckets,
    adminLoginThrottle:{
      deleteMany:async({where})=>{for(const [key,row] of buckets)if(row.expiresAt<=where.expiresAt.lte)buckets.delete(key);},
      update:async({where,data})=>{buckets.set(where.key,structuredClone(data));}
    },
    $queryRaw:async(_strings,key,expiresAt)=>{
      if(!buckets.has(key))buckets.set(key,{count:0,expiresAt});
      return [structuredClone(buckets.get(key))];
    },
    $transaction:async fn=>fn(client),
    employee:{findUnique:async({where})=>employees.find(e=>e.id===where.id||e.username===where.username)||null},
    adminSession:{
      findUnique:async({where})=>structuredClone(rows.get(where.id)||null),
      upsert:async({where,create,update})=>{
        rows.set(where.id,structuredClone(rows.has(where.id)?{...rows.get(where.id),...update}:create));
      },
      updateMany:async({where,data})=>{const row=rows.get(where.id);if(row&&row.expiresAt>where.expiresAt.gt)rows.set(where.id,{...row,...data});},
      deleteMany:async({where})=>{if(where.id)rows.delete(where.id);else for(const [id,row] of rows)if(row.expiresAt<=where.expiresAt.lte)rows.delete(id);}
    },
    adminAuditEvent:{create:async({data})=>audits.push(data)}
  };
  return client;
}
async function fixture({secure=false}={}) {
  const hash=await hashPassword(password);
  const employees=['OWNER','MANAGER','ADMIN'].map((role,i)=>({id:'id-'+i,username:role.toLowerCase(),displayName:i===0?'<Owner>':role,role,active:true,authVersion:1,passwordHash:hash}));
  const client=mockClient(employees);
  const config=readConfig({NODE_ENV:secure?'production':'development',APP_ENV:secure?'production':'development',PORT:'3000',DATABASE_URL:devUrl,AUTH_SESSION_SECRET:secret,AUTH_ORIGIN:secure?'https://restaurant.example':origin},{adminPreview:true});
  assert.equal(config.adminPreview,false);
  const app=createApp({config,database:{client},logger});
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const site=config.auth.origin;
  const host=new URL(site).host;
  const request=(url,{headers={},method='GET',body}={})=>new Promise((resolve,reject)=>{
    const req=http.request(base+url,{method,headers:{Host:host,...(secure?{'X-Forwarded-Proto':'https'}:{}),...headers,...(body?{'Content-Length':Buffer.byteLength(body)}:{})}},res=>{
      const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>{
        const h=new Headers();for(const [key,value] of Object.entries(res.headers))for(const item of Array.isArray(value)?value:[value])if(item!==undefined)h.append(key,item);
        resolve(new Response([204,304].includes(res.statusCode)?null:Buffer.concat(chunks),{status:res.statusCode,headers:h}));
      });
    });req.on('error',reject);req.end(body);
  });
  const stop=()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
  return {client,employees,request,site,stop};
}
const cookie=r=>r.headers.get('set-cookie')?.split(';')[0];
async function login(f,username) {
  const c=await f.request('/api/v1/admin/auth/csrf');
  assert.equal(c.status,200);const anonymous=cookie(c);const {csrf}=await c.json();
  const response=await f.request('/api/v1/admin/auth/login',{method:'POST',headers:{Cookie:anonymous,Origin:f.site,'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({username,password})});
  assert.equal(response.status,200);const authCookie=cookie(response);assert.notEqual(authCookie,anonymous);
  const data=await response.json();return {anonymous,authCookie,csrf:data.csrf,user:data.user,response};
}
test('Argon2id salt, wrong passwords and malformed hashes',async()=>{
 const a=await hashPassword(password),b=await hashPassword(password);
 assert.notEqual(a,b);assert.match(a,/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
 assert.equal(await verifyPassword(password,a),true);
 assert.equal(await verifyPassword('wrong',a),false);
 assert.equal(await verifyPassword(password,null),false);
 assert.equal(await verifyPassword(password,a+'!'),false);
 await assert.rejects(hashPassword('short'));
 assert.equal(normalizeUsername('Owner.Name'),'Owner.Name');
 assert.equal(normalizeUsername('  Owner.Name '),null);
 assert.equal(normalizeUsername('bad / user'),null);
});
test('Role matrix and CSRF equality',()=>{
 assert.equal(canAccess('OWNER','users'),true);assert.equal(canAccess('MANAGER','users'),false);
 assert.equal(canAccess('MANAGER','audit'),true);assert.equal(canAccess('ADMIN','bookings'),true);
 assert.equal(canAccess('ADMIN','settings'),false);assert.equal(canAccess('UNKNOWN','dashboard'),false);
 const a=randomBytes(32).toString('base64url');assert.equal(equalToken(a,a),true);assert.equal(equalToken(a,'x'.repeat(43)),false);

});
test('Real auth gates HTML and assets, rotates session/CSRF, enforces roles and revokes sessions',async()=>{
 const f=await fixture();
 try{
  assert.equal((await f.request('/admin')).status,303);
  assert.equal((await f.request('/admin')).headers.get('location'),'/admin/login');
  assert.equal((await f.request('/site/scripts/admin/main.js')).status,404);
  assert.equal((await f.request('/site/scripts/admin/auth-shell.js')).status,401);
  const loginPage=await f.request('/admin/login');
  assert.equal(loginPage.status,200);
  const html=await loginPage.text();
  assert.match(html,/href="\/"[^>]*>Вернуться на сайт/);
  assert.match(html,/name="password" type="password" autocomplete="current-password"/);
  assert.match(html,/type="button"[^>]*data-password-toggle[^>]*hidden/);
  assert.match(html,/src="\/site\/scripts\/admin\/auth-login\.js"/);
  const loginScript=await f.request('/site/scripts/admin/auth-login.js');
  assert.equal(loginScript.status,200);
  assert.match(loginScript.headers.get('cache-control'),/no-store/);
  assert.equal((await f.request('/site/scripts/admin/auth-login.js',{headers:{Host:'evil.example'}})).status,403);

  assert.equal((await f.request('/admin-pages/auth-shell.html')).status,404);
  assert.equal((await f.request('/api/v1/admin/auth/session')).status,401);
  assert.equal((await f.request('/admin',{headers:{Host:'evil.example'}})).status,403);
  const preliminary=await f.request('/api/v1/admin/auth/csrf');
  const anon=cookie(preliminary), {csrf}=await preliminary.json();
  const loginBody=JSON.stringify({username:'owner',password});
  for(const headers of [{Cookie:anon,Origin:f.site,'X-CSRF-Token':'wrong'},{Cookie:anon,Origin:'https://evil.example','X-CSRF-Token':csrf}]){
    assert.equal((await f.request('/api/v1/admin/auth/login',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:loginBody})).status,403);
  }
  const owner=await login(f,'owner');
  assert.match(owner.response.headers.get('set-cookie'),/HttpOnly/i);
  assert.match(owner.response.headers.get('set-cookie'),/SameSite=Strict/i);
  assert.doesNotMatch(owner.response.headers.get('set-cookie'),/Domain=/i);
  assert.equal((await f.request('/api/v1/admin/auth/session',{headers:{Cookie:owner.anonymous}})).status,401);
  const page=await f.request('/admin/users',{headers:{Cookie:owner.authCookie}});
  assert.equal(page.status,200);assert.equal(page.headers.get('cache-control'),'no-store');
  const markup=await page.text();assert.match(markup,/&lt;Owner&gt;/);assert.doesNotMatch(markup,/id="new-count"|makeDemo/);
  const admin=await login(f,'admin');
  assert.equal((await f.request('/admin/calendar',{headers:{Cookie:admin.authCookie}})).status,200);
  assert.equal((await f.request('/admin/users',{headers:{Cookie:admin.authCookie}})).status,403);
  assert.equal((await f.request('/admin/settings',{headers:{Cookie:admin.authCookie}})).status,403);
  const adminPage=await (await f.request('/admin',{headers:{Cookie:admin.authCookie}})).text();
  assert.doesNotMatch(adminPage,/data-nav="users"|data-nav="settings"|data-nav="events"/);
  const manager=await login(f,'manager');
  assert.equal((await f.request('/admin/audit',{headers:{Cookie:manager.authCookie}})).status,200);
  assert.equal((await f.request('/admin/users',{headers:{Cookie:manager.authCookie}})).status,403);
  f.employees[1].authVersion++;
  assert.equal((await f.request('/api/v1/admin/auth/session',{headers:{Cookie:manager.authCookie}})).status,401);
  f.employees[2].active=false;
  assert.equal((await f.request('/api/v1/admin/auth/session',{headers:{Cookie:admin.authCookie}})).status,401);
  const rawId=decodeURIComponent(owner.authCookie.split('=')[1]).slice(2).split('.')[0];
  assert.ok(f.client.rows.has(createHash('sha256').update(rawId).digest('hex')));
  const logout=await f.request('/api/v1/admin/auth/logout',{method:'POST',headers:{Cookie:owner.authCookie,Origin:f.site,'X-CSRF-Token':owner.csrf,'Content-Type':'application/json'},body:'{}'});
  assert.equal(logout.status,204);
  assert.equal((await f.request('/api/v1/admin/auth/session',{headers:{Cookie:owner.authCookie}})).status,401);
  assert.ok(f.client.audits.some(e=>e.action==='LOGIN_SUCCESS'));assert.ok(f.client.audits.some(e=>e.action==='LOGOUT'));
 }finally{await f.stop();}
});
test('Production auth requires HTTPS and secure host-only cookie',async()=>{
 const f=await fixture({secure:true});
 try {
  const insecure=await f.request('/admin/login',{headers:{'X-Forwarded-Proto':'http'}});
  assert.equal(insecure.status,403);
  const owner=await login(f,'owner');
  assert.match(owner.response.headers.get('set-cookie'),/^__Host-limerick_baran\.sid=/);
  assert.match(owner.response.headers.get('set-cookie'),/; Secure/i);
  assert.doesNotMatch(owner.response.headers.get('set-cookie'),/Domain=/i);
 }finally{await f.stop();}
});

test('Local auth setup preserves existing values and refuses incomplete or non-development configuration',()=>{
 const {configureLocalAuth}=require('../scripts/configure-local-auth.cjs');
 const original='NODE_ENV=development\nAPP_ENV=development\nPORT=3000\nDATABASE_URL='+devUrl+'\nAUTH_SESSION_SECRET=\nAUTH_ORIGIN=\n';
 const configured=configureLocalAuth(original,secret);
 assert.match(configured,/AUTH_ORIGIN=http:\/\/localhost:3000/);
 assert.equal(configureLocalAuth(configured,randomBytes(32).toString('hex')),configured);
 assert.throws(()=>configureLocalAuth(original.replace('AUTH_SESSION_SECRET=','AUTH_SESSION_SECRET='+secret)));
 assert.throws(()=>configureLocalAuth(original.replaceAll('development','production')));
});

test('Special-character owner login through real auth route',async()=>{
 const f=await fixture();
 try {
  const username='Test#Owner+@example.test!&';
  f.employees[0].username=username;
  const result=await login(f,username);
  assert.equal(result.user.id,f.employees[0].id);
  assert.equal(result.user.role,'OWNER');
  assert.equal(Object.hasOwn(result.user,'username'),false);
 } finally { await f.stop(); }
});

test('Browser form: same-origin referrer policy, friendly credential errors, rejected CSRF and recovery',async()=>{
 const f=await fixture();
 try{
  const open=await f.request('/admin/login');
  assert.equal(open.status,200);
  assert.equal(open.headers.get('referrer-policy'),'same-origin');
  assert.equal((await f.request('/')).headers.get('referrer-policy'),'no-referrer');
  const html=await open.text();
  const csrf=html.match(/name="csrf" value="([^"]+)"/)[1];
  const initialCookie=cookie(open);
  const post=(username,pass,token,origin=f.site,session=initialCookie,url='/api/v1/admin/auth/login')=>f.request(url,{
   method:'POST',headers:{Cookie:session,Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},
   body:new URLSearchParams({username,password:pass,csrf:token}).toString()
  });
  const denied=await post('owner',password,csrf,'null');
  assert.equal(denied.status,403);
  const deniedHtml=await denied.text();
  assert.match(deniedHtml,/Не удалось отправить форму/);
  assert.match(deniedHtml,/href="\/admin\/login"/);
  assert.doesNotMatch(deniedHtml,/name="csrf"/);
  assert.equal((await post('owner',password,'invalid')).status,403);
  assert.equal((await post('owner',password,csrf,'https://evil.example')).status,403);
  assert.ok(!f.client.audits.some(a=>a.action==='LOGIN_SUCCESS'||a.action==='LOGIN_FAILED'));
  const wrongLogin=await post('nonexistent',password,csrf);
  assert.equal(wrongLogin.status,401);
  assert.equal(wrongLogin.headers.get('referrer-policy'),'same-origin');
  assert.match(await wrongLogin.text(),/Неверный логин или пароль/);
  const wrongPassword=await post('owner','invalid password',csrf);
  assert.equal(wrongPassword.status,401);
  assert.match(await wrongPassword.text(),/Неверный логин или пароль/);
  const success=await post('owner',password,csrf);
  assert.equal(success.status,303);
  assert.equal(success.headers.get('location'),'/admin');
  const session=cookie(success);
  const page=await f.request('/admin',{headers:{Cookie:session}});
  assert.equal(page.status,200);
  assert.equal(page.headers.get('referrer-policy'),'same-origin');
  const logoutToken=(await page.text()).match(/name="csrf" value="([^"]+)"/)[1];
  const logout=await post('','',logoutToken,f.site,session,'/api/v1/admin/auth/logout');
  assert.equal(logout.status,303);
  assert.equal(logout.headers.get('location'),'/admin/login');
  assert.equal((await f.request('/api/v1/admin/auth/session',{headers:{Cookie:session}})).status,401);
 }finally{await f.stop();}
});

test('Five failed logins lock a username, including nonexistent usernames and injection-like text',async()=>{
 const f=await fixture();
 try{
  const c=await f.request('/api/v1/admin/auth/csrf'), anonymous=cookie(c), {csrf}=await c.json();
  const post=(username,pass=password)=>f.request('/api/v1/admin/auth/login',{method:'POST',headers:{Cookie:anonymous,Origin:f.site,'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({username,password:pass})});
  for(let i=1;i<=5;i++){
   const r=await post("x'OR'1'='1");
   assert.equal(r.status,i===5?429:401);
   if(i===5)assert.equal(r.headers.get('retry-after'),'900');
  }
  assert.equal((await post("x'OR'1'='1")).status,429);
  for(let i=1;i<=5;i++)assert.equal((await post('owner','wrong')).status,i===5?429:401);
  assert.equal((await post('owner')).status,429);
  assert.equal((await post('manager')).status,200);
  assert.equal(f.client.audits.filter(x=>x.action==='LOGIN_RATE_LIMITED').length,2);
  assert.ok([...f.client.buckets.keys()].every(k=>/^[a-f0-9]{64}$/.test(k)));
 }finally{await f.stop();}
});
test('IP limit covers CSRF failures, rotated cookies and spoofed forwarded headers in development',async()=>{
 const f=await fixture();
 try{
  for(let i=1;i<=16;i++){
   const r=await f.request('/api/v1/admin/auth/login',{method:'POST',headers:{Origin:f.site,'Content-Type':'application/json','X-Forwarded-For':'198.51.100.'+i},body:JSON.stringify({username:'varied-'+i,password})});
   assert.equal(r.status,i===16?429:403);
  }
  assert.equal(f.client.audits.length,0);
 }finally{await f.stop();}
});
test('Throttle database failure fails closed before credential lookup',async()=>{
 const f=await fixture();
 try{
  const c=await f.request('/api/v1/admin/auth/csrf'), anonymous=cookie(c), {csrf}=await c.json();
  f.client.$transaction=async()=>{throw new Error('test failure');};
  const r=await f.request('/api/v1/admin/auth/login',{method:'POST',headers:{Cookie:anonymous,Origin:f.site,'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({username:'owner',password})});
  assert.equal(r.status,503);assert.equal(f.client.audits.length,0);
  assert.doesNotMatch(await r.text(),/test failure/);
 }finally{await f.stop();}
});
