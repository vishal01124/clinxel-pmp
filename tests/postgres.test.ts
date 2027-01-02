import assert from 'node:assert/strict';
import {welch,riskRows,draftFromExcerpt,proportionSampleSize} from '../src/lib/advancedStudy.js';
import { test } from 'node:test';
import { once } from 'node:events';
import { PGlite } from '@electric-sql/pglite';
import { createEdgeApp } from '../server/edge.js';
import { resolveEdgeUser } from '../server/middleware/auth.js';
import { createApp } from '../server/app.js';
import { closeDatabase, currentActorId, getDb, postgresSql, useTestDatabase, validateClinxelDatabaseUrl, withTransaction } from '../server/db/connection.js';
import { initSchema } from '../server/db/schema.js';
import { ELIGIBILITY_CRITERIA } from '../server/services/screeningWorkflow.js';
import { PROTOCOL_FORMS, normalizeDefinition } from '../server/services/protocolForms.js';
import { normalizeStagingForm, requiredForms } from '../server/services/edcWorkflow.js';
import {buildDemoSql} from '../scripts/demo-schema.mjs';
import {buildPlatformSql} from '../scripts/platform-schema.mjs';
import { buildEnterpriseSql } from '../scripts/enterprise-schema.mjs';
import { buildManagementSql } from '../scripts/management-schema.mjs';
import {demoInsights,platformInsights,percent,wilson,sum} from '../src/lib/sponsorInsights.js';
import {demoWorkbookSheets} from '../src/lib/demoEdc.js';
import {chartWorkbook,pmpReportSheets} from '../src/lib/operationalReport.js';
import { buildWorkspaceScopeSql } from '../scripts/workspace-scope.mjs';
import { seedStagingConfiguration } from '../server/db/stagingSeed.js';

test('advanced calculations and draft assistant',()=>{
 const t=welch([{category:'A',n:5,mean:3,variance:1},{category:'B',n:5,mean:1,variance:1}]);
 assert.ok(t&&Math.abs(t.t-3.16227766)<1e-7&&Math.abs(t.p-.013349)<.00001);
 assert.equal(proportionSampleSize(.2,.3,80,0)?.perGroup,294);
 assert.equal(proportionSampleSize(.2,.2,80,0),null);
 assert.equal(welch([{category:'A',n:2,mean:3,variance:1},{category:'B',n:5,mean:1,variance:1}]),null);
 assert.equal(riskRows([{site:'A',completed:10,sdv:3,queries:12,overdue_queries:2}],10,30)[0].score,90);
 assert.equal(riskRows([{site:'B'}],10,30)[0].level,'Insufficient data');
 const fields=draftFromExcerpt('BP | number\nBP | number\nEvent | select | Yes;No');
 assert.deepEqual(fields.map(f=>f.key),['bp','bp_1','event']);assert.equal(fields[2].required,false);assert.deepEqual(fields[2].options,['Yes','No']);
});
test('sponsor analysis calculations and isolated demo scenarios',()=>{
 assert.equal(percent(0,0),null);assert.equal(percent(5,10),50);
 assert.equal(wilson(0,0),null);assert.equal(wilson(11,10),null);
 assert.deepEqual(wilson(5,10),[23.7,76.3]);
 const demo=demoInsights(),backlog=demoInsights(true);
 assert.equal(sum(demo.siteRows,'enrolled'),demo.cohort.enrolled);
 assert.equal(sum(demo.trend,'enrolled'),demo.cohort.enrolled);
 assert.ok(sum(backlog.siteRows,'queries')>sum(demo.siteRows,'queries'));
 assert.equal(demo.demo,true);assert.ok(demo.siteRows.every(x=>x.site.startsWith('DEMO-')));
 const platform=platformInsights({study:{code:'TEST',title:'Synthetic',target:10},stats:{enrolled:1},sites:[{id:'one',code:'0001',target:10}],siteStats:[{site_id:'one',enrolled:1,submitted:2,sdv:1,verified:1,queries:1}],overdue:[{site_id:'one',overdue:1}]});
 assert.equal(platform.siteRows[0].overdue_queries,1);assert.equal(platform.endpoints,undefined);
});
test('aggregate workbook contains native editable charts and typed site codes',()=>{
 const report=pmpReportSheets({kpis:{totalEnrolled:3},charts:{siteRecruitment:[{site_code:'0001',hospital_name:'=Synthetic & hospital',enrolment_target:10,enrolled:3}]}},{maceParticipantCount:0,poceParticipantCount:1});
 const bytes=chartWorkbook(report),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),decoder=new TextDecoder(),parts:Record<string,string>={};
 let i=0;while(view.getUint32(i,true)===0x04034b50){const len=view.getUint32(i+18,true),nameLen=view.getUint16(i+26,true),extraLen=view.getUint16(i+28,true),start=i+30+nameLen+extraLen;parts[decoder.decode(bytes.subarray(i+30,i+30+nameLen))]=decoder.decode(bytes.subarray(start,start+len));i=start+len;}
 assert.ok(parts['xl/worksheets/sheet3.xml'].includes('0001'));
 assert.ok(parts['xl/worksheets/sheet3.xml'].includes('=Synthetic &amp; hospital'));
 assert.ok(!parts['xl/worksheets/sheet3.xml'].includes('<f>'));
 assert.ok(parts['xl/charts/chart3.xml'].includes("$C$2:$C$2"));
 assert.ok(parts['xl/charts/chart3.xml'].includes('<c:v>10</c:v>'));
 assert.ok(parts['xl/drawings/_rels/drawing3.xml.rels'].includes('../charts/chart3.xml'));
 assert.ok(!parts['xl/charts/chart2.xml']); // no invented enrollment trend
});
test('staging form calculation and conditional fields',()=>{
  assert.equal(normalizeStagingForm('DEMOGRAPHICS',{height_cm:170,weight_kg:68,bmi:999},'In-clinic').data.bmi,23.5);
  assert.equal(normalizeStagingForm('DEMOGRAPHICS',{weight_kg:68,bmi:999},'In-clinic').data.bmi,undefined);
  const normal=normalizeStagingForm('FOLLOWUP_CLINICAL',{assessment_result:'Normal',abnormal_details:'stale'},'Telephone');
  assert.equal(normal.data.abnormal_details,undefined);
  assert.ok(normalizeStagingForm('FOLLOWUP_CLINICAL',{assessment_result:'Abnormal'},'Telephone').missing.includes('abnormal_details'));
});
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
  let queryCount=0;
  const executor = {
    query: async (sql: string, params: unknown[]) => {queryCount++;return (await pg.query<Record<string,unknown>>(postgresSql(sql), params)).rows;},
    exec: async (sql: string) => { await pg.exec(sql); },
  };
  let scoped=false;
  const tx=async(fn:any)=>{
    await pg.exec('BEGIN; SET LOCAL search_path TO clinxel_pmp, pg_catalog;');
    try{
      if(scoped){await pg.exec('SET LOCAL ROLE clinxel_edge_runtime');await pg.query("SELECT set_config('clinxel.actor_id',$1,true)",[currentActorId()]);}
      const value=await fn(executor);await pg.exec('COMMIT');return value;
    }catch(e){await pg.exec('ROLLBACK');throw e;}
  };
  useTestDatabase({kind:'postgres',...executor,query:async(sql,params)=>scoped?tx((e:any)=>e.query(sql,params)):executor.query(sql,params),transaction:tx,close:()=>pg.close()});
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
    const site = await api('/sites',{site_code:'TEST01',hospital_name:'Synthetic test site',city:'Test city',state:'Test state',pi_name:'Test investigator',ec_approval_number:'TEST-EC-1',status:'Active'},201);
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
    const site2=await api('/sites',{site_code:'TEST02',hospital_name:'Second synthetic test site',city:'Test city',state:'Test state',pi_name:'Second PI',ec_approval_number:'TEST-EC-2',status:'Active'},201);
    const participant2=await api('/participants',{site_id:site2.id,initials:'YY',age:55,gender:'Male',full_name:'Synthetic second',primary_phone:'1111111111',consent_date:'2026-01-01',implantation_date:'2026-01-01'},201);
    const visit2=(await db.prepare('SELECT id FROM visits WHERE participant_record_id=?').get(participant2.id))!.id;
    const managed='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbc';
    const operator = '11111111-1111-4111-8111-111111111111';
    const pi='66666666-6666-4666-8666-666666666666',crc='22222222-2222-4222-8222-222222222222',cra='33333333-3333-4333-8333-333333333333',sponsor='44444444-4444-4444-8444-444444444444',created='55555555-5555-4555-8555-555555555555';
    const pm='77777777-7777-4777-8777-777777777777',dm='88888888-8888-4888-8888-888888888888',qa='99999999-9999-4999-8999-999999999999',finance='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    process.env.SUPABASE_SERVICE_ROLE_KEY='test-only-key';
    process.env.PMP_MODE = 'edge-staging';
    process.env.CLINXEL_STAGING_OPERATOR_ID = operator;
    process.env.SUPABASE_ANON_KEY = 'sb_publishable_test-key';
    const originalFetch = globalThis.fetch;
    const authMetadata:Record<string,any>={},authPasswords:Record<string,string>={[pi]:'synthetic-pi-password',[finance]:'synthetic-finance-password'};
    const authEmails:Record<string,string>={[created]:'new-crc@example.invalid',[managed]:managed+'@example.invalid'};
    const issued=new Map<string,string>();
    function issue(id:string){const token='header.'+Buffer.from(JSON.stringify({sub:id,app_metadata:authMetadata[id]||{}})).toString('base64url')+'.signature';issued.set(token,id);return 'jwt:'+token;}
    let createdLogin='created';

    const mockAuth = async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/auth/v1/user')) {
        assert.equal(String(input), 'https://evtbgljzklntydjgwqtc.supabase.co/auth/v1/user');
        const token = new Headers(init?.headers).get('authorization');
        const ids:Record<string,string>={'Bearer staging-token':operator,'Bearer crc-token':crc,'Bearer cra-token':cra,'Bearer sponsor-token':sponsor,'Bearer created-token':created,'Bearer pi-token':pi,'Bearer pm-token':pm,'Bearer dm-token':dm,'Bearer qa-token':qa,'Bearer finance-token':finance};
        const id=ids[token||'']||issued.get(String(token||'').replace(/^Bearer /,''))||'other-user';return Response.json({id,email_confirmed_at:'2026-01-01',app_metadata:authMetadata[id]||{}});
      }
      if(String(input).endsWith('/auth/v1/token?grant_type=password')){
        const b=JSON.parse(String(init?.body));const id=b.email==='new-crc@example.invalid'?created:b.email===finance+'@example.invalid'?finance:b.email===pi+'@example.invalid'?pi:undefined;return id&&authPasswords[id]===b.password?Response.json({user:{id}}):Response.json({error:'invalid'},{status:400});
      }
      if(String(input).endsWith('/auth/v1/admin/users')&&init?.method==='POST'){
        const b=JSON.parse(String(init.body));authMetadata[created]=b.app_metadata;authPasswords[created]=b.password;return Response.json({id:created,email:b.email,email_confirmed_at:'2026-01-01',app_metadata:b.app_metadata});
      }
      if(String(input).includes('/auth/v1/admin/users/')&&init?.method==='GET'){const id=String(input).split('/').pop()!;return Response.json({id,email:authEmails[id]||id+'@example.invalid',email_confirmed_at:'2026-01-01',app_metadata:authMetadata[id]||{}});}
      if(String(input).includes('/auth/v1/admin/users/')&&init?.method==='PUT'){
        const id=String(input).split('/').pop()!,b=JSON.parse(String(init.body));
        assert.ok([created,finance,managed].includes(id));assert.equal(new Headers(init.headers).get('authorization'),'Bearer test-only-key');
        if(b.email==='taken@example.invalid')return Response.json({error:'duplicate'},{status:422});
        authMetadata[id]={...authMetadata[id],...b.app_metadata};if(b.password)authPasswords[id]=b.password;if(b.email)authEmails[id]=b.email;
        return Response.json({id,email:authEmails[id]||id+'@example.invalid',app_metadata:authMetadata[id]});
      }
      return originalFetch(input,init);
    };
    globalThis.fetch = mockAuth;
    let edgeServer;
    try {
      await db.prepare("INSERT INTO users (id,username,full_name,email,role,organization,can_access_pii,permissions_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(operator,'edge-test','Edge Operator','edge-test@example.invalid','System Administrator','Test',0,'["create","edit"]','2026-01-01');
      for(const [id,role] of [[crc,'Clinical Research Coordinator'],[cra,'Clinical Research Associate'],[sponsor,'Sponsor'],[pi,'Principal Investigator'],[pm,'CRO Project Manager'],[dm,'Data Manager'],[qa,'QA Officer'],[finance,'Finance Officer']]){
        await db.prepare('INSERT INTO users (id,username,full_name,email,role,organization,can_access_pii,permissions_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id,id,role,id+'@example.invalid',role,'Test',['Clinical Research Coordinator','Principal Investigator'].includes(role)?1:0,'[]','2026-01-01');
        if(['Clinical Research Coordinator','Clinical Research Associate','Principal Investigator'].includes(role))await db.prepare('INSERT INTO user_site_assignments (id,user_id,site_id,role_at_site,valid_from) VALUES (?,?,?,?,?)').run(id,id,role==='Principal Investigator'?site2.id:site.id,role,'2020-01-01');
      }
      await pg.exec('CREATE ROLE clinxel_edge_runtime NOLOGIN NOINHERIT; GRANT USAGE ON SCHEMA clinxel_pmp TO clinxel_edge_runtime;');
      for(const {tablename} of (await pg.query("SELECT tablename FROM pg_tables WHERE schemaname='clinxel_pmp'")).rows as any[]){
        await pg.exec(`GRANT SELECT ON clinxel_pmp.${tablename} TO clinxel_edge_runtime; CREATE POLICY clinxel_edge_select ON clinxel_pmp.${tablename} FOR SELECT TO clinxel_edge_runtime USING(true);`);
        if(!['users','user_site_assignments','study_config','device_brands_ifu','rtm_items','documents','electronic_signatures'].includes(tablename)) await pg.exec(`GRANT INSERT,UPDATE ON clinxel_pmp.${tablename} TO clinxel_edge_runtime; CREATE POLICY clinxel_edge_insert ON clinxel_pmp.${tablename} FOR INSERT TO clinxel_edge_runtime WITH CHECK(true); CREATE POLICY clinxel_edge_update ON clinxel_pmp.${tablename} FOR UPDATE TO clinxel_edge_runtime USING(true) WITH CHECK(true);`);
      }
      await pg.exec(buildWorkspaceScopeSql());
      await pg.exec(buildManagementSql({test:true}));
      await pg.exec(buildEnterpriseSql({test:true}));
      await pg.exec(buildPlatformSql({test:true}));
      await pg.exec(buildDemoSql({test:true}));
      // Synthetic documents use explicit date values, with a restricted record and another site's record.
      const documentFixture=db.prepare("INSERT INTO documents (id,scope,site_id,category,title,version,file_name,expiry_date,verification_status,restricted_access,uploaded_by,uploaded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)");
      for(const [id,siteId,expiry,restricted] of [['TEST-DOC-A',site.id,'2027-01-01',0],['TEST-DOC-B',site2.id,'2027-02-01',0],['TEST-DOC-R',site.id,null,1],['TEST-DOC-G',null,null,0]]){
        await documentFixture.run(id,siteId?'Site':'Study',siteId,'Synthetic evidence','Synthetic document '+id,'1.0','test.pdf',expiry,'Verified',restricted,'Synthetic tester','2027-01-02');
      }
      scoped=true;
      edgeServer = createEdgeApp().listen(0,'127.0.0.1'); await once(edgeServer,'listening');
      const edgeBase = 'http://127.0.0.1:' + (edgeServer.address() as {port:number}).port + '/clinxel-api';
      const health=await fetch(edgeBase+'/health');assert.equal(health.status,200);const healthBody=await health.json();assert.equal(healthBody.managementWorkflowVersion,4);assert.equal(healthBody.performanceVersion,1);assert.equal(healthBody.clinicalWorkflowVersion,14);assert.equal(healthBody.portalWorkflowVersion,3);assert.equal(healthBody.enterpriseVersion,2);assert.equal(healthBody.platformVersion,1);assert.equal(healthBody.platformWorklistVersion,1);assert.equal(healthBody.platformClinicalVersion,4);assert.equal(healthBody.platformCommercialVersion,1);assert.equal(healthBody.demoEdcVersion,1);
      assert.equal((await fetch(edgeBase+'/api/users',{headers:{'x-user-id':'USR-01'}})).status,401);
      assert.equal((await fetch(edgeBase+'/api/users',{headers:{Authorization:'Bearer other-token'}})).status,401);
      assert.equal((await fetch(edgeBase+'/api/users',{headers:{Authorization:'Bearer staging-token',Origin:'https://example.org'}})).status,403);
      const secure = await fetch(edgeBase+'/api/users',{headers:{Authorization:'Bearer staging-token','x-user-id':'USR-01'}});
      assert.equal(secure.status,200);
      assert.equal((await secure.json()).currentUser.id,operator);
      assert.equal((await fetch(edgeBase+'/api/auth/switch',{method:'POST',headers:{Authorization:'Bearer staging-token','Content-Type':'application/json'},body:JSON.stringify({userId:'USR-01'})})).status,403);
      assert.equal((await fetch(edgeBase+'/api/dashboard',{headers:{Authorization:'Bearer staging-token'}})).status,200);
      const edgeApi=async(path:string,token:string,body?:any,expected=200)=>{
        const resolved=token==='created'?createdLogin:token;const r=await fetch(edgeBase+'/api'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+(resolved.startsWith('jwt:')?resolved.slice(4):resolved+'-token'),'Content-Type':'application/json','x-user-id':operator},...(body?{body:JSON.stringify(body)}:{})});const b=await r.json();assert.equal(r.status,expected,path+' '+JSON.stringify(b));return b;
      };


      // Expiry UI is based only on existing authenticated GET results: no cross-site or restricted metadata leak.
      const fixtureIds=(rows:any[])=>rows.filter(r=>String(r.id).startsWith('TEST-DOC-')).map(r=>r.id).sort();
      const crcDocs=await edgeApi('/documents','crc');
      assert.deepEqual(fixtureIds(crcDocs),['TEST-DOC-A','TEST-DOC-R']);
      assert.equal(crcDocs.find((d:any)=>d.id==='TEST-DOC-A').expiry_date,'2027-01-01');
      assert.equal(crcDocs.find((d:any)=>d.id==='TEST-DOC-R').expiry_date,null);
      assert.deepEqual(fixtureIds(await edgeApi('/documents','cra')),['TEST-DOC-A']);
      assert.deepEqual(fixtureIds(await edgeApi('/documents','pi')),['TEST-DOC-B']);
      await edgeApi('/documents','finance',undefined,403);
      await edgeApi('/documents','sponsor',undefined,403);
      await edgeApi('/documents','crc',{id:'TEST-DOC-A',expiry_date:'2028-01-01'},403);

      // New platform: independent sponsor and study scope, published CRF and EDC lifecycle.
      const platform=async(path:string,token:string,body?:any,expected=200)=>{
        const r=await fetch(edgeBase+'/platform'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token+'-token','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
        const b=await r.json();assert.equal(r.status,expected,'platform '+path+' '+JSON.stringify(b));return b;
      };
      const auth=(uid:string,name:string)=>({auth_uid:uid,email:uid+'@example.invalid',full_name:name});
      const c1=await platform('/companies','staging',{kind:'Sponsor',code:'TEST-SPONSOR-A',name:'Synthetic sponsor A'});
      const c2=await platform('/companies','staging',{kind:'Sponsor',code:'TEST-SPONSOR-B',name:'Synthetic sponsor B'});
      await platform('/companies/'+c1.id+'/members','staging',{...auth(sponsor,'Sponsor A'),role:'Sponsor Admin'});
      await platform('/companies/'+c2.id+'/members','staging',{...auth(finance,'Sponsor B'),role:'Sponsor Admin'});
      // Independent no-code demo lifecycle: actual HTTP, restricted role, server validation.
      {
      const demoReq=async(path:string,body?:any,authToken?:string,expected=200)=>{
        const r=await fetch(edgeBase+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(authToken?{Authorization:'Bearer '+authToken+'-token'}:{})},...(body?{body:JSON.stringify(body)}:{})});
        const b=await r.json();assert.equal(r.status,expected,path+' '+JSON.stringify(b));return b;
      };
      const draftDemo={title:'Fictional peer review',days:14,password:'Test-only-demo-123',syntheticOnly:true,forms:[{code:'BASELINE',title:'Baseline',visit_code:'V0',fields:[{key:'height',label:'Height',type:'number',required:true,unit:'cm',source:'Do not expose private excerpt'},{key:'weight',label:'Weight',type:'number',required:true,unit:'kg'},{key:'bmi',label:'BMI',type:'bmi',height_key:'height',weight_key:'weight',required:true},{key:'event',label:'Event',type:'select',required:true,options:['Yes','No']},{key:'detail',label:'Details',type:'text',required:true,visible_when:{field:'event',equals:'Yes'}},{key:'meds',label:'Medications',type:'repeat',required:false,columns:[{key:'name',label:'Synthetic medication',type:'text',required:true}]}]},{code:'FOLLOWUP',title:'Follow up',visit_code:'V1',fields:[{key:'contact',label:'Contact date',type:'date',required:true}]}]};
      await demoReq('/demo-owner',undefined,undefined,401);
      await demoReq('/demo-owner',draftDemo,'crc',403);
      const demo=await demoReq('/demo-owner',draftDemo,'sponsor');
      const demoPath='/demo-owner/'+demo.id;
      assert.equal((await demoReq('/demo-owner',undefined,'finance')).projects.length,0);
      await demoReq(demoPath,undefined,'finance',404);
      const p={token:demo.token,password:draftDemo.password,syntheticOnly:true};
      await demoReq('/demo/open',{token:'x'},undefined,404);
      await demoReq('/demo/open',{token:demo.token},undefined,401);
      await demoReq('/demo/open',{...p,password:'wrong'},undefined,401);
      const opened=await demoReq('/demo/open',p);
      assert.equal(opened.forms.length,2);assert.equal(opened.subject,null);assert.ok(!JSON.stringify(opened).includes('Do not expose private excerpt'));
      const ds=await demoReq('/demo/subject',p);
      assert.match(ds.subject.code,/^DEMO-/);
      const own={...p,subjectToken:ds.subjectToken};
      await demoReq('/demo/submit',{...own,form_code:'BASELINE',data:{height:170}},undefined,400);
      const saved=await demoReq('/demo/submit',{...own,form_code:'BASELINE',data:{height:170,weight:68,bmi:999,event:'No',detail:'stale',meds:[{name:'Synthetic medication A'}],unconfigured:'discard'}});
      assert.equal(saved.data.bmi,23.5);assert.equal(saved.data.detail,undefined);assert.equal(saved.data.unconfigured,undefined);
      await demoReq('/demo/submit',{...own,form_code:'FOLLOWUP',data:{contact:'2027-01-02'}});
      await demoReq('/demo/feedback',{...own,form_code:'BASELINE',field_key:'meds.name',message:'Please clarify this question.'});
      await demoReq('/demo/feedback',{...own,form_code:'BASELINE',field_key:'not_a_field',message:'Invalid'},undefined,400);
      const other=await demoReq('/demo/subject',p);
      const otherOpen=await demoReq('/demo/open',{...p,subjectToken:other.subjectToken});
      assert.equal(otherOpen.entries.length,0);
      assert.equal((await demoReq('/demo/open',own)).entries.length,2);
      const details=await demoReq(demoPath,undefined,'sponsor');assert.equal(details.subjects.length,2);assert.equal(details.entries.length,2);assert.equal(details.feedback.length,1);
      assert.ok(!JSON.stringify(details).includes(ds.subjectToken)&&!JSON.stringify(details).includes(demo.token));
      const demoSheets=demoWorkbookSheets(details);assert.ok(demoSheets.some(x=>x.name==='Peer review'));assert.equal(demoSheets.find(x=>x.name.startsWith('F1 '))?.rows[0].bmi,23.5);assert.ok(demoSheets.some(x=>x.name.startsWith('R1-')&&x.rows[0].name==='Synthetic medication A'));assert.ok(chartWorkbook(demoSheets).length>1000);
      const newDemo=await demoReq('/demo-owner',{...draftDemo,title:'Other demo',password:''},'finance');
      await demoReq('/demo/submit',{token:newDemo.token,subjectToken:ds.subjectToken,syntheticOnly:true,form_code:'BASELINE',data:{}},undefined,404);
      const newLink=await demoReq(demoPath+'/rotate',{days:1,password:''},'sponsor');await demoReq('/demo/open',p,undefined,404);
      assert.equal((await demoReq('/demo/open',{token:newLink.token,subjectToken:ds.subjectToken})).entries.length,2);
      await demoReq(demoPath+'/reset',{confirm:'RESET'},'sponsor');assert.equal((await demoReq(demoPath,undefined,'sponsor')).subjects.length,0);
      await demoReq(demoPath+'/revoke',{},'sponsor');await demoReq('/demo/open',{token:newLink.token},undefined,404);
      await demoReq(demoPath+'/delete',{confirm:'DELETE'},'sponsor');await demoReq(demoPath,undefined,'sponsor',404);
      await pg.query("UPDATE clinxel_demo.projects SET expires_at=now()-interval '1 minute' WHERE id=$1",[newDemo.id]);await demoReq('/demo/open',{token:newDemo.token},undefined,404);
      await demoReq('/demo-owner/'+newDemo.id+'/delete',{confirm:'DELETE'},'finance');
      }
      const cro1=await platform('/companies','sponsor',{kind:'CRO',owner_sponsor_id:c1.id,code:'CRO-A',name:'Synthetic CRO A'});
      const definition={code:'TEST-001',title:'Synthetic study',protocol_version:'1.0',protocol_reference:'Test protocol',target:10};
      assert.ok((await platform('/session?portal=owner','staging')).operator);
      await platform('/session?portal=owner','sponsor',undefined,403);
      const activateSubscription={plan:'Standard',state:'Active',expires_on:'2099-12-31',finance_enabled:true,etmf_enabled:true,analysis_enabled:true,expectedRevision:1,reason:'Synthetic manual approval'};
      await platform('/commercial','crc',undefined,403);
      await platform('/studies','sponsor',{...definition,sponsor_id:c1.id},423);
      await platform('/commercial/'+c1.id+'/subscription','sponsor',activateSubscription,403);
      await platform('/commercial/'+c1.id+'/subscription','finance',activateSubscription,403);
      await platform('/commercial/'+c1.id+'/subscription','staging',activateSubscription);
      await platform('/commercial/'+c2.id+'/subscription','staging',activateSubscription);
      await platform('/commercial/'+c1.id+'/subscription','staging',activateSubscription,409);
      assert.deepEqual((await platform('/commercial','sponsor')).companies.map((r:any)=>r.id),[c1.id]);
      assert.equal((await platform('/commercial','staging')).companies.length,2);
      const brandBody={display_name:'Synthetic sponsor brand',accent:'#155E75',expectedRevision:0,reason:'Synthetic branding review'};
      await platform('/commercial/'+c1.id+'/branding','finance',brandBody,403);
      await platform('/commercial/'+c1.id+'/branding','sponsor',{...brandBody,logo:'data:image/svg+xml;base64,AAAA'},400);
      await platform('/commercial/'+c1.id+'/branding','sponsor',brandBody);
      await platform('/commercial/'+c1.id+'/branding','sponsor',brandBody,409);
      const support={subject:'Synthetic test ticket',details:'Technical test without any clinical data',priority:'High',confirmNoPatientData:true};
      await platform('/commercial/'+c1.id+'/support','finance',support,403);
      await platform('/commercial/'+c1.id+'/support','sponsor',{...support,confirmNoPatientData:false},400);
      const ticket=await platform('/commercial/'+c1.id+'/support','sponsor',support);
      assert.equal((await platform('/commercial','finance')).tickets.length,0);
      await platform('/commercial/'+c1.id+'/support/'+ticket.id,'sponsor',{status:'Resolved',resolution:'Test response',expectedRevision:1},403);
      await platform('/commercial/'+c1.id+'/support/'+ticket.id,'staging',{status:'Resolved',resolution:'Test response',expectedRevision:1});
      assert.equal((await platform('/commercial','sponsor')).tickets[0].status,'Resolved');
      await platform('/commercial/'+c1.id+'/support/'+ticket.id,'staging',{status:'Open',resolution:'Stale response',expectedRevision:1},409);
      await platform('/commercial/'+c1.id+'/subscription','staging',{...activateSubscription,expectedRevision:2,expires_on:'2000-01-01'});
      assert.equal((await platform('/commercial','sponsor')).companies[0].subscription.effective_state,'Expired');
      await platform('/studies','sponsor',{...definition,sponsor_id:c1.id},423);
      await platform('/commercial/'+c1.id+'/subscription','staging',{...activateSubscription,expectedRevision:3});

      const st1=await platform('/studies','sponsor',{...definition,sponsor_id:c1.id});
      const st2=await platform('/studies','finance',{...definition,sponsor_id:c2.id});
      const p1='/studies/'+st1.id,p2='/studies/'+st2.id;
      assert.equal((await platform(p1+'?view=overview','sponsor')).branding.display_name,'Synthetic sponsor brand');
      assert.equal((await platform(p2+'?view=overview','finance')).branding.display_name,'');
      await platform('/commercial/'+c1.id+'/subscription','staging',{...activateSubscription,expectedRevision:4,finance_enabled:false,etmf_enabled:false,analysis_enabled:false});
      await platform(p1+'/operations','sponsor',{kind:'budget',title:'Budget blocked',reference:'Synthetic',details:'Test',amount:10,currency:'INR'},423);
      await platform(p1+'/operations','sponsor',{kind:'etmf',title:'Document blocked',reference:'Synthetic',details:'Test'},423);
      await platform(p1+'/analysis-mappings','sponsor',{},423);
      await platform('/commercial/'+c1.id+'/subscription','staging',{...activateSubscription,expectedRevision:5});

      await platform(p1+'/title','finance',{title:'Forbidden',expectedTitle:definition.title,reason:'Test scope'},404);
      await platform(p1+'/title','sponsor',{title:'Synthetic renamed study',expectedTitle:definition.title,reason:'Synthetic name update'});
      assert.equal((await platform(p1,'sponsor')).study.title,'Synthetic renamed study');
      await platform(p1+'/cros','sponsor',{cro_id:cro1.id});
      const registeredCro=await platform(p1+'/cros','sponsor',{code:'CRO-NEW',name:'Synthetic new CRO'});
      assert.equal((await platform(p1,'sponsor')).studyCros.length,2);
      await platform(p2+'/cros','finance',{cro_id:cro1.id},400);
      const sameCodeOtherSponsor=await platform(p2+'/cros','finance',{code:'CRO-NEW',name:'Synthetic independent CRO'});
      assert.notEqual(sameCodeOtherSponsor.id,registeredCro.id);
      await platform(p1+'/cros','sponsor',{code:'CRO-NEW',name:'Duplicate'},409);
      await platform(p1+'/cros','finance',{code:'NO-CROSS',name:'Denied'},404);
      const operatorCro=await platform('/companies','staging',{kind:'CRO',owner_sponsor_id:c1.id,code:'OP-CRO',name:'Synthetic operator registered CRO'});
      assert.ok((await platform('/portfolio','sponsor')).companies.some((c:any)=>c.id===operatorCro.id));
      const siteA=await platform(p1+'/sites','sponsor',{code:'0001',hospital:'Synthetic test facility',pi_name:'Test PI',ec_reference:'TEST-EC',status:'Active',target:10,cro_id:cro1.id});
      const siteB=await platform(p2+'/sites','finance',{code:'0001',hospital:'Synthetic test facility B',pi_name:'Test PI B',ec_reference:'TEST-EC-B',status:'Active',target:10});
      await platform(p1+'/sites/'+siteA.id+'/configuration','sponsor',{cro_id:registeredCro.id,ec_reference:'TEST-EC-CODE',expectedCroId:cro1.id,expectedEcReference:'TEST-EC',reason:'Synthetic configuration update'});
      const changedSite=(await platform(p1,'sponsor')).sites.find((x:any)=>x.id===siteA.id);
      assert.equal(changedSite.ec_reference,'TEST-EC-CODE');assert.equal(changedSite.cro_id,registeredCro.id);
      await platform(p1+'/sites/'+siteA.id+'/configuration','sponsor',{cro_id:cro1.id,ec_reference:'TEST-EC',expectedCroId:registeredCro.id,expectedEcReference:'TEST-EC-CODE',reason:'Restore fixture'});
      for(const [uid,role] of [[crc,'CRC'],[pi,'PI'],[cra,'CRA'],[dm,'DM'],[qa,'QA']])await platform(p1+'/members','sponsor',{...auth(uid,role),role,site_id:siteA.id,valid_to:'2099-12-31'});
      await platform(p1+'/sites/'+siteA.id+'/configuration','sponsor',{cro_id:registeredCro.id,ec_reference:'TEST-EC',expectedCroId:cro1.id,expectedEcReference:'TEST-EC',reason:'Prevent access migration'},409);
      await platform('/companies/'+c1.id+'/members','staging',{...auth(managed,'Managed synthetic sponsor user'),role:'Sponsor Reviewer'});
      assert.ok((await platform('/portfolio','sponsor')).companyUsers.some((r:any)=>r.user_id===managed));
      const managedGrant=await platform(p1+'/members','sponsor',{...auth(managed,'Managed synthetic CRO user'),role:'CRA',site_id:siteA.id,valid_to:'2099-12-31'});
      const credential='/companies/'+c1.id+'/members/'+managed+'/credentials',reset={newPassword:'synthetic-new-password',confirmPassword:'synthetic-new-password',reason:'Synthetic admin test',confirm:true};
      await platform(credential,'finance',reset,403);
      await platform(credential,'crc',reset,403);
      await platform('/companies/'+c1.id+'/members/'+sponsor+'/credentials','sponsor',reset,403);
      const staleManaged=issue(managed);
      await platform(credential,'sponsor',{...reset,confirmPassword:'not matching'},400);
      await platform(credential,'sponsor',reset);
      assert.equal(authMetadata[managed].clinxel_password_change_required,true);
      assert.equal(authPasswords[managed],reset.newPassword);
      const staleManagedResponse=await fetch(edgeBase+'/platform/session',{headers:{Authorization:'Bearer '+staleManaged.slice(4)}});
      assert.equal(staleManagedResponse.status,401);
      const editEmail={newEmail:'managed-new@example.invalid',confirmEmail:'managed-new@example.invalid',reason:'Synthetic email update',confirm:true};
      await platform(p1+'/members/'+managedGrant.id+'/credentials','sponsor',editEmail);
      assert.equal(authEmails[managed],editEmail.newEmail);
      assert.equal((await platform('/portfolio','sponsor')).companyUsers.find((r:any)=>r.user_id===managed).email,editEmail.newEmail);
      assert.equal((await platform(p1,'sponsor')).members.find((r:any)=>r.user_id===managed).email,editEmail.newEmail);
      await platform(credential,'sponsor',{...editEmail,newEmail:'taken@example.invalid',confirmEmail:'taken@example.invalid'},409);
      assert.equal((await platform('/portfolio','sponsor')).companyUsers.find((r:any)=>r.user_id===managed).email,editEmail.newEmail);
      assert.equal((await platform('/portfolio','sponsor')).credentialEvents.length,2);
      assert.ok(!(await platform('/portfolio','finance')).credentialEvents.length);
      await platform('/companies/'+c2.id+'/members','staging',{auth_uid:managed,email:editEmail.newEmail,full_name:'Shared synthetic account',role:'Sponsor Reviewer'});
      await platform(credential,'sponsor',reset,403);
      await platform('/companies/'+c2.id+'/members/'+managed+'/credentials','finance',reset,403);
      
      assert.deepEqual((await platform('/portfolio','finance')).studies.map((r:any)=>r.id),[st2.id]);
      await platform(p1,'finance',undefined,404);
      await platform(p2,'crc',undefined,404);
      await platform(p1+'/subjects','crc',{site_id:siteB.id,code:'TEST'},423); // draft study
      const form=await platform(p1+'/forms','dm',{code:'TESTFORM',visit_code:'V0',title:'Test baseline',source_ref:'Test §1',visit_day:0,smart_version:1,investigator_review_ref:'Synthetic review record',fields:[{key:'test_value',label:'Test value',type:'number',min:1,max:100,required:true,section:'Synthetic measures',width:'half',labels:{hi:'परीक्षण'}},{key:'event',label:'Event?',type:'select',display:'radio',options:['Yes','No'],required:false},{key:'detail',label:'Event detail',type:'text',required:true,visible_when:{field:'event',equals:'Yes'}},{key:'choice',label:'Symptoms',type:'multiselect',options:['A','B','Unknown'],required:false},{key:'predictor',label:'Synthetic predictor',type:'number',required:false},{key:'category',label:'Synthetic category',type:'select',required:false,options:['A','B']},{key:'height',label:'Height (cm)',type:'number',unit:'cm',required:false},{key:'weight',label:'Weight (kg)',type:'number',unit:'kg',required:false},{key:'bmi',label:'BMI',type:'bmi',height_key:'height',weight_key:'weight',required:false},{key:'bsa',label:'BSA',type:'bsa',height_key:'height',weight_key:'weight',unit:'m²',formula_ref:'Synthetic Mosteller check',required:false},{key:'sum',label:'Component sum',type:'score',score_keys:['height','weight'],formula_ref:'Synthetic arithmetic test',required:false},{key:'start',label:'Start date',type:'date',required:false},{key:'end',label:'End date',type:'date',compare:{field:'start',operator:'gte'},required:false},{key:'lesions',label:'Lesions',type:'repeat',required:false,columns:[{key:'number',label:'Lesion',type:'number',required:true},{key:'location',label:'Location',type:'text',required:true}]}]});
      await platform(p1+'/forms','dm',{code:'NO_REVIEW',visit_code:'V0',title:'Synthetic',source_ref:'Test',smart_version:1,fields:[{key:'test',label:'Test',type:'text',required:false}]},400);
      await platform(p1+'/forms','dm',{code:'BAD_LINEAGE',visit_code:'V1',title:'Synthetic invalid predecessor',source_ref:'Test',previous_code:'NOT_A_FORM',fields:[{key:'value',label:'Value',type:'number',required:false}]},400);
      const followup=await platform(p1+'/forms','dm',{code:'FOLLOWUP',visit_code:'V1',visit_day:30,title:'Follow-up',source_ref:'Test §2',previous_code:'TESTFORM',fields:[{key:'test_value',label:'Test value',type:'number',required:true}]});
      await platform(p1+'/control','sponsor',{action:'Activate',reason:'Test'},409);
      await platform(p1+'/forms/'+form.id+'/review','qa',{action:'Review',reason:'QA test'});
      await platform(p1+'/forms/'+form.id+'/review','sponsor',{action:'Publish',reason:'Publication test'});
      await platform(p1+'/forms/'+followup.id+'/review','qa',{action:'Review',reason:'QA test'});
      await platform(p1+'/forms/'+followup.id+'/review','sponsor',{action:'Publish',reason:'Publication test'});
      const mappingPath=p1+'/analysis-mappings';
      const mappingBody={form_id:form.id,field_key:'test_value',sap_ref:'Synthetic SAP v1 §2',label:'Synthetic numeric analysis'};
      await platform(mappingPath,'crc',mappingBody,403);
      await platform(mappingPath,'finance',undefined,404);
      await platform(mappingPath,'sponsor',{...mappingBody,field_key:'lesions'},400);
      const numericMapping=await platform(mappingPath,'sponsor',mappingBody);
      const categoryMapping=await platform(mappingPath,'sponsor',{...mappingBody,field_key:'category',label:'Synthetic categorical analysis'});
      const regressionMapping=await platform(mappingPath,'sponsor',{...mappingBody,method:'regression',comparison_key:'predictor',label:'Test regression'});
      const welchMapping=await platform(mappingPath,'sponsor',{...mappingBody,method:'welch',comparison_key:'category',label:'Test Welch'});
      await platform(mappingPath,'sponsor',{...mappingBody,method:'survival',comparison_key:'category',event_value:'A'},400);
      const survivalMapping=await platform(mappingPath,'sponsor',{...mappingBody,method:'survival',comparison_key:'category',event_value:'A',duration_days_confirmed:true,label:'Test survival'});
      await platform(mappingPath,'sponsor',mappingBody,409);
      await platform(mappingPath+'/'+numericMapping.id+'/result','sponsor',undefined,404);
      await platform(mappingPath+'/'+numericMapping.id+'/review','sponsor',{action:'Approve',reference:'Synthetic SAP approval'},400);
      for(const m of [numericMapping,categoryMapping,regressionMapping,welchMapping,survivalMapping])await platform(mappingPath+'/'+m.id+'/review','sponsor',{action:'Approve',reference:'Synthetic external approval evidence',confirm:true});
      assert.equal((await platform(mappingPath,'sponsor')).length,5);
      assert.equal((await platform(mappingPath+'/'+numericMapping.id+'/result','sponsor')).suppressed,true);
      await platform(mappingPath+'/'+numericMapping.id+'/result','crc',undefined,403);
      await platform(mappingPath+'/'+numericMapping.id+'/result','finance',undefined,404);
      await platform('/studies/'+st2.id+'/analysis-mappings/'+numericMapping.id+'/result','finance',undefined,404);
      await platform(p1+'/control','sponsor',{action:'Activate',reason:'Synthetic readiness'});
      await platform(p1+'/subjects','crc',{site_id:siteB.id,code:'TEST'},403);
      await platform('/commercial/'+c1.id+'/subscription','staging',{...activateSubscription,expectedRevision:6,state:'Suspended'});
      assert.equal((await platform(p1+'?view=overview','crc')).subscription.effective_state,'Suspended');
      assert.equal((await platform(p1+'?view=overview','crc')).branding.display_name,'Synthetic sponsor brand');
      const subject=await platform(p1+'/subjects','crc',{site_id:siteA.id,code:'SUB-001'}); // Existing clinical workflow continues during commercial suspension
      await platform('/commercial/'+c1.id+'/subscription','staging',{...activateSubscription,expectedRevision:7});
      const subject2=await platform(p1+'/subjects','crc',{site_id:siteA.id,code:'PAGE-SECOND'});
      await platform(p1+'/subjects/'+subject2.id+'/status','crc',{status:'Screen Failure',reason:'Synthetic pagination case'});
      const list1=await platform(p1+'/subjects?page=1&limit=1','crc'),list2=await platform(p1+'/subjects?page=2&limit=1','crc');
      assert.equal(list1.total,2);assert.equal(list2.total,2);assert.notEqual(list1.rows[0].id,list2.rows[0].id);
      assert.equal((await platform(p1+'/subjects?search=SECOND','crc')).rows[0].id,subject2.id);
      assert.equal((await platform(p1+'/subjects?site='+siteB.id,'crc')).total,0);
      assert.equal((await platform(p1+'/subjects?status=Screen%20Failure','crc')).total,1);
      await platform(p1+'/subjects?limit=101','crc',undefined,400);
      await platform(p1+'/subjects','sponsor',undefined,403);
      await platform(p1+'/subjects','finance',undefined,404);
      await platform(p1+'/subjects/'+subject.id+'/workspace','sponsor',undefined,403);
      await platform(p1+'/subjects/'+subject.id+'/workspace','finance',undefined,404);
      assert.equal((await platform(p1+'/subjects/'+subject.id+'/workspace','crc')).entries.length,0);
      const overview=await platform(p1+'?view=overview','cra');
      assert.equal(overview.stats.screened,2);assert.equal(overview.siteStats.length,1);
      assert.ok(!('subjects' in overview)&&!('queries' in overview)&&!('entries' in overview)&&!('audit' in overview));
      await platform(p1+'/subjects/'+subject.id+'/status','crc',{status:'Enrolled',consent_ref:'SYNTHETIC',reason:'Test'},403);
      await platform(p1+'/subjects/'+subject.id+'/status','pi',{status:'Enrolled',consent_ref:'SYNTHETIC',reason:'Test'});
      const draftBody={subject_id:subject.id,form_id:form.id,data:{},status:'Draft',expectedRevision:0};
      const race=await Promise.all([1,2].map(()=>fetch(edgeBase+'/platform'+p1+'/entries',{method:'POST',headers:{Authorization:'Bearer crc-token','Content-Type':'application/json'},body:JSON.stringify(draftBody)})));
      assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
      const draft=await race.find(r=>r.status===200)!.json();
      await platform(p1+'/entries','crc',{subject_id:subject.id,form_id:form.id,data:{},status:'Submitted',expectedRevision:1},400);
      await platform(p1+'/entries','crc',{subject_id:subject.id,form_id:form.id,data:{test_value:42},status:'Submitted',expectedRevision:0},409);
      await platform(p1+'/entries','crc',{subject_id:subject.id,form_id:form.id,data:{test_value:42,lesions:[{number:1}]},status:'Submitted',expectedRevision:draft.revision},400);
      await platform(p1+'/entries','crc',{subject_id:subject.id,form_id:form.id,data:{test_value:101},status:'Submitted',expectedRevision:draft.revision},400);
      await platform(p1+'/entries','crc',{subject_id:subject.id,form_id:form.id,data:{test_value:42,event:'Yes'},status:'Submitted',expectedRevision:draft.revision},400);
      await platform(p1+'/entries','crc',{subject_id:subject.id,form_id:form.id,data:{test_value:42,choice:['A','Unknown']},status:'Submitted',expectedRevision:draft.revision},400);
      await platform(p1+'/entries','crc',{subject_id:subject.id,form_id:form.id,data:{test_value:42,start:'2000-01-02',end:'2000-01-01'},status:'Submitted',expectedRevision:draft.revision},400);
      const submitted=await platform(p1+'/entries','crc',{subject_id:subject.id,form_id:form.id,data:{test_value:42,event:'No',detail:'Hidden answer',choice:['A','B'],height:170,weight:70,bmi:999,bsa:999,sum:999,start:'2000-01-01',end:'2000-01-02',lesions:[{number:1,location:'Synthetic artery'}]},status:'Submitted',expectedRevision:draft.revision});
      assert.equal(submitted.data.detail,undefined);assert.deepEqual(submitted.data.choice,['A','B']);
      assert.equal(submitted.data.bmi,24.2);assert.equal(submitted.data.bsa,1.82);assert.equal(submitted.data.sum,240);
      assert.equal((await platform(p1+'?view=overview','sponsor')).trend[0].enrolled,1);
      const comparison=await platform(p1+'/subjects/'+subject.id+'/compare?form='+followup.id,'crc');
      assert.equal(comparison.test_value.value,42);
      await platform(p1+'/subjects/'+subject.id+'/compare?form='+followup.id,'sponsor',undefined,403);
      await platform(p1+'/entries/'+submitted.id,'sponsor',undefined,404);
      await platform(p1+'/entries/'+submitted.id,'finance',undefined,404);
      assert.equal((await platform(p1+'/subjects/'+subject.id+'/workspace','cra')).entries[0].id,submitted.id);
      assert.equal((await platform(p1+'/subjects?priority=sdv','cra')).total,1);
      await platform(p1+'/queries','cra',{entry_id:submitted.id,field_key:'test_value',description:'Stale',expectedRevision:0},409);
      const query=await platform(p1+'/queries','cra',{entry_id:submitted.id,field_key:'lesions.0.location',description:'Check source value',due_date:'2000-01-01',expectedRevision:submitted.revision});
      const queryList=await platform(p1+'/queries?status=Open','cra');
      assert.equal(queryList.total,1);assert.equal(queryList.rows[0].entry_revision,submitted.revision);
      assert.equal((await platform(p1+'?view=overview','sponsor')).overdue[0].overdue,1);
      assert.equal((await platform(p1+'/subjects/'+subject.id+'/workspace','cra')).entries[0].open_queries,1);assert.equal(queryList.rows[0].subject_code,'SUB-001');
      assert.equal((await platform(p1+'/queries?subject='+subject2.id,'cra')).total,0);
      assert.equal((await platform(p1+'/subjects?priority=queries','cra')).rows[0].id,subject.id);
      await platform(p1+'/queries','sponsor',undefined,403);
      await platform(p1+'/queries/'+query.id,'crc',{action:'Respond',message:'Synthetic source confirmed'});
      await platform(p1+'/queries/'+query.id,'cra',{action:'Close',message:'Test verified'});
      await platform(p1+'/entries/'+submitted.id+'/attest','pi',{action:'Attest',reason:'Test review',password:'synthetic-pi-password',confirm:true,expectedRevision:submitted.revision});
      const attested=await platform(p1+'/entries/'+submitted.id,'cra');
      assert.deepEqual(attested.history.map((r:any)=>r.revision),[3,2,1]);
      assert.equal(attested.history[1].data.test_value,42);
      for(const field of ['test_value','event','choice','height','weight','bmi','bsa','sum','start','end','lesions.0.number','lesions.0.location'])await platform(p1+'/entries/'+submitted.id+'/sdv','cra',{field,status:'Verified',reason:'Test source',expectedRevision:attested.revision});
      assert.equal((await platform(p1+'?view=overview','sponsor')).overdue[0].overdue,0);
      assert.equal((await platform(p1+'?view=overview','sponsor')).stats.sdv,1);
      const next=await platform(p1+'/entries','crc',{subject_id:subject.id,form_id:followup.id,data:{test_value:43},status:'Submitted',expectedRevision:0});
      await platform(p1+'/entries/'+next.id+'/attest','pi',{action:'Attest',reason:'Test review',password:'synthetic-pi-password',confirm:true,expectedRevision:next.revision});
      await platform(p1+'/entries/'+next.id+'/sdv','cra',{field:'test_value',status:'Verified',reason:'Test source',expectedRevision:next.revision+1});
      await platform(p1+'/subjects/'+subject.id+'/status','pi',{status:'Completed',reason:'Test completion'});
      const doc=await platform(p1+'/operations','qa',{kind:'etmf',site_id:siteA.id,title:'Synthetic document',reference:'TEST-DOC',details:'Test only',file_name:'test.pdf',file_base64:Buffer.from('%PDF-1.4 synthetic test').toString('base64')});
      await platform(p1+'/operations/'+doc.id+'/file','finance',undefined,404);
      assert.equal((await platform(p1+'/operations/'+doc.id+'/file','qa')).filename,'test.pdf');
      assert.equal((await platform(p1+'/operations?kind=etmf&limit=1','qa')).rows[0].id,doc.id);
      assert.equal((await platform(p1+'/operations?kind=ctms','qa')).total,0);
      assert.ok((await platform(p1+'/audit?limit=1','sponsor')).total>1);
      const sponsorAudit=await platform(p1+'/audit?limit=100','sponsor');
      assert.ok(sponsorAudit.rows.some((x:any)=>x.action==='QUERY_ANSWERED'&&x.reason==='[Clinical details restricted]'));
      assert.ok(!sponsorAudit.rows.some((x:any)=>x.reason==='Synthetic source confirmed'));
      const platformBudget=await platform(p1+'/operations','sponsor',{kind:'budget',site_id:siteA.id,title:'Test budget',reference:'TEST-BUDGET',details:'Test only',amount:1000,currency:'INR'});
      assert.ok((await platform(p1+'/operations?kind=ctms','sponsor')).rows.some((x:any)=>x.id===platformBudget.id));
      assert.ok(!(await platform(p1+'/operations?kind=ctms','crc')).rows.some((x:any)=>x.id===platformBudget.id));
      await platform(p1+'/operations?kind=etmf','finance',undefined,404);
      await platform(p1+'/members','sponsor',{...auth(finance,'Finance user'),role:'Finance',site_id:siteA.id,valid_to:'2099-12-31'});
      const invoice=await platform(p1+'/operations','finance',{kind:'invoice',site_id:siteA.id,title:'Synthetic invoice',reference:'TEST-INV',details:'Test',amount:50,currency:'INR'});
      await platform(p1+'/operations/'+invoice.id,'finance',{action:'Submit',revision:1,reason:'Test'});
      await platform(p1+'/operations/'+invoice.id,'sponsor',{action:'Approve',revision:2,reason:'Test'});
      await platform(p1+'/operations/'+invoice.id,'finance',{action:'Record payment',revision:3,reason:'Test',payment_reference:'TEST-PAYMENT'},403);
      await platform(p1+'/operations/'+invoice.id,'sponsor',{action:'Record payment',revision:3,reason:'Test',payment_reference:'TEST-PAYMENT'});
      const settledFinance=(await platform(p1+'?view=overview','sponsor')).finance.find((x:any)=>x.currency==='INR');
      assert.equal(settledFinance.paid,50);assert.equal(settledFinance.unpaid_count,0);
      assert.equal((await platform(p1+'?view=overview','crc')).finance.length,0);
      assert.equal((await platform(p1+'?view=overview','finance')).finance.find((x:any)=>x.currency==='INR').paid,50);
      const pendingInvoice=await platform(p1+'/operations','finance',{kind:'invoice',site_id:siteA.id,title:'Pending synthetic invoice',reference:'TEST-INV-2',details:'Test',amount:75,currency:'INR',due_date:'2020-01-01'});
      await platform(p1+'/operations/'+pendingInvoice.id,'finance',{action:'Submit',revision:1,reason:'Test'});
      const pendingFinance=(await platform(p1+'?view=overview','sponsor')).finance.find((x:any)=>x.currency==='INR');
      assert.equal(pendingFinance.pending_count,1);assert.equal(pendingFinance.pending_amount,75);assert.equal(pendingFinance.overdue_count,0);
      await platform(p1+'/operations/'+pendingInvoice.id,'sponsor',{action:'Approve',revision:2,reason:'Test'});
      const overdueFinance=(await platform(p1+'?view=overview','sponsor')).finance.find((x:any)=>x.currency==='INR');
      assert.equal(overdueFinance.overdue_count,1);assert.equal(overdueFinance.overdue_amount,75);assert.equal(overdueFinance.unpaid_count,1);

      await platform(p1+'/operations/'+invoice.id,'sponsor',{action:'Record payment',revision:4,reason:'Test',payment_reference:'DUPLICATE'},409);
      await platform(p1+'/operations/'+pendingInvoice.id,'sponsor',{action:'Record payment',revision:3,reason:'Partial payment test',payment_reference:'PART-01',payment_amount:'25.50'});
      const part=(await platform(p1+'?view=overview','sponsor')).finance.find((x:any)=>x.currency==='INR');
      assert.equal(part.paid,75.5);assert.equal(part.overdue_amount,49.5);
      const ledger=await platform(p1+'/payments','sponsor');assert.equal(ledger.rows.length,2);
      await platform(p1+'/payments','crc',undefined,403);
      await platform(p1+'/operations/'+pendingInvoice.id,'sponsor',{action:'Record payment',revision:4,reason:'Overpay',payment_reference:'PART-02',payment_amount:50},409);
      await platform(p1+'/operations/'+pendingInvoice.id,'sponsor',{action:'Record payment',revision:4,reason:'Duplicate',payment_reference:'part-01',payment_amount:20},409);
      await platform(p1+'/operations/'+pendingInvoice.id,'sponsor',{action:'Record payment',revision:4,reason:'Final',payment_reference:'PART-02',payment_amount:'49.50'});
      assert.equal((await platform(p1+'?view=overview','sponsor')).finance.find((x:any)=>x.currency==='INR').paid,125);


      const validation=await platform(p1+'/operations','qa',{kind:'validation',site_id:siteA.id,title:'Synthetic test',reference:'TEST',details:'Test only'});
      await platform(p1+'/operations/'+validation.id,'qa',{action:'Submit',revision:1,reason:'Test'});
      await platform(p1+'/operations/'+validation.id,'sponsor',{action:'Approve',revision:2,reason:'Test'});
      await platform(p1+'/members','sponsor',{...auth(sponsor,'Sponsor A'),role:'CRA',site_id:siteA.id,valid_to:'2099-12-31'});
      await platform(p1+'/entries/'+submitted.id,'sponsor',undefined,404);
      await platform(p1+'/queries','sponsor',undefined,403);
      // Large worklist fixture exists ONLY in isolated local PGlite. No hosted data is inserted.
      const otherSite=await platform(p1+'/sites','sponsor',{code:'0002',hospital:'Second synthetic facility',pi_name:'Test PI',ec_reference:'TEST-EC',status:'Active',target:10,cro_id:cro1.id});
      await pg.query(`INSERT INTO clinxel_platform.subjects(id,study_id,site_id,code,status,created_by)
        SELECT 'bulk-fixture-'||n,$1,$2,'BULK-'||lpad(n::text,4,'0'),'Screen Failure',$3 FROM generate_series(1,501) n`,[st1.id,siteA.id,crc]);
      await pg.query(`INSERT INTO clinxel_platform.subjects(id,study_id,site_id,code,status,created_by) VALUES ('other-site-fixture',$1,$2,'OTHER-SITE-ONLY','Screen Failure',$3)`,[st1.id,otherSite.id,operator]);
      assert.equal((await platform(p1+'/subjects?search=BULK&page=21&limit=25','cra')).rows.length,1);
      assert.equal((await platform(p1+'/subjects?search=BULK&page=21&limit=25','cra')).total,501);
      assert.equal((await platform(p1+'/subjects?search=OTHER-SITE-ONLY','crc')).total,0);
      await platform(p1+'/subjects/other-site-fixture/workspace','crc',undefined,404);
      await platform(p1+'/control','sponsor',{action:'Lock',reason:'Test lock'});
      await platform(p1+'/entries','crc',{subject_id:subject.id,form_id:form.id,data:{test_value:43},status:'Submitted',expectedRevision:attested.revision,reason:'Test denied'},423);
      assert.equal((await platform(p1,'sponsor')).stats.verified,2);
      assert.equal((await platform(p1,'sponsor')).subjects.length,0);
      // Add known synthetic observations only to the isolated local PostgreSQL fixture.
      // Ten verified subjects, plus an unverified and an unresolved-query entry, and one screen failure.
      await pg.query(`INSERT INTO clinxel_platform.subjects(id,study_id,site_id,code,status,created_by,enrolled_at)
        SELECT 'analysis-fixture-'||n,$1,$2,'ANALYSIS-'||n,CASE WHEN n=13 THEN 'Screen Failure' ELSE 'Completed' END,$3,now()
        FROM generate_series(1,13) n`,[st1.id,siteA.id,crc]);
      await pg.query(`INSERT INTO clinxel_platform.entries(id,study_id,site_id,subject_id,form_id,data,status,verified,created_by)
        SELECT 'analysis-entry-'||n,$1,$2,'analysis-fixture-'||n,$3,jsonb_build_object('test_value',n*10,'predictor',n*2,'category',CASE WHEN n<=5 THEN 'A' ELSE 'B' END),'Attested',n<>11,$4
        FROM generate_series(1,13) n`,[st1.id,siteA.id,form.id,crc]);
      await pg.query(`INSERT INTO clinxel_platform.queries(id,study_id,site_id,entry_id,field_key,description,status,created_by)
        VALUES('analysis-query',$1,$2,'analysis-entry-12','test_value','Synthetic unresolved query','Open',$3)`,[st1.id,siteA.id,cra]);
      const mapped=await platform(mappingPath+'/'+numericMapping.id+'/result','sponsor');
      assert.equal(mapped.cohort,13);assert.equal(mapped.observed,11);assert.equal(mapped.unavailable,2);assert.equal(mapped.summary.mean,53.82);assert.equal(mapped.summary.median,50);
      assert.equal(mapped.suppressed,false);assert.ok(!JSON.stringify(mapped).includes('analysis-fixture'));
      const categories=await platform(mappingPath+'/'+categoryMapping.id+'/result','sponsor');
      assert.deepEqual(categories.summary,[{category:'A',count:5},{category:'B',count:5}]);assert.equal(categories.observed,10);
      const regression=await platform(mappingPath+'/'+regressionMapping.id+'/result','sponsor');
      assert.equal(regression.observed,10);assert.equal(regression.summary.slope,5);assert.equal(regression.summary.r_squared,1);
      const group=await platform(mappingPath+'/'+welchMapping.id+'/result','sponsor');
      assert.equal(group.observed,10);assert.deepEqual(group.summary.map((g:any)=>g.mean).sort((a:number,b:number)=>a-b),[30,80]);
      const km=await platform(mappingPath+'/'+survivalMapping.id+'/result','sponsor');
      assert.equal(km.observed,10);assert.equal(km.summary.find((r:any)=>r.day===30).survival,70);
      assert.equal(km.summary.find((r:any)=>r.day===60).survival,50);
      await pg.query(`UPDATE clinxel_platform.entries SET data=jsonb_set(data,'{category}','"A"') WHERE id='analysis-entry-6'`);
      assert.equal((await platform(mappingPath+'/'+categoryMapping.id+'/result','sponsor')).suppressed,true);
      await platform(mappingPath+'/'+categoryMapping.id+'/review','sponsor',{action:'Retire',reference:'Locked change'},423);
      await platform(p1+'/entries/analysis-entry-1','sponsor',undefined,404);
      // Test the DB-side authorization even if the API route guard were accidentally bypassed.
      await pg.exec('BEGIN; SET LOCAL ROLE clinxel_edge_runtime');
      try{
        await pg.query("SELECT set_config('clinxel.actor_id',$1,true)",[finance]);
        assert.equal((await pg.query('SELECT clinxel_platform.analysis_result($1,$2) AS result',[st1.id,numericMapping.id])).rows[0].result,null);
        // Finance has an explicit site role in sponsor A by this point: branding and effective subscription are visible, not sponsor support.
        assert.equal((await pg.query('SELECT count(*)::int AS n FROM clinxel_platform.commercial_settings WHERE company_id=$1',[c1.id])).rows[0].n,1);
        assert.equal((await pg.query('SELECT count(*)::int AS n FROM clinxel_platform.company_branding WHERE company_id=$1',[c1.id])).rows[0].n,1);
        assert.equal((await pg.query('SELECT count(*)::int AS n FROM clinxel_platform.support_tickets WHERE company_id=$1',[c1.id])).rows[0].n,0);
        await pg.query("SELECT set_config('clinxel.actor_id',$1,true)",[crc]);
        assert.equal((await pg.query('SELECT count(*)::int AS n FROM clinxel_platform.commercial_settings WHERE company_id=$1',[c2.id])).rows[0].n,0);
        assert.equal((await pg.query('SELECT count(*)::int AS n FROM clinxel_platform.company_branding WHERE company_id=$1',[c2.id])).rows[0].n,0);
        await pg.query("SELECT set_config('clinxel.actor_id',$1,true)",[sponsor]);
        assert.equal((await pg.query("UPDATE clinxel_platform.commercial_settings SET state='Suspended' WHERE company_id=$1 RETURNING company_id",[c1.id])).rows.length,0);
        assert.equal((await pg.query('SELECT count(*)::int AS n FROM clinxel_platform.entries WHERE study_id=$1',[st1.id])).rows[0].n,0);
        assert.equal((await pg.query('SELECT clinxel_platform.analysis_result($1,$2) AS result',[st2.id,numericMapping.id])).rows[0].result,null);
      }finally{await pg.exec('ROLLBACK')}

      assert.equal((await edgeApi('/sites','dm')).length,0,'Ungrouped central staff must never inherit study-wide data');
      const mainCro=await edgeApi('/access/cros','staging',{code:'MAIN-TEST',name:'Synthetic main CRO'},201);
      await edgeApi('/access/cros/'+mainCro.id+'/sites','staging',{siteIds:[site.id,site2.id],reason:'Synthetic full study delegation'});
      for(const member of [pm,dm,qa,finance])await edgeApi('/access/users/'+member+'/assignment','staging',{cro_id:mainCro.id,siteIds:[],valid_to:'2099-12-31',reason:'Synthetic central team delegation'});
      assert.equal((await edgeApi('/sites','crc')).length,1);
      const own=await edgeApi('/participants','crc');assert.equal(own.length,1);assert.equal(own[0].id,participant.id);
      await edgeApi('/participants/'+participant2.id+'/profile','crc',undefined,404);
      await edgeApi('/visits/'+visit2+'/ecrf','crc',undefined,404);
      await edgeApi('/visits/'+visit2+'/ecrf/VITALS','crc',{data:{}},404);
      const reviewed=await edgeApi('/participants','cra');assert.equal(reviewed.length,1);assert.equal(reviewed[0].full_name,'[RESTRICTED]');
      await edgeApi('/visits/'+visitId+'/ecrf/VITALS','cra',{data:{}},403);
      await edgeApi('/participants','sponsor',undefined,403);
      // Performance regression guard: SELECTs include authorization, dashboard counts and charts.
      let before=queryCount;
      const sponsorDashboard=await edgeApi('/dashboard','sponsor');
      assert.equal(sponsorDashboard.kpis.totalSites,2);assert.equal(sponsorDashboard.kpis.totalEnrolled,2);
      assert.equal(sponsorDashboard.worklist.length,0);
      assert.equal(sponsorDashboard.charts.siteKpis.length,2);
      for(const key of ['totalEnrolled','openQueries','overdueQueries','completedVisits','verifiedVisits','upcomingFollowups','overdueFollowups']){
        assert.equal(sum(sponsorDashboard.charts.siteKpis,key),Number(sponsorDashboard.kpis[key]),'Site drilldown must match study KPI: '+key);
      }
      assert.equal(sponsorDashboard.charts.siteKpis.filter((r:any)=>r.status==='Active').length,sponsorDashboard.kpis.activeSites);
      assert.ok(!JSON.stringify(sponsorDashboard.charts.siteKpis).includes('Synthetic participant'));
      assert.ok(sponsorDashboard.charts.siteKpis.every((r:any)=>!('participant_id' in r)&&!('participant_record_id' in r)));
      assert.equal(queryCount-before,3,'Hosted dashboard must use just three database statements');
      const insights=await edgeApi('/reports/sponsor-insights','sponsor');
      assert.equal(insights.cohort.enrolled,2);assert.equal(insights.cohort.age_n,2);
      assert.equal(insights.siteRows.length,2);assert.equal(sum(insights.siteRows,'enrolled'),2);
      assert.ok(!JSON.stringify(insights).includes('Synthetic participant'));
      await edgeApi('/reports/sponsor-insights','crc',undefined,403);
      await edgeApi('/reports/sponsor-insights','cra',undefined,403);
      await edgeApi('/reports/sponsor-insights','dm',undefined,403);
      assert.equal((await edgeApi('/reports/sponsor-insights','staging')).cohort.enrolled,2);
      before=queryCount;
      const crcDashboard=await edgeApi('/dashboard','crc');
      assert.equal(crcDashboard.kpis.totalSites,1);assert.equal(crcDashboard.kpis.totalEnrolled,1);
      assert.equal(crcDashboard.charts.siteRecruitment.length,1);
      assert.equal(crcDashboard.charts.siteKpis.length,1);
      assert.equal(crcDashboard.charts.siteKpis[0].site_code,'TEST01');
      for(const key of ['totalEnrolled','openQueries','overdueQueries','completedVisits','verifiedVisits','upcomingFollowups','overdueFollowups'])assert.equal(sum(crcDashboard.charts.siteKpis,key),Number(crcDashboard.kpis[key]),'Scoped site drilldown '+key);
      assert.equal(queryCount-before,3,'CRC dashboard including worklist must use three database statements');
      before=queryCount;
      const optimizedProfile=await edgeApi('/participants/'+participant.id+'/profile','crc');
      assert.equal(optimizedProfile.participant.id,participant.id);assert.equal(optimizedProfile.visits.length,8);
      assert.equal(optimizedProfile.pii.full_name,'Synthetic participant');
      assert.equal(queryCount-before,3,'Profile must use just three database statements');
      const maskedProfile=await edgeApi('/participants/'+participant.id+'/profile','cra');
      assert.equal(maskedProfile.pii.full_name,'[RESTRICTED - PII]');
      assert.equal(maskedProfile.participant.initials,'[RESTRICTED]');
      before=queryCount;
      await edgeApi('/management','sponsor');
      assert.equal(queryCount-before,5,'Management overview must not execute separate readiness queries');
      console.log('Performance regression checks: dashboard=3 SQL statements; profile=3; management=5 (including authorization).');
      await edgeApi('/reports/summary','sponsor');
      await edgeApi('/participants','staging',{},403);
      const roleQuery=await edgeApi('/queries','cra',{site_id:site.id,participant_record_id:participant.id,visit_id:visitId,description:'Check test value'},201);
      await edgeApi('/queries/'+roleQuery.id+'/close','crc',{},403);
      await edgeApi('/queries/'+roleQuery.id+'/respond','crc',{message:'Checked synthetic value'});
      await edgeApi('/queries/'+roleQuery.id+'/close','cra',{});
      await edgeApi('/queries/'+roleQuery.id+'/reopen','crc',{reason:'No'},403);
      await edgeApi('/queries/'+roleQuery.id+'/reopen','cra',{reason:'Verify source again'});
      const reopened=(await edgeApi('/queries','cra')).find((q:any)=>q.id===roleQuery.id);assert.equal(reopened.status,'Reopened');
      await edgeApi('/queries/'+roleQuery.id+'/respond','crc',{message:'Rechecked'});
      await edgeApi('/queries/'+roleQuery.id+'/close','cra',{});
      await edgeApi('/queries','cra',{site_id:site2.id,participant_record_id:participant2.id,description:'Forbidden'},404);
      await edgeApi('/access/users','crc',undefined,403);
      await edgeApi('/access/users','staging',{full_name:'New test CRC',email:'new-crc@example.invalid',organization:'Test',role:'Clinical Research Coordinator',siteIds:[site2.id],valid_to:'2099-12-31',password:'synthetic-password'},201);
      // An issued account must set a private password before any study data is returned.
      assert.equal(authMetadata[created].clinxel_password_change_required,true);
      createdLogin=issue(created);const initialLogin=createdLogin;
      assert.equal((await edgeApi('/users','created')).currentUser.passwordChangeRequired,true);
      await edgeApi('/participants','created',undefined,403);
      await edgeApi('/auth/password','created',{currentPassword:'incorrect',newPassword:'personal-password-1'},403);
      await edgeApi('/auth/password','created',{currentPassword:'synthetic-password',newPassword:'personal-password-1'});
      assert.equal(authMetadata[created].clinxel_password_change_required,false);
      await edgeApi('/users',initialLogin,undefined,401);
      createdLogin=issue(created);
      assert.equal((await edgeApi('/users','created')).currentUser.passwordChangeRequired,false);
      assert.equal((await edgeApi('/participants','created'))[0].id,participant2.id);
      await edgeApi('/reports/summary','staging');
      await edgeApi('/participants','staging',undefined,403);
      await edgeApi('/access/users','sponsor',undefined,403);
      await edgeApi('/access/users/'+created+'/password','sponsor',{newPassword:'temp-password-123',reason:'test',confirm:true},403);
      await edgeApi('/access/users/'+created+'/password','crc',{newPassword:'temp-password-123',reason:'test',confirm:true},403);
      await edgeApi('/access/users/'+'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'+'/password','staging',{newPassword:'temp-password-123',reason:'test',confirm:true},404);
      const registered=await edgeApi('/participants','pi',{site_id:site2.id,initials:'XX',age:56,gender:'Male',full_name:'Test newly registered',primary_phone:'0000011111',screening_date:'2026-01-01',consent_date:'2026-01-01',implantation_date:'2026-01-01'},201);
      const subjectPath='/participants/'+registered.id;
      assert.equal(registered.status,'Screened');assert.equal(registered.participantId,null);
      assert.equal((await edgeApi('/dashboard','created')).worklist.some((r:any)=>r.id===registered.id),true);
      assert.equal((await edgeApi('/dashboard','crc')).worklist.some((r:any)=>r.id===registered.id),false);
      assert.equal((await edgeApi('/dashboard','sponsor')).worklist.length,0);
      assert.equal((await edgeApi(subjectPath+'/profile','created')).visits.length,0);
      const initialPatient=await edgeApi(subjectPath+'/profile','created');
      const correction={age:57,full_name:'Synthetic corrected subject',primary_phone:'0000011112',reason:'Synthetic source correction',expectedUpdatedAt:initialPatient.participant.updated_at};
      await edgeApi(subjectPath+'/details','crc',correction,404);
      await edgeApi(subjectPath+'/details','cra',correction,403);
      await edgeApi(subjectPath+'/details','created',{...correction,reason:''},400);
      await edgeApi(subjectPath+'/details','created',correction);
      const corrected=await edgeApi(subjectPath+'/profile','pi');
      assert.equal(corrected.participant.age,57);assert.equal(corrected.pii.full_name,'Synthetic corrected subject');
      assert.ok(corrected.auditTrail.some((a:any)=>a.action==='CORRECT_PATIENT_DETAILS'&&a.field_name==='full_name'&&!String(a.new_value).includes('Synthetic corrected subject')));
      await edgeApi(subjectPath+'/details','pi',{...correction,age:58},409);
      await edgeApi(subjectPath+'/details','pi',{primary_phone:'0000011113',reason:'Synthetic contact correction',expectedUpdatedAt:corrected.participant.updated_at});

      await edgeApi(subjectPath+'/enroll','created',{enrolment_date:'2026-01-01'},409);
      const responses=Object.fromEntries(ELIGIBILITY_CRITERIA.map(c=>[c.key,c.expected]));
      const legacyPath='/participants/'+participant2.id;
      const legacyBefore=await edgeApi(legacyPath+'/profile','pi');
      assert.equal(legacyBefore.eligibilityMode,'Retrospective');
      await edgeApi(legacyPath+'/eligibility','crc',{responses,notes:'Cross site'},404);
      await edgeApi('/participants/'+participant.id+'/eligibility','pi',{responses,notes:'Cross site'},404);
      await edgeApi(legacyPath+'/eligibility','pi',{responses},400);
      await edgeApi(legacyPath+'/eligibility','pi',{responses,notes:'Synthetic source reference; historical checklist missing'});
      await edgeApi(legacyPath+'/eligibility','created',{responses,notes:'Cannot overwrite pending'},409);
      await edgeApi(legacyPath+'/eligibility/review','pi',{decision:'Eligible',reason:'No retroactive approval',source_reviewed:true,consent_verified:true},400);
      await edgeApi(legacyPath+'/eligibility/review','pi',{decision:'Returned',reason:'Clarify synthetic historical evidence',source_reviewed:true});
      await edgeApi(legacyPath+'/eligibility','created',{responses,notes:'Synthetic historical source evidence clarified'});
      await edgeApi(legacyPath+'/eligibility/review','created',{decision:'Retrospective Reviewed',reason:'No',source_reviewed:true},403);
      await edgeApi(legacyPath+'/eligibility/review','pi',{decision:'Retrospective Reviewed',reason:'Historical evidence reviewed; not retroactive approval',source_reviewed:true});
      const legacyAfter=await edgeApi(legacyPath+'/profile','pi');
      assert.equal(legacyAfter.eligibility.final_status,'Retrospective Reviewed');
      assert.equal(legacyAfter.eligibilityMode,null);
      assert.equal(legacyAfter.participant.status,legacyBefore.participant.status);
      assert.equal(legacyAfter.participant.participant_id,legacyBefore.participant.participant_id);
      assert.deepEqual(legacyAfter.visits,legacyBefore.visits);
      assert.deepEqual(legacyAfter.consents,legacyBefore.consents);
      await edgeApi(legacyPath+'/eligibility','created',{responses,notes:'Cannot change reviewed history'},409);
      assert.equal((await edgeApi(subjectPath+'/profile','pi')).eligibilityMode,'Prospective');
      await edgeApi(subjectPath+'/eligibility','cra',{responses},403);
      await edgeApi(subjectPath+'/eligibility','crc',{responses},404);
      await edgeApi(subjectPath+'/eligibility','pi',{responses});
      await edgeApi(subjectPath+'/eligibility','created',{responses},409);
      await edgeApi(subjectPath+'/eligibility/review','pi',{decision:'Returned',reason:'Clarify synthetic evidence',source_reviewed:true});
      await edgeApi(subjectPath+'/consent','created',{icf_version:'wrong'},400);
      const draftConsent=await edgeApi(subjectPath+'/consent','created',{status:'Draft'},201);
      assert.equal(draftConsent.status,'Draft');
      const draftProfile=await edgeApi(subjectPath+'/profile','created');
      assert.equal(draftProfile.consents[0].patient_signed,0);
      await edgeApi(subjectPath+'/consent','created',{status:'Submitted'},400);
      const evidence={icf_version:'ICF v2.0',pis_version:'PIS v2.0',consent_language:'English',person_obtaining_consent:'Test PI',consent_date:'2026-01-01',consent_time:'10:00',signed_document_ref:'TEST-EVIDENCE',patient_signed:true,discussion_documented:false,questions_opportunity:false,risks_benefits_explained:false};
      await edgeApi(subjectPath+'/consent','pi',evidence,201);
      const submittedConsent=await edgeApi(subjectPath+'/profile','pi');
      await edgeApi(subjectPath+'/consent/return','created',{reason:'Synthetic date correction',expectedUpdatedAt:submittedConsent.participant.updated_at});
      assert.equal((await edgeApi(subjectPath+'/profile','pi')).consents[0].verification_status,'Returned');
      await edgeApi(subjectPath+'/consent','created',evidence,201);
      await edgeApi(subjectPath+'/eligibility','created',{responses});
      await edgeApi(subjectPath+'/eligibility/review','created',{decision:'Eligible',reason:'No',source_reviewed:true,consent_verified:true},403);
      await edgeApi(subjectPath+'/eligibility/review','pi',{decision:'Eligible',reason:'Synthetic review',source_reviewed:true,consent_verified:false},409);
      await edgeApi(subjectPath+'/eligibility/review','pi',{decision:'Eligible',reason:'Synthetic review',source_reviewed:true,consent_verified:true});
      await edgeApi(subjectPath+'/eligibility','pi',{responses},409);
      const approvedProfile=await edgeApi(subjectPath+'/profile','pi');
      await edgeApi(subjectPath+'/details','pi',{age:58,reason:'Synthetic age evidence correction',expectedUpdatedAt:approvedProfile.participant.updated_at});
      const returned=await edgeApi(subjectPath+'/profile','created');assert.equal(returned.participant.status,'Screened');assert.equal(returned.eligibility.final_status,'Returned');assert.equal(returned.consents[0].verification_status,'Returned');
      await edgeApi(subjectPath+'/enroll','pi',{enrolment_date:'2026-01-01'},409);
      await edgeApi(subjectPath+'/consent','pi',evidence,201);
      // Electronic answer capture is optional, actual source-verified eligibility is not.
      const sourceReview={decision:'Eligible',reason:'Synthetic source re-review',source_reviewed:true,consent_verified:true,all_criteria_met_from_source:true,source_reference:'SYNTHETIC-SOURCE-ELIGIBILITY'};
      await edgeApi(subjectPath+'/eligibility','pi',{responses:{I1:'No',E1:'No'}});
      await edgeApi(subjectPath+'/eligibility/review','pi',sourceReview,409);
      await edgeApi(subjectPath+'/eligibility/review','pi',{decision:'Returned',reason:'Correct synthetic evidence',source_reviewed:true});
      await edgeApi(subjectPath+'/consent','pi',evidence,201);
      const partial=await edgeApi(subjectPath+'/eligibility','created',{responses:{I1:'Yes'}});
      assert.equal(partial.status,'Saved');assert.equal(partial.missingItems.length,ELIGIBILITY_CRITERIA.length-1);
      await edgeApi(subjectPath+'/eligibility/review','created',sourceReview,403);
      await edgeApi(subjectPath+'/eligibility/review','pi',{...sourceReview,all_criteria_met_from_source:false},409);
      await edgeApi(subjectPath+'/eligibility/review','pi',{...sourceReview,source_reference:''},409);
      await edgeApi(subjectPath+'/eligibility/review','pi',sourceReview);
      const partialApproved=await edgeApi(subjectPath+'/profile','pi');
      assert.equal(JSON.parse(partialApproved.eligibility.criteria_json).responses.E1,'Unknown');
      assert.equal(JSON.parse(partialApproved.eligibility.criteria_json).sourceConfirmation.allCriteriaMet,true);
      const enrolled=await edgeApi(subjectPath+'/enroll','pi',{enrolment_date:'2026-01-01'},201);
      assert.equal(enrolled.visitsCreated,8);
      const afterEnrollment=await edgeApi(subjectPath+'/profile','pi');
      const late={responses:{E1:'No'},reason:'Synthetic late transcription from source',expectedUpdatedAt:afterEnrollment.eligibility.updated_at};
      await edgeApi(subjectPath+'/eligibility/supplement','crc',late,404);
      await edgeApi(subjectPath+'/eligibility/supplement','created',{...late,responses:{I1:'No'}},400);
      await edgeApi(subjectPath+'/eligibility/supplement','created',late);
      await edgeApi(subjectPath+'/eligibility/supplement','pi',late,409);
      const afterSupplement=await edgeApi(subjectPath+'/profile','pi');
      const lateData=JSON.parse(afterSupplement.eligibility.criteria_json);
      assert.equal(lateData.responses.E1,'Unknown');assert.equal(lateData.supplementalDocumentation.E1.value,'No');assert.equal(afterSupplement.eligibility.confirmed_at,afterEnrollment.eligibility.confirmed_at);
      await edgeApi(subjectPath+'/eligibility/supplement','pi',{responses:{E2:'Yes'},reason:'Synthetic source discrepancy',expectedUpdatedAt:afterSupplement.eligibility.updated_at});
      const deviationProfile=await edgeApi(subjectPath+'/profile','pi');
      assert.ok(deviationProfile.deviations.some((d:any)=>d.category==='Eligibility discrepancy'&&Number(d.ec_reporting_required)===1));
      assert.equal(deviationProfile.participant.status,'Active');
      await edgeApi(subjectPath+'/details','pi',{implantation_date:'2025-12-31',expectedUpdatedAt:afterEnrollment.participant.updated_at,reason:'Protect visit anchor'},409);
      await edgeApi(subjectPath+'/details','pi',{primary_phone:'0000011114',expectedUpdatedAt:afterEnrollment.participant.updated_at,reason:'Synthetic phone correction'});

      const profile=await edgeApi(subjectPath+'/profile','created');assert.equal(profile.visits.length,8);assert.equal(profile.consents[0].verification_status,'Verified');
      await edgeApi(subjectPath+'/enroll','created',{enrolment_date:'2026-01-01'},409);
      const v0=profile.visits.find((v:any)=>v.visit_number==='V0'),v1=profile.visits.find((v:any)=>v.visit_number==='V1');
      const baseForm={status:'Submitted',visitMode:'In-clinic',actualVisitDate:'2026-01-01',expectedVersion:0,expectedVisitVersion:v0.version};
      const edcPath='/visits/'+v0.id+'/ecrf',initialEdc=await edgeApi(edcPath,'created');
      // Date-only entry must save a valid out-of-window date without creating an empty form.
      await edgeApi(edcPath+'/batch','created',{...baseForm,actualVisitDate:'2026-02-01',forms:[]});
      const dateOnly=await edgeApi(edcPath,'created');
      assert.equal(dateOnly.visit.actual_visit_date,'2026-02-01');assert.equal(dateOnly.forms.length,0);
      assert.equal(dateOnly.queries.filter((q:any)=>q.field_name==='actual_visit_date').length,1);
      const histCode='PMP_RISK_HISTORY_V2',histDef=initialEdc.definitions[histCode];
      assert.ok(histDef.fields.some((f:any)=>f.key==='diabetes_therapy'));
      assert.ok(histDef.fields.some((f:any)=>f.key==='other_illness'&&f.required===false));
      const historyData=Object.fromEntries(histDef.fields.filter((f:any)=>f.required!==false).map((f:any)=>[f.key,f.type==='select'?(f.key==='diabetes_therapy'?'Not applicable':'No'):f.type==='number'?1:'Synthetic category']));
      const demographics={formCode:'DEMOGRAPHICS',status:'Submitted',expectedVersion:0,data:{height_cm:170,weight_kg:68,smoking_status:'Never',alcohol:'No',physical_activity:'Active',bmi:999}};
      const history={formCode:histCode,status:'Submitted',expectedVersion:0,data:historyData};
      const batch={...baseForm,expectedVisitVersion:dateOnly.visit.version,forms:[demographics,history]};
      await edgeApi(edcPath+'/batch','created',{...batch,forms:[demographics,{...history,data:{diabetes:'bogus'}}]},400);
      const unchanged=await edgeApi(edcPath,'created');assert.equal(unchanged.forms.length,0);assert.equal(unchanged.visit.version,dateOnly.visit.version);assert.equal(unchanged.visit.actual_visit_date,'2026-02-01');
      await edgeApi(edcPath+'/batch','crc',batch,404);
      await edgeApi(edcPath+'/batch','cra',batch,403);
      const batchResult=await edgeApi(edcPath+'/batch','pi',batch);assert.equal(batchResult.formsSaved,2);
      const saved=await edgeApi(edcPath,'created');
      assert.equal(saved.visit.actual_visit_date,'2026-01-01');assert.equal(saved.visit.version,Number(dateOnly.visit.version)+1);
      assert.equal(saved.forms.length,2);assert.equal(saved.queries.filter((q:any)=>q.field_name==='actual_visit_date').length,1);
      assert.equal(saved.queries.find((q:any)=>q.field_name==='actual_visit_date').current_value,'2026-01-01');
      await edgeApi(edcPath+'/batch','created',{...batch,expectedVisitVersion:saved.visit.version,actualVisitDate:'2026-02-01',forms:[]},400);
      await edgeApi(edcPath+'/batch','created',{...batch,expectedVisitVersion:saved.visit.version,actualVisitDate:'2026-02-01',correctionReason:'Synthetic actual date correction',forms:[]});
      const correctedDate=await edgeApi(edcPath,'created');assert.equal(correctedDate.visit.actual_visit_date,'2026-02-01');
      assert.equal(correctedDate.queries.filter((q:any)=>q.field_name==='actual_visit_date').length,1);
      assert.equal(correctedDate.forms.find((f:any)=>f.form_code==='DEMOGRAPHICS').version,saved.forms.find((f:any)=>f.form_code==='DEMOGRAPHICS').version);
      await edgeApi(edcPath+'/batch','created',{...batch,expectedVisitVersion:correctedDate.visit.version,correctionReason:'Synthetic source date restored',forms:[]});

      // Saving a draft never raises an automatic numeric query. Valid corrections
      // clear untouched system range checks only; human/reopened queries are preserved.
      let vitalSnapshot=await edgeApi(edcPath,'pi');
      const vitals={systolic_bp:12,diastolic_bp:7,pulse_rate:75,temp_c:36.5,resp_rate:20,physical_exam_result:'Synthetic exam',ecg_result:'Normal'};
      const vitalEntry=(data:any,status:string,expectedVersion:number)=>({formCode:'VITALS',data,status,expectedVersion});
      const vitalSave=(forms:any[],reason?:string)=>({...baseForm,expectedVisitVersion:vitalSnapshot.visit.version,forms,correctionReason:reason});
      await edgeApi(edcPath+'/batch','created',vitalSave([vitalEntry(vitals,'Draft',0)]));
      vitalSnapshot=await edgeApi(edcPath,'pi');
      assert.equal(vitalSnapshot.queries.filter((q:any)=>q.form_code==='VITALS').length,0);
      await edgeApi(edcPath+'/batch','created',vitalSave([vitalEntry(vitals,'Submitted',vitalSnapshot.forms.find((f:any)=>f.form_code==='VITALS').version)]));
      vitalSnapshot=await edgeApi(edcPath,'pi');
      const autoQuery=vitalSnapshot.queries.find((q:any)=>q.field_name==='systolic_bp');
      assert.equal(autoQuery.status,'Open');assert.equal(autoQuery.original_value,'12');
      const human=await edgeApi('/queries','dm',{site_id:site2.id,participant_record_id:vitalSnapshot.visit.participant_record_id,visit_id:v0.id,form_code:'VITALS',field_name:'systolic_bp',description:'Synthetic CRA source question'},201);
      const correct={...vitals,systolic_bp:120,diastolic_bp:71};
      const correctedVitals=await edgeApi(edcPath+'/batch','pi',vitalSave([vitalEntry(correct,'Submitted',vitalSnapshot.forms.find((f:any)=>f.form_code==='VITALS').version)],'Synthetic reviewed measurement correction'));
      assert.equal(correctedVitals.clearedQueries,1);
      vitalSnapshot=await edgeApi(edcPath,'pi');
      assert.equal(vitalSnapshot.queries.find((q:any)=>q.id===autoQuery.id).status,'Closed');
      assert.equal(vitalSnapshot.queries.find((q:any)=>q.id===human.id).status,'Open');
      assert.ok((await edgeApi('/queries/'+autoQuery.id+'/messages','pi')).some((m:any)=>m.sender_name==='System Edit Check'));
      // Recheck an untouched legacy query against already-submitted data without rewriting the form.
      scoped=false;
      const legacyId='QRY-LEGACY-SYNTHETIC';
      await pg.query("INSERT INTO clinxel_pmp.queries(id,site_id,participant_record_id,visit_id,form_code,field_name,description,category,status,raised_by,raised_at) VALUES ($1,$2,$3,$4,'VITALS','systolic_bp',$5,'Out-of-range value','Open','System Edit Check',$6)",[legacyId,site2.id,vitalSnapshot.visit.participant_record_id,v0.id,autoQuery.description,new Date().toISOString()]);
      scoped=true;
      const revision=vitalSnapshot.forms.find((f:any)=>f.form_code==='VITALS').version;
      await edgeApi(edcPath+'/recheck-vitals','crc',{expectedVisitVersion:vitalSnapshot.visit.version,expectedVersion:revision},404);
      await edgeApi(edcPath+'/recheck-vitals','cra',{expectedVisitVersion:vitalSnapshot.visit.version,expectedVersion:revision},403);
      await edgeApi(edcPath+'/recheck-vitals','pi',{expectedVisitVersion:vitalSnapshot.visit.version,expectedVersion:revision-1},409);
      const recheck=await edgeApi(edcPath+'/recheck-vitals','pi',{expectedVisitVersion:vitalSnapshot.visit.version,expectedVersion:revision});
      assert.equal(recheck.clearedQueries,1);
      const rechecked=await edgeApi(edcPath,'pi');
      assert.equal(rechecked.forms.find((f:any)=>f.form_code==='VITALS').version,revision);
      assert.equal(rechecked.queries.find((q:any)=>q.id===legacyId).status,'Closed');
      assert.equal(rechecked.queries.find((q:any)=>q.id===human.id).status,'Open');
      // Regression: a site response alone is not closure. Explicit recheck can close
      // only corrected automatic flags, preserving the original response and monitor queries.
      const answeredId='QRY-ANSWERED-SYSTEM-SYNTHETIC',legacyWindowId='QRY-LEGACY-WINDOW-SYNTHETIC',reopenedId='QRY-REOPENED-SYSTEM-SYNTHETIC';
      scoped=false;
      for(const [id,form,field,description,category] of [
        [answeredId,'VITALS','systolic_bp',autoQuery.description,'Out-of-range value'],
        [legacyWindowId,'VITALS','actual_visit_date','Actual visit date is outside the scheduled visit window. Review the reason.','Visit window review'],
        [reopenedId,'VITALS','systolic_bp',autoQuery.description,'Out-of-range value'],
      ])await pg.query("INSERT INTO clinxel_pmp.queries(id,site_id,participant_record_id,visit_id,form_code,field_name,description,category,status,raised_by,raised_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'Open','System Edit Check',$9)",[id,site2.id,rechecked.visit.participant_record_id,v0.id,form,field,description,category,new Date().toISOString()]);
      scoped=true;
      const windowId=rechecked.queries.find((q:any)=>q.field_name==='actual_visit_date').id;
      for(const id of [answeredId,windowId,legacyWindowId,reopenedId]){
        await new Promise(r=>setTimeout(r,5));
        await edgeApi('/queries/'+id+'/respond','pi',{message:'Synthetic source correction recorded'});
      }
      await edgeApi('/queries/'+reopenedId+'/reopen','dm',{reason:'Independent reviewer requests more evidence'});
      await edgeApi('/queries/'+reopenedId+'/respond','pi',{message:'Synthetic response after reopening'});
      const recheckRequest={expectedVisitVersion:rechecked.visit.version,expectedVitalVersion:revision};
      await edgeApi(edcPath+'/recheck-system-queries','crc',recheckRequest,404);
      await edgeApi(edcPath+'/recheck-system-queries','cra',recheckRequest,403);
      await edgeApi(edcPath+'/recheck-system-queries','pi',{...recheckRequest,expectedVitalVersion:revision-1},409);
      // Re-open the actual date discrepancy; valid numeric corrections can still
      // clear independently, but an actual date outside the schedule cannot.
      await edgeApi(edcPath+'/batch','pi',{...baseForm,expectedVisitVersion:rechecked.visit.version,actualVisitDate:'2026-02-01',forms:[],correctionReason:'Synthetic out-of-window source date'});
      const outside=await edgeApi(edcPath,'pi');
      const partialRecheck=await edgeApi(edcPath+'/recheck-system-queries','pi',{...recheckRequest,expectedVisitVersion:outside.visit.version});
      assert.equal(partialRecheck.clearedQueries,1);
      const afterPartial=await edgeApi(edcPath,'pi');
      assert.equal(afterPartial.queries.find((q:any)=>q.id===answeredId).status,'Closed');
      assert.equal(afterPartial.queries.find((q:any)=>q.id===windowId).status,'Answered');
      assert.equal(afterPartial.queries.find((q:any)=>q.id===legacyWindowId).status,'Answered');
      assert.equal(afterPartial.queries.find((q:any)=>q.id===reopenedId).status,'Answered');
      await edgeApi(edcPath+'/batch','pi',{...baseForm,expectedVisitVersion:outside.visit.version,forms:[],correctionReason:'Synthetic corrected date'});
      const dateRestored=await edgeApi(edcPath,'pi');
      const explicit=await edgeApi(edcPath+'/recheck-system-queries','created',{...recheckRequest,expectedVisitVersion:dateRestored.visit.version});
      assert.equal(explicit.clearedQueries,2);assert.equal(explicit.remainingQueries,2);
      const afterRecheck=await edgeApi(edcPath,'pi');
      assert.equal(afterRecheck.forms.find((f:any)=>f.form_code==='VITALS').version,revision);
      assert.equal(afterRecheck.queries.find((q:any)=>q.id===legacyWindowId).status,'Closed');
      assert.equal(afterRecheck.queries.find((q:any)=>q.id===windowId).status,'Closed');
      assert.equal(afterRecheck.queries.find((q:any)=>q.id===human.id).status,'Open');
      assert.equal(afterRecheck.queries.find((q:any)=>q.id===reopenedId).status,'Answered');
      const messages=await edgeApi('/queries/'+answeredId+'/messages','pi');
      assert.equal(messages.length,2);assert.ok(messages.some((m:any)=>m.sender_role==='Principal Investigator'));assert.ok(messages.some((m:any)=>m.sender_name==='System Edit Check'));
      assert.equal((await edgeApi(edcPath+'/recheck-system-queries','pi',{...recheckRequest,expectedVisitVersion:dateRestored.visit.version})).clearedQueries,0);
      const blockedAttest=await edgeApi('/pi-sign/'+v0.id,'pi',{confirm:true,password:'synthetic-pi-password',expectedVersion:afterRecheck.visit.version},409);
      assert.ok(blockedAttest.incompleteForms.length>0);assert.ok(blockedAttest.openQueries.some((q:any)=>q.id===human.id));

      const baselineList=await edgeApi('/followups?visitGroup=baseline','created');
      assert.ok(baselineList.some((v:any)=>v.id===v0.id));
      assert.ok(baselineList.every((v:any)=>v.visit_number==='V0'));
      assert.ok((await edgeApi('/followups?visitGroup=followup','created')).every((v:any)=>v.visit_number!=='V0'));
      const histSaved=await edgeApi('/visits/'+v0.id+'/ecrf','created');
      assert.equal(JSON.parse(histSaved.forms.find((f:any)=>f.form_code===histCode).data_json).diabetes,'No');
      assert.equal((await edgeApi('/visits/'+v1.id+'/ecrf','created')).baselineHistory.form_code,histCode);
      await edgeApi('/visits/'+v1.id+'/ecrf/'+histCode,'created',{...baseForm,expectedVisitVersion:v1.version,data:historyData},400);
      await edgeApi('/visits/'+v0.id+'/ecrf/'+histCode,'crc',{...baseForm,data:historyData},404);
      await edgeApi('/visits/'+v0.id+'/ecrf/'+histCode,'cra',{...baseForm,data:historyData},403);
      const site1V0=optimizedProfile.visits.find((v:any)=>v.visit_number==='V0');
      await edgeApi('/visits/'+site1V0.id+'/ecrf/'+histCode,'crc',{...baseForm,expectedVisitVersion:site1V0.version,actualVisitDate:site1V0.actual_visit_date||baseForm.actualVisitDate,data:historyData});
      const craHistory=await edgeApi('/visits/'+site1V0.id+'/ecrf','cra');
      assert.equal(JSON.parse(craHistory.forms.find((f:any)=>f.form_code===histCode).data_json).diabetes,'No');
      const historyForm=craHistory.forms.find((f:any)=>f.form_code===histCode);
      const fieldReview={formCode:histCode,field:'diabetes',status:'Verified',reason:'Synthetic source verified',expectedVersion:historyForm.version};
      await edgeApi('/sdv/'+site1V0.id+'/field','crc',fieldReview,403);
      await edgeApi('/sdv/'+v0.id+'/field','cra',fieldReview,404);
      await edgeApi('/sdv/'+site1V0.id+'/field','cra',fieldReview);
      const verifiedField=(await edgeApi('/visits/'+site1V0.id+'/ecrf','cra')).forms.find((f:any)=>f.form_code===histCode);
      assert.equal(JSON.parse(verifiedField.field_sdv_json).diabetes.status,'Verified');
      const lesionCode='PMP_LESION_PCI_V2';
      const lesionFields=craHistory.definitions[lesionCode].fields;
      const lesion=Object.fromEntries(lesionFields.map((f:any)=>[f.key,f.type==='select'?f.options[0]:f.type==='number'?1:'Synthetic source']));
      const freshVisit=await edgeApi('/visits/'+site1V0.id+'/ecrf','crc');
      await edgeApi('/visits/'+site1V0.id+'/ecrf/'+lesionCode,'crc',{...baseForm,expectedVisitVersion:freshVisit.visit.version,actualVisitDate:freshVisit.visit.actual_visit_date||baseForm.actualVisitDate,data:{...lesion,additional_lesions:[{...lesion,artery:'Synthetic additional artery'}]}});
      const lesionRead=await edgeApi('/visits/'+site1V0.id+'/ecrf','cra');
      const lesionForm=lesionRead.forms.find((f:any)=>f.form_code===lesionCode);
      assert.equal(JSON.parse(lesionForm.data_json).additional_lesions[0].artery,'Synthetic additional artery');
      await edgeApi('/sdv/'+site1V0.id+'/field','cra',{formCode:lesionCode,field:'additional_lesions.0.artery',status:'Verified',reason:'Synthetic record',expectedVersion:lesionForm.version});
      const repeatQuery=await edgeApi('/queries','cra',{site_id:site.id,participant_record_id:participant.id,visit_id:site1V0.id,form_code:lesionCode,field_name:'additional_lesions.0.artery',description:'Check additional lesion'},201);
      assert.equal((await edgeApi('/queries','cra')).find((q:any)=>q.id===repeatQuery.id).original_value,'Synthetic additional artery');
      await edgeApi('/queries/'+repeatQuery.id+'/respond','crc',{message:'Checked source'});
      await edgeApi('/queries/'+repeatQuery.id+'/close','cra',{});

      const fieldQuery=await edgeApi('/queries','cra',{site_id:site.id,participant_record_id:participant.id,visit_id:site1V0.id,form_code:histCode,field_name:'diabetes',description:'Check synthetic diabetes status'},201);
      await edgeApi('/queries','cra',{site_id:site.id,participant_record_id:participant.id,visit_id:site1V0.id,form_code:histCode,field_name:'invented_field',description:'Invalid field'},400);
      const craQuery=(await edgeApi('/queries','cra')).find((q:any)=>q.id===fieldQuery.id);assert.equal(craQuery.original_value,'No');
      await edgeApi('/sdv/'+site1V0.id,'cra',{sdv_status:'Verified'},409);
      await edgeApi('/queries/'+fieldQuery.id+'/respond','crc',{message:'Checked source'});
      await edgeApi('/queries/'+fieldQuery.id+'/close','cra',{});

      assert.equal(JSON.parse(saved.forms.find((f:any)=>f.form_code==='DEMOGRAPHICS').data_json).bmi,23.5);assert.equal(saved.visit.visit_status,'In Progress');
      await edgeApi('/visits/'+v0.id+'/ecrf/DEMOGRAPHICS','created',{...baseForm,data:{height_cm:170}},409);
      const follow={status:'Submitted',visitMode:'Telephone',actualVisitDate:'2026-02-01',expectedVersion:0,expectedVisitVersion:v1.version,data:{patient_alive:'Yes',general_wellbeing:'Stable / Asymptomatic',assessment_result:'Abnormal',hospitalization_since_last:'No',medication_changes:'Continued DAPT',new_ae_or_mace:'No'}};
      await edgeApi('/visits/'+v1.id+'/ecrf/FOLLOWUP_CLINICAL','created',follow,400);
      follow.data.assessment_result='Normal';
      await edgeApi('/visits/'+v1.id+'/ecrf/FOLLOWUP_CLINICAL','created',follow);
      let savedFollow=await edgeApi('/visits/'+v1.id+'/ecrf','created');assert.equal(savedFollow.visit.visit_status,'In Progress');assert.equal(JSON.parse(savedFollow.forms[0].data_json).abnormal_details,undefined);
      const safetyCode='PMP_SAFETY_REVIEW_V2',sixSafety=['ae','sae','device_related','cardiac_death','death','mi'];
      assert.deepEqual(savedFollow.definitions[safetyCode].fields.map((f:any)=>f.key),sixSafety);
      assert.equal(initialEdc.definitions[safetyCode].fields.length,PROTOCOL_FORMS[safetyCode].fields.length);
      assert.ok(initialEdc.definitions[safetyCode].fields.some((f:any)=>f.key==='tlr'));
      for(const code of ['PMP_MEDICATION_DETAIL_V2','PMP_SAFETY_REVIEW_V2']){
        const d=savedFollow.definitions[code];
        const values=Object.fromEntries(d.fields.map((f:any)=>[f.key,f.type==='select'?(f.options.includes('No')?'No':f.options[0]):'synthetic source record']));
        await edgeApi('/visits/'+v1.id+'/ecrf/'+code,'created',{...follow,expectedVisitVersion:savedFollow.visit.version,data:values});
        savedFollow=await edgeApi('/visits/'+v1.id+'/ecrf','created');
      }
      assert.equal(savedFollow.visit.visit_status,'Completed');
      // The six-field follow-up form doesn't drop recorded historical endpoints.
      const safetySaved=savedFollow.forms.find((f:any)=>f.form_code===safetyCode);
      const sixValues=JSON.parse(safetySaved.data_json);
      assert.deepEqual(Object.keys(sixValues),sixSafety);
      scoped=false;
      await pg.query("UPDATE clinxel_pmp.ecrf_forms SET data_json=$1 WHERE id=$2",[JSON.stringify({...sixValues,tlr:'Yes',event_refs:'Historical synthetic source'}),safetySaved.id]);
      scoped=true;
      const safetyCorrection={...follow,expectedVisitVersion:savedFollow.visit.version,expectedVersion:safetySaved.version,correctionReason:'Synthetic follow-up correction'};
      await edgeApi('/visits/'+v1.id+'/ecrf/'+safetyCode,'created',{...safetyCorrection,data:{...sixValues,device_related:'Yes'}},400);
      await edgeApi('/visits/'+v1.id+'/ecrf/'+safetyCode,'created',{...safetyCorrection,data:{...sixValues,tlr:'No'}},409);
      await edgeApi('/visits/'+v1.id+'/ecrf/'+safetyCode,'created',{...safetyCorrection,data:{...sixValues,ae:'Yes'}});
      savedFollow=await edgeApi('/visits/'+v1.id+'/ecrf','created');
      const retained=JSON.parse(savedFollow.forms.find((f:any)=>f.form_code===safetyCode).data_json);
      assert.equal(retained.ae,'Yes');assert.equal(retained.tlr,'Yes');assert.equal(retained.event_refs,'Historical synthetic source');
      assert.equal(savedFollow.visit.visit_status,'Completed');
      // Management workflow, separation of duties and site-scope.
      const management=await edgeApi('/management','sponsor');assert.equal(management.control,'Open');
      // New operational eTMF versions: explicit family, expiry, retained binary, review and scoped lineage.
      const pdf=Buffer.from('%PDF-1.4 synthetic filing').toString('base64');
      const rootFiling={kind:'etmf',site_id:site.id,title:'Synthetic approval letter',payload:{category:'Ethics',reference:'TEST-FILING-V1',version:'1.0',expiryDate:'2027-05-01',fileName:'test-v1.pdf',fileBase64:pdf}};
      await edgeApi('/management','crc',{...rootFiling,payload:{...rootFiling.payload,expiryDate:'2027-02-30'}},400);
      const firstDoc=await edgeApi('/management','crc',rootFiling,201);
      let fileRecords=(await edgeApi('/management','crc')).records;
      let firstRecord=fileRecords.find((r:any)=>r.id===firstDoc.id);
      assert.equal(firstRecord.document_family_id,firstDoc.id);assert.equal(firstRecord.document_sequence,1);assert.equal(firstRecord.document_expiry,'2027-05-01');assert.equal(firstRecord.document_previous_id,null);
      assert.equal(firstRecord.payload.fileBase64,undefined);
      await edgeApi('/management/'+firstDoc.id+'/transition','crc',{action:'Submit',revision:1,reason:'Synthetic filing'});
      await edgeApi('/management/'+firstDoc.id+'/transition','cra',{action:'Approve',revision:2,reason:'Independent test review'});
      const replacement={...rootFiling,payload:{...rootFiling.payload,reference:'TEST-FILING-V2',version:'2.0',expiryDate:'2028-05-01',previousDocumentId:firstDoc.id,versionReason:'Synthetic amendment',fileName:'test-v2.pdf',fileBase64:Buffer.from('%PDF-1.4 synthetic replacement').toString('base64')}};
      await edgeApi('/management','pi',{...replacement,site_id:site2.id},404);
      await edgeApi('/management','crc',{...replacement,payload:{...replacement.payload,version:'1.0'}},409);
      const secondDoc=await edgeApi('/management','crc',replacement,201);
      await edgeApi('/management','crc',{...replacement,payload:{...replacement.payload,version:'2.1'}},409);
      fileRecords=(await edgeApi('/management','crc')).records;
      const secondRecord=fileRecords.find((r:any)=>r.id===secondDoc.id);
      assert.equal(secondRecord.document_family_id,firstDoc.id);assert.equal(secondRecord.document_previous_id,firstDoc.id);assert.equal(secondRecord.document_sequence,2);assert.equal(secondRecord.status,'Draft');
      assert.equal(fileRecords.find((r:any)=>r.id===firstDoc.id).status,'Approved');
      assert.equal((await edgeApi('/management','pi')).records.some((r:any)=>r.id===secondDoc.id),false);
      await edgeApi('/management/records/'+secondDoc.id+'/file','pi',undefined,404);
      await edgeApi('/management/records/'+secondDoc.id+'/file','sponsor',undefined,404);
      const sponsorFile=(await edgeApi('/management','sponsor')).records.find((r:any)=>r.id===secondDoc.id);
      assert.equal(sponsorFile.payload.fileName,undefined);assert.equal(sponsorFile.payload.fileBase64,undefined);assert.equal(sponsorFile.payload.versionReason,undefined);
      await edgeApi('/management/'+secondDoc.id+'/transition','crc',{action:'Submit',revision:1,reason:'Synthetic replacement'});
      await edgeApi('/management/'+secondDoc.id+'/transition','cra',{action:'Return',revision:2,reason:'Synthetic correction required'});
      const thirdDoc=await edgeApi('/management','crc',{...replacement,payload:{...replacement.payload,previousDocumentId:secondDoc.id,version:'3.0'}},201);
      await edgeApi('/management/'+secondDoc.id+'/transition','crc',{action:'Submit',revision:3,reason:'Superseded draft'},409);
      await edgeApi('/management/'+thirdDoc.id+'/transition','crc',{action:'Submit',revision:1,reason:'Synthetic correction'});
      await edgeApi('/management/'+thirdDoc.id+'/transition','cra',{action:'Approve',revision:2,reason:'Independent acceptance'});
      fileRecords=(await edgeApi('/management','crc')).records;
      assert.equal(fileRecords.find((r:any)=>r.id===thirdDoc.id).status,'Approved');
      assert.equal(fileRecords.find((r:any)=>r.id===secondDoc.id).status,'Returned');
      assert.equal((await edgeApi('/management/records/'+firstDoc.id+'/file','crc')).base64,pdf);
      scoped=false;
      await assert.rejects(db.prepare("UPDATE management_records SET document_expiry='2029-01-01' WHERE id=?").run(firstDoc.id),/immutable/);
      await assert.rejects(db.prepare("UPDATE management_records SET payload_json='{}' WHERE id=?").run(firstDoc.id),/immutable/);
      scoped=true;

      const budget=await edgeApi('/management','finance',{kind:'budget',title:'Synthetic budget',site_id:site2.id,payload:{reference:'TEST-BUDGET',amount:12000}},201);
      await edgeApi('/management/'+budget.id+'/transition','finance',{action:'Submit',revision:1,reason:'Ready for review'});
      await edgeApi('/management/'+budget.id+'/transition','finance',{action:'Approve',revision:2,reason:'Not allowed'},403);
      assert.ok((await edgeApi('/management','staging')).records.find((r:any)=>r.id===budget.id).canReview);
      await edgeApi('/management/'+budget.id+'/transition','staging',{action:'Approve',revision:2,reason:'Synthetic sponsor admin approval'});
      assert.equal((await edgeApi('/management','sponsor')).records.find((r:any)=>r.id===budget.id).status,'Approved');
      assert.equal((await edgeApi('/management','crc')).records.some((r:any)=>r.id===budget.id),false);
      await edgeApi('/management','sponsor',{kind:'budget',title:'Denied',payload:{reference:'X',amount:2}},403);
      const task=await edgeApi('/management','pm',{kind:'task',title:'Site 2 task',site_id:site2.id,due_date:'2027-01-01',payload:{description:'Synthetic task',assigneeRole:'Clinical Research Coordinator'}},201);
      assert.equal((await edgeApi('/management','crc')).records.some((r:any)=>r.id===task.id),false);
      assert.equal((await edgeApi('/management','created')).records.some((r:any)=>r.id===task.id),true);
      await edgeApi('/management/'+task.id+'/transition','crc',{action:'Submit',revision:1,reason:'Cross-site'},404);
      await edgeApi('/management/'+task.id+'/transition','created',{action:'Submit',revision:1,reason:'Done'});
      await edgeApi('/management/'+task.id+'/transition','pm',{action:'Approve',revision:2,reason:'Creator cannot self approve'},403);
      const testEvidence={kind:'validation',title:'Synthetic CRC verification evidence',site_id:site2.id,payload:{testCase:'CRC_LOGIN',result:'Pass',expected:'Assigned site displayed',actual:'Test account displayed assigned site',reference:'SYNTHETIC-EVIDENCE-01'}};
      await edgeApi('/management','crc',testEvidence,400);
      const uat=await edgeApi('/management','created',testEvidence,201);
      await edgeApi('/management/'+uat.id+'/transition','created',{action:'Submit',revision:1,reason:'Synthetic evidence attached'});
      await edgeApi('/management/'+uat.id+'/transition','crc',{action:'Approve',revision:2,reason:'Cross-site forbidden'},404);
      await edgeApi('/management/'+uat.id+'/transition','created',{action:'Approve',revision:2,reason:'Self approval forbidden'},403);
      await edgeApi('/management/'+uat.id+'/transition','staging',{action:'Approve',revision:2,reason:'Independent synthetic evidence review'});
      const blocked=await edgeApi('/management','qa',{...testEvidence,title:'Synthetic blocked case',payload:{...testEvidence.payload,testCase:'BACKUP_RESTORE',result:'Blocked',reference:'SYNTHETIC-EVIDENCE-02'}},201);
      await edgeApi('/management/'+blocked.id+'/transition','qa',{action:'Submit',revision:1,reason:'Blocked test'});
      await edgeApi('/management/'+blocked.id+'/transition','staging',{action:'Approve',revision:2,reason:'Cannot accept blocked result'},409);
      await edgeApi('/management/'+blocked.id+'/transition','staging',{action:'Return',revision:2,reason:'Needs remediation'});
      const template=await edgeApi('/management','dm',{kind:'crf',title:'Synthetic custom CRF',payload:{definition:{title:'Test CRF',source:'Test section',visits:['V1'],fields:[{key:'test_value',label:'Test value',type:'number',required:true}]}}},201);
      await edgeApi('/management/'+template.id+'/transition','dm',{action:'Submit',revision:1,reason:'Review template'});
      await edgeApi('/management/'+template.id+'/transition','qa',{action:'Approve',revision:2,reason:'QA test review'});
      assert.equal((await edgeApi('/management','staging')).records.find((x:any)=>x.id===template.id).status,'QA Reviewed');
      await edgeApi('/management/'+template.id+'/transition','staging',{action:'Approve',revision:3,reason:'Sponsor publication approval'});
      const customCode='CUSTOM_'+template.id.replaceAll('-','');
      assert.ok((await edgeApi('/visits/'+v1.id+'/ecrf','created')).definitions[customCode]);
      await edgeApi('/visits/'+v1.id+'/ecrf/'+customCode,'created',{...follow,expectedVisitVersion:savedFollow.visit.version,data:{test_value:-2}},400);
      await edgeApi('/visits/'+v1.id+'/ecrf/'+customCode,'created',{...follow,expectedVisitVersion:savedFollow.visit.version,data:{test_value:2}});
      const signData=await edgeApi('/visits/'+v1.id+'/ecrf','pi');
      await edgeApi('/pi-sign/'+v1.id,'created',{confirm:true,password:'synthetic-pi-password',expectedVersion:signData.visit.version},403);
      await edgeApi('/pi-sign/'+v1.id,'pi',{confirm:true,password:'wrong',expectedVersion:signData.visit.version},403);
      await edgeApi('/pi-sign/'+v1.id,'pi',{confirm:true,password:'synthetic-pi-password',expectedVersion:signData.visit.version});
      assert.equal((await edgeApi('/visits/'+v1.id+'/ecrf','created')).visit.pi_signature_status,'Signed');
      await edgeApi('/followups/'+v1.id+'/miss','created',{missed_reason:'Not allowed'},423);
      const signedData=await edgeApi('/visits/'+v1.id+'/ecrf','pi');
      const reopen={confirm:true,password:'synthetic-pi-password',reason:'Synthetic correction requires renewed review',expectedVersion:signedData.visit.version};
      await edgeApi('/pi-reopen/'+v1.id,'created',reopen,403);
      await edgeApi('/pi-reopen/'+v1.id,'pi',{...reopen,password:'wrong'},403);
      await edgeApi('/pi-reopen/'+v1.id,'pi',reopen);
      const reopenedVisit=await edgeApi('/visits/'+v1.id+'/ecrf','pi');
      assert.equal(reopenedVisit.visit.pi_signature_status,'Pending');
      assert.equal(reopenedVisit.visit.sdv_status,'Re-verification required');
      assert.equal(reopenedVisit.forms.every((f:any)=>f.status==='Submitted'),true);
      scoped=false;
      const invalidated=await pg.query("SELECT is_valid,invalidated_reason FROM electronic_signatures WHERE visit_id=$1",[v1.id]);
      scoped=true;
      assert.equal(invalidated.rows.length,1);
      assert.equal(Number((invalidated.rows[0] as any).is_valid),0);

      const lock=await edgeApi('/management','dm',{kind:'lock',title:'Test lock request',payload:{action:'Lock',description:'Readiness check'}},201);
      await edgeApi('/management/'+lock.id+'/transition','dm',{action:'Submit',revision:1,reason:'Test request'});
      await edgeApi('/management/'+lock.id+'/transition','staging',{action:'Approve',revision:2,reason:'QA review must occur first'},403);
      await edgeApi('/management/'+lock.id+'/transition','qa',{action:'Approve',revision:2,reason:'CRO QA recommends review'});
      assert.equal((await edgeApi('/management','staging')).control,'Open');
      await edgeApi('/management/'+lock.id+'/transition','staging',{action:'Approve',revision:3,reason:'Should not lock unfinished study'},409);
      assert.equal((await edgeApi('/management','sponsor')).control,'Open');
      // Simulated locked state in the isolated database: never touch live study data.
      scoped=false;await pg.exec("UPDATE management_records SET status='Locked' WHERE id='study-control'");scoped=true;
      await edgeApi('/visits/'+v0.id+'/ecrf/DEMOGRAPHICS','created',{...baseForm,data:{}},423);
      await edgeApi(subjectPath+'/details','pi',{primary_phone:'1234',reason:'Test lock enforcement'},423);
      scoped=false;await pg.exec("UPDATE management_records SET status='Open' WHERE id='study-control'");scoped=true;
      const staleLogin=createdLogin;
      await edgeApi('/access/users/'+created+'/password','staging',{newPassword:'temp-password-123',reason:'Test credential reset',confirm:true});
      assert.equal(authMetadata[created].clinxel_password_change_required,true);
      await edgeApi('/users',staleLogin,undefined,401);
      createdLogin=issue(created);assert.equal((await edgeApi('/users','created')).currentUser.passwordChangeRequired,true);
      await edgeApi('/participants','created',undefined,403);
      await edgeApi('/auth/password','created',{currentPassword:'temp-password-123',newPassword:'new-personal-password-456'});
      createdLogin=issue(created);
      assert.equal((await edgeApi('/users','created')).currentUser.passwordChangeRequired,false);
      await edgeApi('/auth/password','finance',{currentPassword:'synthetic-finance-password',newPassword:'finance-new-password'});
      const financeSession=issue(finance);await edgeApi('/users',financeSession);
      scoped=false;const auditRows=await pg.query("SELECT action, new_value, previous_value, reason FROM clinxel_pmp.audit_trail WHERE action IN ('ADMIN_PASSWORD_RESET','SELF_PASSWORD_CHANGED')");scoped=true;
      assert.equal(auditRows.rows.filter((r:any)=>r.action==='ADMIN_PASSWORD_RESET').length,1);
      assert.equal(auditRows.rows.filter((r:any)=>r.action==='SELF_PASSWORD_CHANGED').length,3);
      assert.ok(!JSON.stringify(auditRows.rows).includes('personal-password'));
      await edgeApi('/access/users/'+created+'/credentials','sponsor',{newEmail:'denied@example.invalid',confirmEmail:'denied@example.invalid',reason:'Test',confirm:true},403);

      const cro=await edgeApi('/access/cros','staging',{code:'CRO-TEST',name:'Synthetic CRO'},201);
      await edgeApi('/access/cros','staging',{code:'CRO-TEST',name:'Duplicate'},409);
      await edgeApi('/access/cros','crc',undefined,403);
      const sponsoredCro=await edgeApi('/access/cros','sponsor',{code:'SPONSOR-CRO',name:'Synthetic sponsor registered CRO'},201);
      assert.ok((await edgeApi('/access/cros','sponsor')).some((c:any)=>c.id===sponsoredCro.id));
      await edgeApi('/access/cros/'+sponsoredCro.id+'/sites','sponsor',{siteIds:[site.id],reason:'No delegation authority'},403);
      await edgeApi('/access/users','sponsor',undefined,403);
      await edgeApi('/access/cros','crc',{code:'DENIED-CRO',name:'Denied'},403);
      await edgeApi('/access/cros','sponsor',{code:'SPONSOR-CRO',name:'Duplicate'},409);
      assert.ok((await edgeApi('/access/cros','staging')).some((c:any)=>c.id===cro.id));
      const newSite=await edgeApi('/sites','staging',{site_code:'TEST03',hospital_name:'Third synthetic site',city:'Test city',state:'Test state',pi_name:'Test PI',status:'Pending Approval'},201);
      assert.ok(newSite.id);
      await edgeApi('/access/cros/'+cro.id+'/sites','staging',{siteIds:[site.id,site2.id],reason:'Synthetic CRA organization delegation'});
      const assignment={cro_id:cro.id,siteIds:[site2.id],valid_to:'2099-12-31',reason:'Synthetic delegation test'};
      await edgeApi('/access/users/'+cra+'/assignment','crc',assignment,403);
      await edgeApi('/access/users/'+cra+'/assignment','staging',assignment);
      assert.equal((await edgeApi('/sites','cra'))[0].id,site2.id);
      await edgeApi('/participants/'+participant.id+'/profile','cra',undefined,404);
      await edgeApi('/participants/'+participant2.id+'/profile','cra');
      await edgeApi('/access/users/'+cra+'/assignment','staging',{...assignment,siteIds:[site.id]});
      assert.equal((await edgeApi('/sites','cra'))[0].id,site.id);
      await edgeApi('/access/cros/'+cro.id+'/sites','crc',{siteIds:[site2.id],reason:'Denied'},403);
      await edgeApi('/access/cros/'+cro.id+'/sites','staging',{siteIds:[site2.id],reason:'Remove CRO access to first site'});
      assert.equal((await edgeApi('/sites','cra')).length,0);
      await edgeApi('/participants/'+participant.id+'/profile','cra',undefined,404);
      await edgeApi('/access/users/'+cra+'/assignment','staging',{...assignment,siteIds:[site.id]},400);
      await edgeApi('/access/users/'+dm+'/assignment','staging',{...assignment,siteIds:[]});
      assert.deepEqual((await edgeApi('/sites','dm')).map((x:any)=>x.id),[site2.id]);
      await edgeApi('/participants/'+participant.id+'/profile','dm',undefined,404);
      assert.equal((await edgeApi('/dashboard','dm')).kpis.totalSites,1);
      assert.equal((await edgeApi('/management','dm')).records.some((x:any)=>x.id===lock.id),false); // transfer must not carry previous organization's request
      await edgeApi('/access/cros/'+cro.id+'/sites','staging',{siteIds:[],reason:'CRO suspension of all site access'});
      scoped=false;
      await pg.exec(buildWorkspaceScopeSql());
      await pg.exec(buildManagementSql({test:true}));
      await pg.exec(buildEnterpriseSql({test:true}));
      await pg.exec(buildPlatformSql({test:true}));
      await pg.exec(buildDemoSql({test:true}));
      scoped=true;

      assert.equal((await edgeApi('/sites','dm')).length,0);
      const mfaFetch:typeof fetch=async()=>Response.json({id:crc,email_confirmed_at:'2026-01-01',factors:[{status:'verified'}]});
      const mfaToken=(aal:string)=>'Bearer header.'+Buffer.from(JSON.stringify({sub:crc,aal})).toString('base64url')+'.signature';
      assert.equal(await resolveEdgeUser(mfaToken('aal1'),mfaFetch),crc);
      assert.equal(await resolveEdgeUser(mfaToken('invalid'),mfaFetch),null);
      const wrongIdentityToken='Bearer header.'+Buffer.from(JSON.stringify({sub:pi,aal:'aal1'})).toString('base64url')+'.signature';
      assert.equal(await resolveEdgeUser(wrongIdentityToken,mfaFetch),null);
      const epochFetch:typeof fetch=async()=>Response.json({id:crc,email_confirmed_at:'2026-01-01',factors:[{status:'verified'}],app_metadata:{clinxel_credential_epoch:'new-epoch'}});
      assert.equal(await resolveEdgeUser(mfaToken('aal1'),epochFetch),null);
      try{
        process.env.PMP_MODE='non-staging';
        assert.equal(await resolveEdgeUser(mfaToken('aal1'),mfaFetch),null);
        assert.equal(await resolveEdgeUser(mfaToken('aal2'),mfaFetch),crc);
      }finally{process.env.PMP_MODE='edge-staging';}
      assert.equal(await resolveEdgeUser(mfaToken('aal2'),mfaFetch),crc);
      const legacyEmail='legacy-updated@example.invalid';
      await edgeApi('/access/users/'+created+'/credentials','staging',{newEmail:legacyEmail,confirmEmail:legacyEmail,reason:'Synthetic legacy email edit',confirm:true});
      assert.equal(authEmails[created],legacyEmail);
      assert.equal((await edgeApi('/access/users','staging')).find((r:any)=>r.id===created).email,legacyEmail);
      await edgeApi('/access/users/'+crc+'/credentials','staging',{newEmail:'shared-denied@example.invalid',confirmEmail:'shared-denied@example.invalid',reason:'Cross-workspace blocked',confirm:true},403);
      await edgeApi('/access/users/'+created+'/status','staging',{status:'Suspended'});
      await edgeApi('/users','created',undefined,401);
      assert.equal(await resolveEdgeUser(undefined),null);
      // Registration must require a literal confirmation of a reviewed duplicate.
      const possibleDuplicate={site_id:site.id,initials:'ZZ',age:55,gender:'Male',full_name:'Synthetic different person',primary_phone:'0000000000',screening_date:'2026-01-01',implantation_date:'2026-01-01'};
      const beforeDuplicate=(await edgeApi('/participants','crc')).length;
      const duplicate=await edgeApi('/participants','crc',possibleDuplicate,409);
      assert.equal(duplicate.duplicateCandidate.id,participant.id);
      for(const flag of [false,'false','true',1])await edgeApi('/participants','crc',{...possibleDuplicate,confirm_not_duplicate:flag},409);
      assert.equal((await edgeApi('/participants','crc')).length,beforeDuplicate);
      const confirmed=await edgeApi('/participants','crc',{...possibleDuplicate,confirm_not_duplicate:true},201);
      assert.equal((await edgeApi('/participants','crc')).length,beforeDuplicate+1);
      const reviewedDuplicate=await edgeApi('/participants/'+confirmed.id+'/profile','crc');
      assert.ok(reviewedDuplicate.auditTrail.some((a:any)=>a.action==='REGISTER_PARTICIPANT'&&a.reason==='Potential duplicate reviewed and confirmed as a different participant.'));
      // Recovery rehearsal: dump and restore only the isolated synthetic test database.
      scoped=false;
      const fingerprintSql=`SELECT
        (SELECT count(*) FROM clinxel_pmp.participants) AS participants,
        (SELECT count(*) FROM clinxel_pmp.visits) AS visits,
        (SELECT count(*) FROM clinxel_pmp.audit_trail) AS audit_rows,
        (SELECT count(*) FROM clinxel_pmp.ecrf_forms) AS forms,
        (SELECT count(*) FROM clinxel_pmp.cro_organizations) AS cros,
        (SELECT md5(string_agg(id||':'||data_json,',' ORDER BY id)) FROM clinxel_pmp.ecrf_forms) AS crf_fingerprint,
        (SELECT md5(string_agg(id||':'||COALESCE(new_value,''),',' ORDER BY id)) FROM clinxel_pmp.audit_trail) AS audit_fingerprint`;
      const expectedSnapshot=(await pg.query(fingerprintSql)).rows;
      const backup=await pg.dumpDataDir();
      const recovered=new PGlite({loadDataDir:backup});
      try{
        await recovered.waitReady;
        assert.deepEqual((await recovered.query(fingerprintSql)).rows,expectedSnapshot);
        await recovered.exec("SET ROLE clinxel_edge_runtime");
        await recovered.query("SELECT set_config('clinxel.actor_id',$1,false)",[dm]);
        assert.equal(Number((await recovered.query('SELECT count(*) AS n FROM clinxel_pmp.sites')).rows[0].n),0);
        console.log('Synthetic recovery rehearsal passed: participant/visit/form counts, CRF/audit fingerprints and restored CRO RLS.');
      }finally{await recovered.close()}

    } finally {
      scoped=false;
      globalThis.fetch = originalFetch;
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      delete process.env.PMP_MODE; delete process.env.CLINXEL_STAGING_OPERATOR_ID; delete process.env.SUPABASE_ANON_KEY;
      if (edgeServer) await new Promise<void>(resolve=>edgeServer!.close(()=>resolve()));
    }
  } finally {
    if (server) await new Promise<void>(resolve=>server!.close(()=>resolve()));
    await closeDatabase();
  }
});
