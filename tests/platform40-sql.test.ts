import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {buildPlatformSql} from '../scripts/platform-schema.mjs';
import {seedSql,sponsorId,stable} from '../scripts/demo-fixtures.js';
test('synthetic DB snapshot is exportable only by its sponsor administrator; query ageing is tenant and site scoped',async()=>{
 const pg=new PGlite();await pg.waitReady;
 try{
 await pg.exec("CREATE ROLE clinxel_edge_runtime; CREATE SCHEMA clinxel_pmp; CREATE TABLE clinxel_pmp.users(id text,role text,email text); CREATE FUNCTION clinxel_pmp.clinxel_actor_role() RETURNS text LANGUAGE sql AS $$ SELECT 'CRC'::text $$;");
 await pg.exec(buildPlatformSql({test:true}));
 await pg.query("INSERT INTO clinxel_platform.companies(id,code,name,kind,created_by) VALUES ($1,'VZDEMO01','Synthetic sponsor','Sponsor','test')",[sponsorId]);
 await pg.exec(seedSql());
 await pg.query("INSERT INTO clinxel_platform.company_users(company_id,user_id,full_name,email,role,created_by) VALUES ($1,'sponsor','Demo sponsor','s@example.com','Sponsor Admin','test'),($1,'reviewer','Demo reviewer','r@example.com','Sponsor Reviewer','test')",[sponsorId]);
 const sid=stable('VZ-DEMO-CARDIO'),site=stable('VZ-DEMO-CARDIO:A');
 await pg.query("INSERT INTO clinxel_platform.study_users(id,study_id,sponsor_id,site_id,user_id,full_name,email,role,valid_to,created_by) VALUES ('crc', $1,$2,$3,'crc','Demo CRC','crc@example.com','CRC',CURRENT_DATE+30,'test')",[sid,sponsorId,site]);
 const q=(await pg.query<{id:string;site_id:string}>("SELECT id,site_id FROM clinxel_platform.queries WHERE study_id=$1 AND status<>'Closed' LIMIT 1",[sid])).rows[0];
 assert.ok(q);await pg.query("INSERT INTO clinxel_platform.audit(id,study_id,site_id,actor_id,action,entity_id,reason,created_at) VALUES ('openage',$1,$2,'test','RAISE_QUERY',$3,'test',CURRENT_DATE-16)",[sid,q.site_id,q.id]);
 await pg.exec('SET ROLE clinxel_edge_runtime');
 const actor=async(id:string)=>{await pg.query("SELECT set_config('clinxel.actor_id',$1,false)",[id])};
 const snapshot=async(id=sid)=>(await pg.query<any>('SELECT clinxel_platform.demo_snapshot($1) AS result',[id])).rows[0].result;
 const age=async(id=sid)=>(await pg.query<any>('SELECT clinxel_platform.query_ageing($1) AS result',[id])).rows[0].result;
 await actor('sponsor');const d=await snapshot();assert.equal(d.study,'VZ-DEMO-CARDIO');assert.equal(d.rows.length,350);
 assert.ok(d.rows.every((r:any)=>!('data' in r)&&!('notes' in r.fields)&&!('screen_date' in r.fields)));
 assert.equal((await age()).days15to29,1);assert.ok((await age()).unknown>=0);
 await actor('reviewer');assert.equal(await snapshot(),null);assert.equal((await age()).days15to29,1);
 await actor('crc');assert.equal(await snapshot(),null);assert.equal((await age()).total,0);assert.equal(await age(stable('VZ-DEMO-DIAB')),null);
 await actor('not-a-member');assert.equal(await snapshot(),null);assert.equal(await age(),null);
 }finally{await pg.close()}
});
