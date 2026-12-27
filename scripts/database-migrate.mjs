import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProfile } from './db/environment.cjs';
import { verifiedConnection } from './db/connection.cjs';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  const [action, profile, confirmation, ...extra] = process.argv.slice(2);
  if (!['deploy', 'status'].includes(action) || extra.length ||
      (action === 'deploy' && confirmation !== '--apply') ||
      (action === 'status' && confirmation !== undefined)) throw new Error('Invalid command');
  const config = loadProfile(profile);
  const connection = await verifiedConnection(config);
  await connection.end();
  // Передаём URL только дочернему процессу; не выводим CLI-логи с потенциальными секретами.
  const cli = path.join(path.dirname(require.resolve('prisma/package.json')), 'build/index.js');
  const result = spawnSync(process.execPath, [cli, 'migrate', action], {
    cwd: root, env: { ...process.env, BARAN_MIGRATION_URL: config.database.url },
    encoding: 'utf8', timeout: 120000
  });
  if (result.status !== 0) throw new Error('Migration failed or status not current');
  console.log('Database migration ' + action + ': OK (' + profile + ')');
} catch {
  console.error('Migration operation refused or failed. Check profile, privileges and migration state.');
  process.exitCode = 1;
}
