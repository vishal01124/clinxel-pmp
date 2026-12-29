import './config.js';
import { closeDatabase, databaseKind, getDb, initializeDatabase } from './connection.js';
import { initSchema } from './schema.js';
import { seedStagingConfiguration } from './stagingSeed.js';

async function main() {
  initializeDatabase();
  if (databaseKind() !== 'postgres') throw new Error('Setup requires the approved CLINXEL PostgreSQL project.');
  await initSchema();
  const db = getDb();
  const stats = await db.prepare(`SELECT count(*)::integer AS total, count(*) FILTER (WHERE c.relrowsecurity)::integer AS protected
      FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='clinxel_pmp' AND c.relkind='r'`).get();
  if (Number(stats?.total) !== 28 || Number(stats?.protected) !== 28)
    throw new Error('Unexpected schema state: expected all 28 clinical tables with RLS enabled.');
  if (process.argv.includes('--seed-staging')) await seedStagingConfiguration();
  console.log('Verified CLINXEL PostgreSQL schema: 28 tables, RLS enabled. No existing patient data imported.');
}
main().catch(() => {
  console.error('CLINXEL database setup failed. Check project-specific credentials, TLS, and database permissions. No credentials printed.');
  process.exitCode = 1;
}).finally(closeDatabase);
