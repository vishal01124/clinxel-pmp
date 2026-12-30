import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { PGlite } from '@electric-sql/pglite';
import { createEdgeApp } from '../server/edge.js';
import { resolveEdgeUser } from '../server/middleware/auth.js';
import { createApp } from '../server/app.js';
import { closeDatabase, getDb, postgresSql, useTestDatabase, validateClinxelDatabaseUrl, withTransaction } from '../server/db/connection.js';
import { initSchema } from '../server/db/schema.js';
import { seedStagingConfiguration } from '../server/db/stagingSeed.js';

test('database target guard and placeholders', () => {
  assert.throws(() => validateClinxelDatabaseUrl('postgresql://postgres.evtbgljzklntydjgwqtc:[YOUR-DATABASE-PASSWORD]@aws-1-eu-west-2.pooler.supabase.com:5432/postgres'));
  assert.throws(() => validateClinxelDatabaseUrl('postgresql://postgres.wrong:dummy@aws-1-eu-west-2.pooler.supabase.com:5432/postgres'));
  assert.throws(() => validateClinxelDatabaseUrl('postgresql://postgres.evtbgljzklntydjgwqtc:test@aws-1-eu-west-2.pooler.supabase.com:5432/postgres',true));
  assert.equal(validateClinxelDatabaseUrl('postgresql://clinxel_edge_runtime.evtbgljzklntydjgwqtc:test@aws-1-eu-west-2.pooler.supabase.com:6543/postgres',true).port,'6543');
  assert.equal(postgresSql("SELECT '?', ?, ?"), "SELECT '?', $1, $2");
});

test('isolated PostgreSQL schema, API reads, linked write workflows and rollback', async () => {
  process.env.NODE_ENV = 'test';
  const pg = new PGlite();
  await pg.waitReady;
  const executor = {
    query: async (sql: string, params: unknown[]) => (await pg.query<Record<string,unknown>>(postgresSql(sql), params)).rows,
    exec: async (sql: string) => { await pg.exec(sql); },
  };
  useTestDatabase({
    kind: 'postgres', ...executor,
    transaction: async fn => {
      await pg.exec('BEGIN; SET LOCAL search_path TO clinxel_pmp, pg_catalog;');
      try { const value = await fn(executor); await pg.exec('COMMIT'); return value; }
      catch (e) { await pg.exec('ROLLBACK'); throw e; }
    },
    close: () => pg.close(),
  });
  let server: ReturnType<ReturnType<typeof createApp>['listen']> | undefined;
  try {
    await initSchema();
    await initSchema();
    await pg.exec('SET search_path TO clinxel_pmp, pg_catalog;');
    const db = getDb();
    const tables = await db.prepare(`SELECT count(*)::integer AS n FROM pg_class c
      JOIN pg_namespace s ON s.oid=c.relnamespace WHERE s.nspname='clinxel_pmp'
      AND c.relkind='r' AND c.relrowsecurity`).get();
    assert.equal(tables?.n, 28);
    await seedStagingConfiguration();
    await assert.rejects(seedStagingConfiguration);
    server = createApp().listen(0,'127.0.0.1'); await once(server,'listening');
    const address = server.address() as {port:number};
    const base = 'http://127.0.0.1:' + address.port + '/api';
    const api = async (route:string, body?:Record<string,unknown>, expected=200) => {
      const res = await fetch(base + route, body ? {method:'POST',headers:{'content-type':'application/json','x-user-id':'USR-01'},body:JSON.stringify(body)} : {headers:{'x-user-id':'USR-01'}});
      const result = await res.json();
      assert.equal(res.status,expected,route+' '+JSON.stringify(result));
      return result;
    };
    for (const route of ['/health','/users','/study-config','/phase0/rtm','/dashboard','/sites','/participants','/followups','/queries','/safety','/devices/ifu','/monitoring','/deviations','/documents','/locks','/audit-trail','/reports/summary']) await api(route);
    const site = await api('/sites',{site_code:'TEST01',hospital_name:'Synthetic test site',city:'Test city',state:'Test state',pi_name:'Test investigator',status:'Active'},201);
    const participant = await api('/participants',{site_id:site.id,initials:'ZZ',age:55,gender:'Male',full_name:'Synthetic participant',primary_phone:'0000000000',consent_date:'2026-01-01',implantation_date:'2026-01-01'},201);
    const visits = await db.prepare('SELECT id FROM visits WHERE participant_record_id = ? ORDER BY visit_number').all(participant.id);
    assert.equal(visits.length,8);
    const visitId = String(visits[1].id);
    await api('/followups/'+visitId+'/calls',{outcome:'Contacted',notes:'Synthetic contact'},201);
    await api('/visits/'+visitId+'/ecrf/VITALS',{data:{systolic_bp:55,diastolic_bp:40,pulse_rate:75},status:'Submitted',visitMode:'Telephone'});
    const forms = await api('/visits/'+visitId+'/ecrf');
    assert.equal(forms.forms.length,1);
    assert.equal(forms.queries.length,1);
    const q = await api('/queries',{site_id:site.id,participant_record_id:participant.id,visit_id:visitId,description:'Synthetic manual query'},201);
    await api('/queries/'+q.id+'/respond',{message:'Test correction'});
    await api('/queries/'+q.id+'/close',{});
    await api('/participants/'+participant.id+'/profile');
    const query = await db.prepare('SELECT status FROM queries WHERE id = ?').get(q.id);
    assert.equal(query?.status,'Closed');
    await assert.rejects(withTransaction(async () => {
      await db.prepare('UPDATE sites SET city = ? WHERE id = ?').run('Rollback',site.id);
      throw new Error('rollback check');
    }));
    assert.equal((await db.prepare('SELECT city FROM sites WHERE id = ?').get(site.id))?.city,'Test city');
    await assert.rejects(db.prepare("DELETE FROM audit_trail").run());
    assert.ok(Number((await db.prepare('SELECT COUNT(*) AS n FROM audit_trail').get())?.n)>0);
    const invalid = await fetch(base+'/participants',{headers:{'x-user-id':'does-not-exist'}});
    assert.equal(invalid.status,401);
    // Only the immutable allowlisted Supabase UUID can enter public hosted staging.
    const operator = '11111111-1111-4111-8111-111111111111';
    process.env.PMP_MODE = 'edge-staging';
    process.env.CLINXEL_STAGING_OPERATOR_ID = operator;
    process.env.SUPABASE_ANON_KEY = 'sb_publishable_test-key';
    const originalFetch = globalThis.fetch;
    const mockAuth = async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/auth/v1/user')) {
        assert.equal(String(input), 'https://evtbgljzklntydjgwqtc.supabase.co/auth/v1/user');
        const token = new Headers(init?.headers).get('authorization');
        return Response.json({id:token === 'Bearer staging-token' ? operator : 'other-user', email_confirmed_at:'2026-01-01'});
      }
      return originalFetch(input,init);
    };
    globalThis.fetch = mockAuth;
    let edgeServer;
    try {
      await db.prepare("INSERT INTO users (id,username,full_name,email,role,organization,can_access_pii,permissions_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(operator,'edge-test','Edge Operator','edge-test@example.invalid','System Administrator','Test',0,'["create","edit"]','2026-01-01');
      edgeServer = createEdgeApp().listen(0,'127.0.0.1'); await once(edgeServer,'listening');
      const edgeBase = 'http://127.0.0.1:' + (edgeServer.address() as {port:number}).port + '/clinxel-api';
      assert.equal((await fetch(edgeBase+'/health')).status,200);
      assert.equal((await fetch(edgeBase+'/api/users',{headers:{'x-user-id':'USR-01'}})).status,401);
      assert.equal((await fetch(edgeBase+'/api/users',{headers:{Authorization:'Bearer other-token'}})).status,401);
      assert.equal((await fetch(edgeBase+'/api/users',{headers:{Authorization:'Bearer staging-token',Origin:'https://example.org'}})).status,403);
      const secure = await fetch(edgeBase+'/api/users',{headers:{Authorization:'Bearer staging-token','x-user-id':'USR-01'}});
      assert.equal(secure.status,200);
      assert.equal((await secure.json()).currentUser.id,operator);
      assert.equal((await fetch(edgeBase+'/api/auth/switch',{method:'POST',headers:{Authorization:'Bearer staging-token','Content-Type':'application/json'},body:JSON.stringify({userId:'USR-01'})})).status,403);
      assert.equal((await fetch(edgeBase+'/api/dashboard',{headers:{Authorization:'Bearer staging-token'}})).status,200);
      assert.equal(await resolveEdgeUser(undefined),null);
    } finally {
      globalThis.fetch = originalFetch;
      delete process.env.PMP_MODE; delete process.env.CLINXEL_STAGING_OPERATOR_ID; delete process.env.SUPABASE_ANON_KEY;
      if (edgeServer) await new Promise<void>(resolve=>edgeServer!.close(()=>resolve()));
    }
  } finally {
    if (server) await new Promise<void>(resolve=>server!.close(()=>resolve()));
    await closeDatabase();
  }
});
