import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadProfile } from '../../scripts/db/environment.cjs';
import { verifiedConnection } from '../../scripts/db/connection.cjs';

test('GiST: cleanup, adjacency, cancellation, different tables and concurrent writes', {timeout:30000}, async()=>{
  const cfg=loadProfile('test');
  const c=await verifiedConnection(cfg);
  const d=await verifiedConnection(cfg);
  const hall=randomUUID(), table=randomUUID(), other=randomUUID();
  const insert=(client,id,t,start,end,block)=>client.query(
    'INSERT INTO "TableOccupancy" (id,"tableId",type,"startsAt","endsAt","blockedUntil","updatedAt") VALUES ($1,$2,\'BLOCKED\',$3,$4,$5,now())',
    [id,t,start,end,block]);
  const start='2040-01-01T11:00:00Z',end='2040-01-01T12:30:00Z',block='2040-01-01T12:45:00Z',next='2040-01-01T14:00:00Z';
  try {
    await c.query('INSERT INTO "Hall" (id,name,"updatedAt") VALUES ($1,$2,now())',[hall,'test-'+hall]);
    await c.query('INSERT INTO "Table" (id,"hallId",number,capacity,"updatedAt") VALUES ($1,$3,\'1\',4,now()), ($2,$3,\'2\',4,now())',[table,other,hall]);
    const first=randomUUID();
    await insert(c,first,table,start,end,block);
    await assert.rejects(insert(c,randomUUID(),table,end,next,next),{code:'23P01'});
    await insert(c,randomUUID(),table,block,next,next);
    await insert(c,randomUUID(),other,start,end,block);
    await c.query('UPDATE "TableOccupancy" SET "cancelledAt"=now() WHERE id=$1',[first]);
    await insert(c,randomUUID(),table,start,end,block);
    const a=insert(c,randomUUID(),table,'2040-01-02T11:00:00Z','2040-01-02T12:30:00Z','2040-01-02T12:45:00Z');
    const b=insert(d,randomUUID(),table,'2040-01-02T11:00:00Z','2040-01-02T12:30:00Z','2040-01-02T12:45:00Z');
    const results=await Promise.allSettled([a,b]);
    assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(results.find(x=>x.status==='rejected').reason.code,'23P01');
  } finally {
    try { await c.query('DELETE FROM "TableOccupancy" WHERE "tableId" IN ($1,$2)',[table,other]);
      await c.query('DELETE FROM "Table" WHERE "hallId"=$1',[hall]);
      await c.query('DELETE FROM "Hall" WHERE id=$1',[hall]); }
    finally { await Promise.all([c.end(),d.end()]); }
  }
});
