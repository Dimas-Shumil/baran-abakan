import test from 'node:test';
import assert from 'node:assert/strict';
import passwords from '../services/passwords.js';
import service from '../services/change-login.js';
const {normalizeUsername}=passwords;
test('Printable ASCII, case and legacy lengths',()=>{
 for(const value of ['abc','owner','AbC#123','test@example.test','!#$%&()*+,-./:;<=>?@[\\]^_`{|}~','x'.repeat(64)]) assert.equal(normalizeUsername(value),value);
 for(const value of ['ab','x'.repeat(65),' abc','abc ','abc\n','abc\t','abc\0','abc\u007f','abc\u200b',null]) assert.equal(normalizeUsername(value),null);
});
test('Rename preserves password and role, increments auth version, audits',async()=>{
 const owner={id:'1',username:'new_login',role:'OWNER',passwordHash:'unchanged',authVersion:1};
 const audits=[];
 const tx={employee:{findUnique:async({where})=>where.username===owner.username?owner:null,update:async({data})=>{owner.username=data.username;owner.authVersion+=data.authVersion.increment;}},adminAuditEvent:{create:async({data})=>audits.push(data)}};
 const client={$transaction:async(fn,options)=>{assert.equal(options.isolationLevel,'Serializable');return fn(tx);}};
 await service.changeLogin(client,'new_login','New#Login@!');
 assert.equal(owner.username,'New#Login@!');assert.equal(owner.passwordHash,'unchanged');assert.equal(owner.role,'OWNER');assert.equal(owner.authVersion,2);assert.equal(audits[0].action,'OWNER_USERNAME_CHANGED');
 await assert.rejects(service.changeLogin(client,'new_login','Other#Login'),/not found/);
 await assert.rejects(service.changeLogin(client,owner.username,'short'),/Invalid/);
});
