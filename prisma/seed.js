'use strict';
const { loadProfile } = require('../scripts/db/environment.cjs');
const { createDatabase } = require('../config/database');

async function main() {
  const [profile, confirmation] = process.argv.slice(2);
  if (confirmation !== '--apply') throw new Error('Explicit confirmation required');
  const database = createDatabase(loadProfile(profile));
  try {
    await database.verify();
    await database.client.restaurantSettings.upsert({
      where: { id: 1 }, create: { id: 1, name: 'Баран и бисер' }, update: {}
    });
    console.log('Settings seed: OK');
  } finally { await database.close(); }
}
main().catch(() => { console.error('Seed refused or failed'); process.exitCode = 1; });
