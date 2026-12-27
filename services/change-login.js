'use strict';
const { normalizeUsername } = require('./passwords');
function fail(message) { const error = new Error(message); error.publicMessage = message; throw error; }
async function changeLogin(client,current,next) {
  if (normalizeUsername(current)!==current || !current || normalizeUsername(next)!==next || !next || next.length<6) fail('Invalid login format');
  if (current===next) fail('New login must differ from current login');
  try {
    await client.$transaction(async tx=>{
      const user=await tx.employee.findUnique({where:{username:current}});
      if (!user || user.role!=='OWNER') fail('Current owner login not found');
      if (await tx.employee.findUnique({where:{username:next}})) fail('New login already exists');
      await tx.employee.update({where:{id:user.id},data:{username:next,authVersion:{increment:1}}});
      await tx.adminAuditEvent.create({data:{employeeId:user.id,action:'OWNER_USERNAME_CHANGED'}});
    },{isolationLevel:'Serializable'});
  } catch(error) {
    if(error.code==='P2002') fail('New login already exists');
    if(error.code==='P2004') fail('Database rejected the login format. Apply the latest migration first.');
    if(error.code==='P2034') fail('Concurrent change detected; retry');
    throw error;
  }
}
module.exports={changeLogin};
