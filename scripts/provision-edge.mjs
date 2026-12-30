import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';

const PROJECT = 'evtbgljzklntydjgwqtc';
const ROLE = 'clinxel_edge_runtime';
const SCHEMA = 'clinxel_pmp';
const EXPECTED = ['study_config','users','user_site_assignments','sites','participants','participant_pii',
  'consent_records','eligibility_assessments','visits','ecrf_forms','lesions','device_brands_ifu','implanted_devices',
  'medications','followup_calls','queries','query_messages','adverse_events','clinical_endpoints','incident_reports',
  'protocol_deviations','monitoring_visits','electronic_signatures','documents','database_locks','audit_trail','rtm_items','protocol_discrepancies'];
const READ_ONLY = new Set(['users','user_site_assignments','study_config','device_brands_ifu','rtm_items','documents','electronic_signatures']);
let stage = 'configuration';
let client;
try {
  const uri = new URL(process.env.CLINXEL_DATABASE_URL || '');
  if (uri.protocol !== 'postgresql:' && uri.protocol !== 'postgres:') throw Error();
  if (uri.username !== 'postgres.' + PROJECT || uri.hostname !== 'aws-1-eu-west-2.pooler.supabase.com' ||
      uri.port !== '5432' || uri.pathname !== '/postgres' || !uri.password || /YOUR-DATABASE-PASSWORD|\[.*?\]/.test(uri.password)) throw Error();
  uri.search = '';
  const ca = readFileSync(process.env.PMP_DB_CA_FILE, 'utf8');
  const operatorId = process.env.CLINXEL_STAGING_OPERATOR_ID || '';
  if (operatorId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(operatorId)) throw Error();
  const password = randomBytes(36).toString('hex'); // safe SQL literal characters
  stage = 'connect';
  client = new pg.Client({connectionString:uri.toString(), ssl:{ca,rejectUnauthorized:true}, connectionTimeoutMillis:15000});
  await client.connect();
  stage = 'verify schema';
  await client.query('BEGIN');
  await client.query('SET LOCAL search_path TO pg_catalog');
  const tableRows = (await client.query("SELECT tablename FROM pg_tables WHERE schemaname=$1",[SCHEMA])).rows;
  if (tableRows.length !== EXPECTED.length || !tableRows.every(row=>EXPECTED.includes(row.tablename))) throw Error();
  // Refuse to activate hosted staging against an already populated patient database.
  const patientRows = await client.query('SELECT count(*)::int AS n FROM clinxel_pmp.participants');
  if (Number(patientRows.rows[0].n) !== 0) throw Error();
  stage = 'runtime role';
  const existing = (await client.query('SELECT rolname,rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls,rolinherit FROM pg_roles WHERE rolname=$1',[ROLE])).rows[0];
  if (existing && (existing.rolsuper || existing.rolcreaterole || existing.rolcreatedb || existing.rolreplication || existing.rolbypassrls || existing.rolinherit)) throw Error();
  if (existing) {
    const memberships = await client.query('SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname=$1',[ROLE]);
    if (memberships.rowCount) throw Error();
    await client.query(`ALTER ROLE ${ROLE} WITH LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`);
  } else {
    await client.query(`CREATE ROLE ${ROLE} WITH LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`);
  }
  await client.query(`GRANT USAGE ON SCHEMA ${SCHEMA} TO ${ROLE}`);
  for (const table of EXPECTED) {
    const qualified = SCHEMA + '.' + table;
    await client.query(`REVOKE ALL ON TABLE ${qualified} FROM ${ROLE}`);
    await client.query(`ALTER TABLE ${qualified} ENABLE ROW LEVEL SECURITY`);
    // Role-only policies; anon/authenticated clients remain denied.
    await client.query(`DROP POLICY IF EXISTS clinxel_edge_select ON ${qualified}`);
    await client.query(`DROP POLICY IF EXISTS clinxel_edge_insert ON ${qualified}`);
    await client.query(`DROP POLICY IF EXISTS clinxel_edge_update ON ${qualified}`);
    await client.query(`GRANT SELECT ON TABLE ${qualified} TO ${ROLE}`);
    await client.query(`CREATE POLICY clinxel_edge_select ON ${qualified} FOR SELECT TO ${ROLE} USING (true)`);
    if (!READ_ONLY.has(table)) {
      await client.query(`GRANT INSERT ON TABLE ${qualified} TO ${ROLE}`);
      await client.query(`CREATE POLICY clinxel_edge_insert ON ${qualified} FOR INSERT TO ${ROLE} WITH CHECK (true)`);
      if (table !== 'audit_trail') {
        await client.query(`GRANT UPDATE ON TABLE ${qualified} TO ${ROLE}`);
        await client.query(`CREATE POLICY clinxel_edge_update ON ${qualified} FOR UPDATE TO ${ROLE} USING (true) WITH CHECK (true)`);
      }
    }
  }
  stage = 'operator setup';
  if (operatorId) {
    const found = await client.query('SELECT id FROM auth.users WHERE id=$1::uuid AND email_confirmed_at IS NOT NULL',[operatorId]);
    if (found.rowCount !== 1) throw Error();
    // A single staging administrator, not a clinical-site role. No clinical signing.
    await client.query(`INSERT INTO clinxel_pmp.users
      (id,username,full_name,email,role,organization,mfa_enabled,status,can_access_pii,permissions_json,created_at)
      VALUES ($1,'edge-staging-operator','CLINXEL Staging Operator','edge-operator@example.invalid','System Administrator','Test only',0,'Active',0,$2,$3)
      ON CONFLICT (id) DO NOTHING`,[operatorId,JSON.stringify(['create','edit','review','raise_query','respond_query','close_query','verify_sdv','freeze']),new Date().toISOString()]);
    const row=(await client.query('SELECT role,status FROM clinxel_pmp.users WHERE id=$1',[operatorId])).rows[0];
    if (row?.role !== 'System Administrator'||row?.status !== 'Active') throw Error();
  }
  stage = 'commit';
  await client.query('COMMIT');
  uri.username = ROLE + '.' + PROJECT;
  uri.password = password;
  uri.port = '6543';
  stage = 'write private runtime configuration';
  // Never print the generated password or URL; only CLI reads this temporary file.
  writeFileSync(process.env.CLINXEL_EDGE_SECRET_FILE, [
    'CLINXEL_EDGE_DATABASE_URL=' + uri.toString(),
    'CLINXEL_EDGE_CA_B64=' + Buffer.from(ca).toString('base64'),
    'CLINXEL_STAGING_OPERATOR_ID=' + operatorId,
  ].join('\n')+'\n', {mode:0o600});
  console.log('Approved CLINXEL restricted runtime configured; staging patient table was empty.');
} catch {
  if (client) await client.query('ROLLBACK').catch(()=>{});
  console.error('CLINXEL edge provisioning failed at ' + stage + '. No credentials printed.');
  process.exitCode=1;
} finally {
  if (client) await client.end().catch(()=>{});
}
