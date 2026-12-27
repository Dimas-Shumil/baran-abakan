import test from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from '../config/env.js';
import { validateTarget, assertIdentity } from '../config/database-safety.js';

const url = 'postgresql://limerick_baran_test:dummy@127.0.0.1:5432/limerick_baran_test';
test('Test profile accepts only exact role and database', () => {
  assert.equal(readConfig({ NODE_ENV:'test', APP_ENV:'test', DATABASE_URL:url }).database.target,'limerick_baran_test');
  for (const bad of [url.replace('limerick_baran_test:', 'postgres:'), url.replace(/_test$/, ''), url+'?options=abc', url.replace('127.0.0.1','example.org'), url.replace('5432','5433'), url.replace('dummy','')]) {
    assert.throws(() => validateTarget('test',bad), /DATABASE_URL/);
  }
  assert.throws(() => readConfig({ NODE_ENV:'test', APP_ENV:'development', DATABASE_URL:url }), /APP_ENV/);
  assert.throws(() => readConfig({ NODE_ENV:'test', DATABASE_URL:url, DB_POOL_MAX:'0' }), /DB_POOL_MAX/);
  assert.throws(() => readConfig({ NODE_ENV:'production', APP_ENV:'test' }), /APP_ENV/);
});
test('Acceptance uses independent role with production mode', () => {
  const config = readConfig({ NODE_ENV:'production', APP_ENV:'acceptance', DATABASE_URL:url.replaceAll('_test','_acceptance') });
  assert.equal(config.demoEnabled,false);
  assert.equal(config.database.target,'limerick_baran_acceptance');
});
test('Database identity rejects wrong role, privilege and cross-connect', async () => {
  const v={ db:'limerick_baran_test', role:'limerick_baran_test', login:'limerick_baran_test', owner:true, rolcanlogin:true };
  for (const prop of ['rolsuper','rolcreatedb','rolcreaterole','rolreplication','rolbypassrls','memberships']) {
    await assert.rejects(assertIdentity(async()=>[{...v,[prop]:true}],v.db), /mismatch/);
  }
  await assert.rejects(assertIdentity(async()=>[{...v,db:'limerick_baran'}],v.db), /mismatch/);
  await assert.rejects(assertIdentity(async sql=>sql.includes('pg_auth_members')?[v]:[{datname:'limerick_baran'}],v.db), /isolation/);
  await assertIdentity(async sql=>sql.includes('pg_auth_members')?[v]:[],v.db);
});
