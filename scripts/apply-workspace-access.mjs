import pg from 'pg';
import { readFileSync } from 'node:fs';
import { buildWorkspaceScopeSql, SITE_TABLES } from './workspace-scope.mjs';
import { buildEnterpriseSql } from './enterprise-schema.mjs';
import {buildDemoSql} from './demo-schema.mjs';
import {buildPlatformSql} from './platform-schema.mjs';
import { buildManagementSql } from './management-schema.mjs';
const ref='evtbgljzklntydjgwqtc';
let client, stage='configuration';
try {
  const url=new URL(process.env.CLINXEL_DATABASE_URL || '');
  if (!['postgres:','postgresql:'].includes(url.protocol)||url.hostname!=='aws-1-eu-west-2.pooler.supabase.com'||
      url.username!=='postgres.'+ref||url.port!=='5432'||url.pathname!=='/postgres'||!url.password) throw Error();
  url.search='';
  const operator=process.env.CLINXEL_STAGING_OPERATOR_ID || '';
  if (!/^[a-f0-9-]{36}$/i.test(operator)) throw Error();
  const ca=readFileSync(process.env.PMP_DB_CA_FILE,'utf8');
  stage='connect';
  client=new pg.Client({connectionString:url.toString(),ssl:{ca,rejectUnauthorized:true},connectionTimeoutMillis:15000});
  await client.connect();
  await client.query('BEGIN');
  stage='verify existing project and schema';
  const tables=await client.query("SELECT tablename FROM pg_tables WHERE schemaname='clinxel_pmp'");
  if((tables.rows.filter(r=>!['management_records','cro_organizations'].includes(r.tablename)).length!==28||tables.rowCount>30)||!SITE_TABLES.every(t=>tables.rows.some(r=>r.tablename===t))) throw Error();
  const admin=await client.query("SELECT id FROM clinxel_pmp.users WHERE id=$1 AND status='Active' AND role='System Administrator'",[operator]);
  if(admin.rowCount!==1) throw Error();
  const runtime=await client.query("SELECT rolname FROM pg_roles WHERE rolname='clinxel_edge_runtime' AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb");
  if(runtime.rowCount!==1) throw Error();
  stage='apply workspace policies';
  await client.query(buildWorkspaceScopeSql());
  await client.query(buildManagementSql());
  await client.query(buildEnterpriseSql());
  await client.query(buildPlatformSql());
  await client.query(buildDemoSql());
  const demo=await client.query("SELECT has_schema_privilege('anon','clinxel_demo','USAGE') AS anon, has_schema_privilege('authenticated','clinxel_demo','USAGE') AS browser, has_schema_privilege('clinxel_edge_runtime','clinxel_demo','USAGE') AS runtime");
  if(demo.rows[0].anon||demo.rows[0].browser||!demo.rows[0].runtime)throw Error();
  const policies=await client.query("SELECT count(*)::int n FROM pg_policies WHERE schemaname='clinxel_pmp' AND policyname='clinxel_workspace_scope' AND permissive='RESTRICTIVE'");
  if(policies.rows[0].n!==SITE_TABLES.length) throw Error();
  const verified=await client.query("SELECT clinxel_pmp.clinxel_management_version() AS version, (SELECT count(*)::int FROM clinxel_pmp.management_records WHERE id='study-control') AS control");
  if(verified.rows[0].version!==3||verified.rows[0].control!==1) throw Error();
  // Analysis is private to the verified Edge role; deployment fails if the new
  // projection is publicly executable or its mapping registry lacks RLS.
  const analysis=await client.query(`SELECT
    has_function_privilege('anon','clinxel_platform.analysis_result(text,text)','EXECUTE') AS anon_allowed,
    has_function_privilege('authenticated','clinxel_platform.analysis_result(text,text)','EXECUTE') AS browser_allowed,
    has_function_privilege('clinxel_edge_runtime','clinxel_platform.analysis_result(text,text)','EXECUTE') AS runtime_allowed,
    (SELECT relrowsecurity FROM pg_class WHERE oid='clinxel_platform.analysis_mappings'::regclass) AS mapping_rls`);
  const ar=analysis.rows[0];
  if(ar.anon_allowed||ar.browser_allowed||!ar.runtime_allowed||!ar.mapping_rls) throw Error();
  await client.query('COMMIT');
  console.log('CLINXEL scoped-workspace access policies verified. Existing records retained.');
} catch {
  if(client) await client.query('ROLLBACK').catch(()=>{});
  console.error('CLINXEL workspace access migration failed at '+stage+'. No credentials or records printed.');
  process.exitCode=1;
} finally { if(client) await client.end().catch(()=>{}); }
