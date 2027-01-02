// Private synthetic-only store. No clinical foreign keys, copies or browser grants.
export function buildDemoSql({test=false}={}){
 const s='clinxel_demo',r='clinxel_edge_runtime',actor="current_setting('clinxel.actor_id',true)",subject="current_setting('clinxel.demo_subject',true)";
 const owner=`owner_id=${actor}`,publicScope=`'demo:'||token_hash=${actor} AND active AND expires_at>now()`;
 let sql=`
 CREATE SCHEMA IF NOT EXISTS ${s};
 REVOKE ALL ON SCHEMA ${s} FROM PUBLIC${test?'':', anon, authenticated'};
 GRANT USAGE ON SCHEMA ${s} TO ${r};
 CREATE TABLE IF NOT EXISTS ${s}.projects(id text PRIMARY KEY,owner_id text NOT NULL,title text NOT NULL,snapshot jsonb NOT NULL,token_hash text NOT NULL UNIQUE,password_salt text,password_hash text,expires_at timestamptz NOT NULL,active boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT now());
 CREATE INDEX IF NOT EXISTS demo_owner_idx ON ${s}.projects(owner_id);
 CREATE TABLE IF NOT EXISTS ${s}.attempts(project_id text PRIMARY KEY REFERENCES ${s}.projects(id) ON DELETE CASCADE,failures integer NOT NULL DEFAULT 0,blocked_until timestamptz,subjects_created integer NOT NULL DEFAULT 0);
 ALTER TABLE ${s}.attempts ADD COLUMN IF NOT EXISTS subjects_created integer NOT NULL DEFAULT 0;
 CREATE TABLE IF NOT EXISTS ${s}.subjects(id text PRIMARY KEY,project_id text NOT NULL REFERENCES ${s}.projects(id) ON DELETE CASCADE,code text NOT NULL,cap_hash text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(project_id,id),UNIQUE(project_id,code),UNIQUE(project_id,cap_hash));
 CREATE TABLE IF NOT EXISTS ${s}.entries(project_id text NOT NULL,subject_id text NOT NULL,form_code text NOT NULL,data jsonb NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(project_id,subject_id,form_code),FOREIGN KEY(project_id,subject_id) REFERENCES ${s}.subjects(project_id,id) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS ${s}.feedback(id text PRIMARY KEY,project_id text NOT NULL,subject_id text NOT NULL,form_code text NOT NULL,field_key text NOT NULL,message text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(project_id,subject_id) REFERENCES ${s}.subjects(project_id,id) ON DELETE CASCADE);
 CREATE INDEX IF NOT EXISTS demo_feedback_subject_idx ON ${s}.feedback(project_id,subject_id);
 CREATE OR REPLACE FUNCTION ${s}.demo_version() RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT 1 $$;
 REVOKE ALL ON FUNCTION ${s}.demo_version() FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION ${s}.demo_version() TO ${r};
 `;
 const policies=(table,read,write,insert=write)=>`
 REVOKE ALL ON ${s}.${table} FROM PUBLIC${test?'':', anon, authenticated'};
 GRANT SELECT,INSERT,UPDATE,DELETE ON ${s}.${table} TO ${r};
 ALTER TABLE ${s}.${table} ENABLE ROW LEVEL SECURITY;
 DROP POLICY IF EXISTS demo_read ON ${s}.${table};
 DROP POLICY IF EXISTS demo_write ON ${s}.${table};
 DROP POLICY IF EXISTS demo_insert ON ${s}.${table};
 DROP POLICY IF EXISTS demo_delete ON ${s}.${table};
 CREATE POLICY demo_read ON ${s}.${table} FOR SELECT TO ${r} USING (${read});
 CREATE POLICY demo_write ON ${s}.${table} FOR UPDATE TO ${r} USING (${write}) WITH CHECK (${write});
 CREATE POLICY demo_insert ON ${s}.${table} FOR INSERT TO ${r} WITH CHECK (${insert});
 CREATE POLICY demo_delete ON ${s}.${table} FOR DELETE TO ${r} USING (${table==='projects'?owner:own(table)});
 `;
 const own=t=>`EXISTS(SELECT 1 FROM ${s}.projects p WHERE p.id=${t}.project_id AND p.owner_id=${actor})`;
 const link=t=>`EXISTS(SELECT 1 FROM ${s}.projects p WHERE p.id=${t}.project_id AND 'demo:'||p.token_hash=${actor} AND p.active AND p.expires_at>now())`;
 const cap=t=>`(${link(t)} AND EXISTS(SELECT 1 FROM ${s}.subjects u WHERE u.project_id=${t}.project_id AND u.id=${t}.subject_id AND u.cap_hash=${subject}))`;
 sql+=policies('projects',`(${owner} OR (${publicScope}))`,owner);
 sql+=policies('attempts',`(${own('attempts')} OR ${link('attempts')})`,`(${own('attempts')} OR ${link('attempts')})`);
 const sub=`(${own('subjects')} OR (${link('subjects')} AND cap_hash=${subject}))`;
 sql+=policies('subjects',sub,own('subjects'),sub);
 for(const t of ['entries','feedback']){const scope=`(${own(t)} OR ${cap(t)})`;sql+=policies(t,scope,t==='entries'?scope:own(t),scope);}
 return sql;
}
