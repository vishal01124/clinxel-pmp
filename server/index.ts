import './db/config.js';
import { closeDatabase, databaseKind, initializeDatabase, withTransaction } from './db/connection.js';
import { initSchema } from './db/schema.js';
import { seedDatabaseIfEmpty } from './db/seed.js';
import { createApp } from './app.js';

async function main() {
  // Existing role switching is a demonstration mechanism, not real authentication.
  // Fail closed for public/production use until independently validated auth and
  // study/site authorization are implemented.
  if (!['local-demo', 'cloud-staging'].includes(process.env.PMP_MODE || '')) {
    throw new Error('Explicit PMP_MODE=local-demo or cloud-staging is required.');
  }
  initializeDatabase();
  const kind = databaseKind();
  if ((process.env.PMP_MODE === 'cloud-staging') !== (kind === 'postgres')) {
    throw new Error('Requested staging mode does not match database type.');
  }
  await initSchema();
  if (kind === 'sqlite') await withTransaction(seedDatabaseIfEmpty);
  const app = createApp();
  const port = Number(process.env.PORT || 3001);
  const server = app.listen(port, '127.0.0.1', () =>
    console.log('CLINXEL TEST-ONLY server listening on loopback (' + kind + ').'));
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => server.close(() => { void closeDatabase().finally(() => process.exit()); }));
  }
}
main().catch(() => {
  console.error('CLINXEL startup failed. Verify mode, schema, and credentials.');
  process.exitCode = 1;
  void closeDatabase();
});
