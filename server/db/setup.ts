import './config.js';
import { closeDatabase, databaseKind, getDb, initializeDatabase } from './connection.js';
import { initSchema } from './schema.js';
import { seedStagingConfiguration } from './stagingSeed.js';

let stage = 'configuration';

async function main() {
  initializeDatabase();
  if (databaseKind() !== 'postgres') throw new Error('Setup requires the approved CLINXEL PostgreSQL project.');
  stage = 'connection';
  const db = getDb();
  await db.prepare('SELECT 1 AS ok').get();
  console.log('Approved CLINXEL PostgreSQL connection verified over TLS.');
  stage = 'schema initialization';
  await initSchema();
  stage = 'schema verification';
  const stats = await db.prepare(`SELECT count(*)::integer AS total, count(*) FILTER (WHERE c.relrowsecurity)::integer AS protected
      FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='clinxel_pmp' AND c.relkind='r'`).get();
  if (Number(stats?.total) !== 28 || Number(stats?.protected) !== 28)
    throw new Error('Unexpected schema state: expected all 28 clinical tables with RLS enabled.');
  if (process.argv.includes('--seed-staging')) {
    stage = 'optional synthetic staging seed';
    await seedStagingConfiguration();
  }
  console.log('Verified CLINXEL PostgreSQL schema: 28 tables, RLS enabled. No existing patient data imported.');
}
main().catch((error: unknown) => {
  // Only fixed, allowlisted diagnostic labels; never print raw errors or secrets.
  const e = error as { code?: string; message?: string };
  const messages: Record<string, string> = {
    '28P01': 'Database authentication rejected. Check the password in the GitHub secret.',
    '28000': 'Database authentication or pooler tenant rejected. Check the project connection URI.',
    '42501': 'Database permission denied for the requested schema operation.',
    '3D000': 'Database name is invalid.',
    '42601': 'Database SQL syntax rejected.',
    '42P01': 'Expected database table not found.',
    '42703': 'Expected column is missing.',
    '42P07': 'A relation with the requested name already exists.',
    '23505': 'Database uniqueness constraint rejected a write.',
    '23503': 'Database foreign-key constraint rejected a write.',
    'ENOTFOUND': 'Pooler hostname could not be resolved.',
    'ECONNREFUSED': 'Pooler refused the network connection.',
    'ETIMEDOUT': 'Database connection timed out.',
    'ECONNRESET': 'Database connection was reset.',
    'SELF_SIGNED_CERT_IN_CHAIN': 'TLS certificate chain could not be verified.',
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE': 'TLS certificate chain could not be verified.',
    'UNABLE_TO_GET_ISSUER_CERT_LOCALLY': 'TLS issuer certificate could not be verified.',
    'CERT_HAS_EXPIRED': 'TLS certificate has expired.',
    'ERR_TLS_CERT_ALTNAME_INVALID': 'TLS certificate hostname mismatch.',
  };
  const knownMessages = new Set([
    'CLINXEL_DATABASE_URL must contain the actual password, not a placeholder.',
    'Invalid CLINXEL_DATABASE_URL.',
    'Database target is not the approved CLINXEL project/session-pooler. Refusing connection.',
    'Unexpected existing table in CLINXEL schema; refusing to modify it.',
    'Unexpected schema state: expected all 28 clinical tables with RLS enabled.',
    'Staging seed refused: project already has a study configuration.',
  ]);
  const safeMessage = e?.message && knownMessages.has(e.message)
    ? e.message : messages[e?.code || ''] || 'An unclassified error occurred. Check the connection format and project permissions.';
  console.error('CLINXEL setup failed at ' + stage + ': ' + safeMessage + ' No credentials printed.');
  process.exitCode = 1;
}).finally(closeDatabase);
