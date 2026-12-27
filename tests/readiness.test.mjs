import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../app.js';
import { readConfig } from '../config/env.js';
test('Readiness independent of liveness and hides all DB error details', async () => {
  let state = true;
  const app = createApp({ config:readConfig({}), logger:{ info(){},error(){} },
    database:{ ready:async()=>{if(state==='error')throw new Error('PRIVATE_SECRET');return state;} } });
  const server=app.listen(0,'127.0.0.1'); await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  try {
    assert.equal((await fetch(base+'/ready')).status,200);
    for(const value of [false,'error']){
      state=value;
      const response=await fetch(base+'/ready');
      assert.equal(response.status,503);
      assert.equal(response.headers.get('cache-control'),'no-store');
      assert.deepEqual(await response.json(),{status:'not_ready',service:'limerick-baran'});
      assert.equal((await fetch(base+'/health')).status,200);
    }
    assert.equal((await fetch(base+'/ready',{method:'POST'})).status,405);
  } finally { await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}); }
});
