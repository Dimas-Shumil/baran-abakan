'use strict';
const readline = require('node:readline');
const { Writable } = require('node:stream');
const { loadProfile } = require('./db/environment.cjs');
const { createDatabase } = require('../config/database');
const { hashPassword, normalizeUsername, validPassword } = require('../services/passwords');

async function askPasswords() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Interactive terminal required');
  const muted = new Writable({ write(_chunk,_encoding,callback){callback();} });
  const rl = readline.createInterface({input:process.stdin,output:muted,terminal:true,historySize:0});
  let cancelled=false;
  rl.on('SIGINT',()=>{cancelled=true;rl.close();process.exitCode=1;});
  const ask = prompt=>new Promise((resolve,reject)=>{
    const closed=()=>reject(new Error('Input cancelled'));
    rl.once('close',closed);
    process.stdout.write(prompt);
    rl.question('',value=>{rl.removeListener('close',closed);process.stdout.write('\n');resolve(value);});
  });
  try {
    const password=await ask('Password (hidden, at least 12 characters): ');
    if(cancelled||!validPassword(password))throw new Error('Invalid password');
    const again=await ask('Repeat password (hidden): ');
    if(password!==again)throw new Error('Passwords do not match');
    return password;
  } finally { rl.close(); }
}

async function main() {
  const [profile,rawUsername,confirmation] = process.argv.slice(2);
  const username=normalizeUsername(rawUsername);
  if (!username||username.length<6||confirmation!=='--apply'||process.argv.length!==5) throw new Error('Usage: auth:owner -- profile username --apply');
  const config=loadProfile(profile);
  if(!config.auth)throw new Error('Auth configuration is required');
  const database=createDatabase(config);
  try {
    await database.verify();
    if(await database.client.employee.count({where:{role:'OWNER'}}))throw new Error('Owner already exists');
    const passwordHash=await hashPassword(await askPasswords());
    await database.client.$transaction(async tx=>{
      if(await tx.employee.count({where:{role:'OWNER'}}))throw new Error('Owner already exists');
      const user=await tx.employee.create({data:{username,displayName:'Владелец',passwordHash,role:'OWNER'}});
      await tx.adminAuditEvent.create({data:{employeeId:user.id,action:'OWNER_CREATED'}});
    },{isolationLevel:'Serializable'});
    console.log('Owner created: OK');
  } finally { await database.close(); }
}
main().catch(()=>{console.error('Owner creation refused or failed. Check profile, migrations, password and existing owner.');process.exitCode=1;});
