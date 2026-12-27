import { spawnSync } from 'node:child_process';
import { loadProfile } from './db/environment.cjs';
import { verifiedConnection } from './db/connection.cjs';
try {
  const config = loadProfile('test');
  const connection = await verifiedConnection(config);
  await connection.end();
  const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', 'tests/db/*.test.mjs'], {
    env: { ...process.env, NODE_ENV:'test', APP_ENV:'test' }, stdio: 'inherit'
  });
  process.exitCode = result.status ?? 1;
} catch {
  console.error('DB test refused: verified test environment required.');
  process.exitCode = 1;
}
