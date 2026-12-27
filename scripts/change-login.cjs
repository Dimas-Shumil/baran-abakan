'use strict';
const { createInterface } = require('node:readline/promises');
const { loadProfile } = require('./db/environment.cjs');
const { createDatabase } = require('../config/database');
const { normalizeUsername } = require('../services/passwords');
const { changeLogin } = require('../services/change-login');
async function main() {
  const [profile, flag] = process.argv.slice(2);
  if (flag !== '--apply' || process.argv.length !== 4) throw new Error('Usage: auth:change-login -- profile --apply');
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Interactive terminal required');
  const config = loadProfile(profile);
  if (!config.auth) throw new Error('Auth configuration is required');
  const rl = createInterface({input:process.stdin, output:process.stdout, historySize:0});
  let current, next;
  try {
    current = normalizeUsername(await rl.question('Current login: '));
    next = normalizeUsername(await rl.question('New login (6-64 printable ASCII characters, no spaces): '));
    if (!current || !next || next.length < 6) throw new Error('Invalid login format');
    if ((await rl.question('Apply change? Type YES: ')).trim().toUpperCase() !== 'YES') throw new Error('Cancelled');
  } finally { rl.close(); }
  const db = createDatabase(config);
  try { await db.verify(); await changeLogin(db.client,current,next); console.log('Owner login changed: OK'); }
  finally { await db.close(); }
}
main().catch(error=>{console.error(error.publicMessage || (['Invalid login format','Cancelled','Interactive terminal required','Auth configuration is required','Usage: auth:change-login -- profile --apply'].includes(error.message)?error.message:'Login change failed. Check database configuration and migrations.'));process.exitCode=1;});
