// Isolated multi-tenant workspace. Never alters or copies the existing PMP clinical tables.
export function buildPlatformSql({test=false}={}){
 const s='clinxel_platform', r='clinxel_edge_runtime', actor=`current_setting('clinxel.actor_id',true)`;
 const op=`${s}.operator()`, ca=(x)=>`${s}.company_admin(${x})`, sa=(x)=>`${s}.study_admin(${x})`, sv=(x)=>`${s}.study_visible(${x})`, site=(x,y)=>`${s}.site_visible(${x},${y})`, role=(x,y,rs)=>`${s}.site_role(${x},${y},ARRAY[${rs.map(x=>"'"+x+"'").join(',')}])`;
 const clinical=['CRC','PI','CRA','DM','Medical Monitor'], editors=['CRC','PI'], monitors=['CRA','DM'], staff=['CRC','PI','CRA','DM','QA','PM','Medical Monitor','Finance'];
 let sql=`
 CREATE SCHEMA IF NOT EXISTS ${s};
 REVOKE ALL ON SCHEMA ${s} FROM PUBLIC${test?'':', anon, authenticated'};
 GRANT USAGE ON SCHEMA ${s} TO ${r};
 CREATE TABLE IF NOT EXISTS ${s}.companies(id text PRIMARY KEY,code text UNIQUE NOT NULL,name text NOT NULL,kind text NOT NULL CHECK(kind IN ('Sponsor','CRO')),owner_sponsor_id text REFERENCES ${s}.companies(id),created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
 ALTER TABLE ${s}.companies DROP CONSTRAINT IF EXISTS companies_code_key;
 CREATE UNIQUE INDEX IF NOT EXISTS platform_sponsor_code_unique ON ${s}.companies(code) WHERE kind='Sponsor';
 CREATE UNIQUE INDEX IF NOT EXISTS platform_cro_owner_code_unique ON ${s}.companies(owner_sponsor_id,code) WHERE kind='CRO';
 CREATE TABLE IF NOT EXISTS ${s}.company_users(company_id text REFERENCES ${s}.companies(id),user_id text NOT NULL,full_name text NOT NULL,email text NOT NULL,role text NOT NULL CHECK(role IN ('Sponsor Admin','Sponsor Reviewer')),active boolean NOT NULL DEFAULT true,created_by text NOT NULL,PRIMARY KEY(company_id,user_id));
 CREATE TABLE IF NOT EXISTS ${s}.studies(id text PRIMARY KEY,sponsor_id text NOT NULL REFERENCES ${s}.companies(id),code text NOT NULL,title text NOT NULL,protocol_version text NOT NULL,protocol_reference text NOT NULL,target integer NOT NULL CHECK(target>0),status text NOT NULL DEFAULT 'Draft' CHECK(status IN ('Draft','Active','Locked','Closed')),created_by text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(sponsor_id,code),UNIQUE(sponsor_id,id));
 CREATE TABLE IF NOT EXISTS ${s}.sites(id text PRIMARY KEY,study_id text NOT NULL REFERENCES ${s}.studies(id),cro_id text REFERENCES ${s}.companies(id),code text NOT NULL,hospital text NOT NULL,pi_name text NOT NULL,ec_reference text NOT NULL DEFAULT '',target integer NOT NULL CHECK(target>0),status text NOT NULL CHECK(status IN ('Pending','Active','Suspended')),UNIQUE(study_id,code),UNIQUE(study_id,id));
 CREATE TABLE IF NOT EXISTS ${s}.study_cros(study_id text NOT NULL REFERENCES ${s}.studies(id),cro_id text NOT NULL REFERENCES ${s}.companies(id),created_by text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(study_id,cro_id));
 INSERT INTO ${s}.study_cros(study_id,cro_id,created_by)
 SELECT DISTINCT si.study_id,si.cro_id,st.created_by FROM ${s}.sites si JOIN ${s}.studies st ON st.id=si.study_id JOIN ${s}.companies co ON co.id=si.cro_id AND co.kind='CRO' AND co.owner_sponsor_id=st.sponsor_id WHERE si.cro_id IS NOT NULL ON CONFLICT DO NOTHING;
 CREATE TABLE IF NOT EXISTS ${s}.study_users(id text PRIMARY KEY,study_id text NOT NULL,sponsor_id text NOT NULL,site_id text NOT NULL,user_id text NOT NULL,full_name text NOT NULL,email text NOT NULL,role text NOT NULL CHECK(role IN ('CRC','PI','CRA','PM','DM','QA','Medical Monitor','Finance')),valid_to date NOT NULL,active boolean NOT NULL DEFAULT true,created_by text NOT NULL,FOREIGN KEY(study_id,site_id) REFERENCES ${s}.sites(study_id,id),FOREIGN KEY(sponsor_id,study_id) REFERENCES ${s}.studies(sponsor_id,id),UNIQUE(study_id,site_id,user_id));
 CREATE TABLE IF NOT EXISTS ${s}.forms(id text PRIMARY KEY,study_id text NOT NULL REFERENCES ${s}.studies(id),code text NOT NULL,visit_code text NOT NULL,title text NOT NULL,version integer NOT NULL DEFAULT 1,definition jsonb NOT NULL,source_ref text NOT NULL,status text NOT NULL DEFAULT 'Draft' CHECK(status IN ('Draft','QA Reviewed','Published','Returned')),created_by text NOT NULL,reviewed_by text,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(study_id,code,version),UNIQUE(study_id,id));
 CREATE TABLE IF NOT EXISTS ${s}.subjects(id text PRIMARY KEY,study_id text NOT NULL,site_id text NOT NULL,code text NOT NULL,status text NOT NULL DEFAULT 'Screened' CHECK(status IN ('Screened','Enrolled','Screen Failure','Withdrawn','Completed')),consent_ref text NOT NULL DEFAULT '',created_by text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),submitted_count integer NOT NULL DEFAULT 0,verified_count integer NOT NULL DEFAULT 0,open_queries integer NOT NULL DEFAULT 0,FOREIGN KEY(study_id,site_id) REFERENCES ${s}.sites(study_id,id),UNIQUE(study_id,site_id,code),UNIQUE(study_id,site_id,id));
 CREATE TABLE IF NOT EXISTS ${s}.entries(id text PRIMARY KEY,study_id text NOT NULL,site_id text NOT NULL,subject_id text NOT NULL,form_id text NOT NULL,data jsonb NOT NULL DEFAULT '{}',revision integer NOT NULL DEFAULT 1,status text NOT NULL DEFAULT 'Draft' CHECK(status IN ('Draft','Submitted','Attested')),sdv jsonb NOT NULL DEFAULT '{}',verified boolean NOT NULL DEFAULT false,created_by text NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(study_id,site_id,subject_id) REFERENCES ${s}.subjects(study_id,site_id,id),FOREIGN KEY(study_id,form_id) REFERENCES ${s}.forms(study_id,id),UNIQUE(subject_id,form_id),UNIQUE(study_id,site_id,id));
 CREATE TABLE IF NOT EXISTS ${s}.entry_versions(id text PRIMARY KEY,study_id text NOT NULL,site_id text NOT NULL,entry_id text NOT NULL,revision integer NOT NULL,status text NOT NULL,data jsonb NOT NULL,reason text NOT NULL DEFAULT '',actor_id text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(study_id,site_id,entry_id) REFERENCES ${s}.entries(study_id,site_id,id),UNIQUE(entry_id,revision));
 CREATE TABLE IF NOT EXISTS ${s}.queries(id text PRIMARY KEY,study_id text NOT NULL,site_id text NOT NULL,entry_id text NOT NULL,field_key text NOT NULL,description text NOT NULL,response text NOT NULL DEFAULT '',status text NOT NULL DEFAULT 'Open' CHECK(status IN ('Open','Answered','Closed')),created_by text NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(study_id,site_id,entry_id) REFERENCES ${s}.entries(study_id,site_id,id));
 CREATE TABLE IF NOT EXISTS ${s}.operations(id text PRIMARY KEY,study_id text NOT NULL REFERENCES ${s}.studies(id),site_id text,title text NOT NULL,kind text NOT NULL CHECK(kind IN ('task','milestone','training','regulatory','budget','invoice','etmf','validation','amendment','deviation','safety')),reference text NOT NULL,details text NOT NULL,due_date date,status text NOT NULL DEFAULT 'Draft' CHECK(status IN ('Draft','Submitted','Approved','Returned')),revision integer NOT NULL DEFAULT 1,amount numeric(14,2),file_name text,file_hash text,file_base64 text,created_by text NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(study_id,site_id) REFERENCES ${s}.sites(study_id,id));
 CREATE TABLE IF NOT EXISTS ${s}.audit(id text PRIMARY KEY,study_id text NOT NULL REFERENCES ${s}.studies(id),site_id text,actor_id text NOT NULL,action text NOT NULL,entity_id text NOT NULL,reason text NOT NULL DEFAULT '',created_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(study_id,site_id) REFERENCES ${s}.sites(study_id,id));
 ALTER TABLE ${s}.queries ADD COLUMN IF NOT EXISTS entry_revision integer;
 ALTER TABLE ${s}.forms ADD COLUMN IF NOT EXISTS visit_day integer CHECK(visit_day BETWEEN -3650 AND 36500);
 ALTER TABLE ${s}.subjects ADD COLUMN IF NOT EXISTS enrolled_at timestamptz;
 ALTER TABLE ${s}.subjects ADD COLUMN IF NOT EXISTS sdv_count integer NOT NULL DEFAULT 0;
 UPDATE ${s}.subjects s SET sdv_count=(SELECT count(*)::int FROM ${s}.entries e WHERE e.subject_id=s.id AND e.study_id=s.study_id AND e.verified) WHERE sdv_count IS DISTINCT FROM (SELECT count(*)::int FROM ${s}.entries e WHERE e.subject_id=s.id AND e.study_id=s.study_id AND e.verified);
 ALTER TABLE ${s}.operations ADD COLUMN IF NOT EXISTS currency text CHECK(currency ~ '^[A-Z]{3}$');
 ALTER TABLE ${s}.operations ADD COLUMN IF NOT EXISTS payment_reference text;
 ALTER TABLE ${s}.operations ADD COLUMN IF NOT EXISTS paid_at timestamptz;
 ALTER TABLE ${s}.operations ADD COLUMN IF NOT EXISTS paid_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK(paid_amount>=0);
 UPDATE ${s}.operations SET paid_amount=amount WHERE kind='invoice' AND paid_at IS NOT NULL AND paid_amount=0 AND amount>0;
 CREATE UNIQUE INDEX IF NOT EXISTS platform_operation_study_id ON ${s}.operations(study_id,id);
 CREATE TABLE IF NOT EXISTS ${s}.invoice_payments(id text PRIMARY KEY,study_id text NOT NULL,invoice_id text NOT NULL,amount numeric(14,2) NOT NULL CHECK(amount>0),currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),reference text NOT NULL,created_by text NOT NULL,reason text NOT NULL,paid_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(study_id,invoice_id) REFERENCES ${s}.operations(study_id,id));
 CREATE UNIQUE INDEX IF NOT EXISTS platform_payment_ref ON ${s}.invoice_payments(study_id,upper(reference));
 CREATE INDEX IF NOT EXISTS platform_payment_invoice ON ${s}.invoice_payments(study_id,invoice_id);

 CREATE TABLE IF NOT EXISTS ${s}.query_deadlines(query_id text PRIMARY KEY REFERENCES ${s}.queries(id),study_id text NOT NULL,site_id text NOT NULL,due_date date NOT NULL,status text NOT NULL CHECK(status IN ('Open','Answered','Closed')),FOREIGN KEY(study_id,site_id) REFERENCES ${s}.sites(study_id,id));
 CREATE TABLE IF NOT EXISTS ${s}.analysis_mappings(
  id text PRIMARY KEY,study_id text NOT NULL REFERENCES ${s}.studies(id),form_id text NOT NULL,
  field_key text NOT NULL,label text NOT NULL,sap_ref text NOT NULL,
  status text NOT NULL DEFAULT 'Draft' CHECK(status IN ('Draft','Approved','Retired')),
  approval_ref text,approved_by text,approved_at timestamptz,created_by text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(study_id,form_id) REFERENCES ${s}.forms(study_id,id));
 ALTER TABLE ${s}.analysis_mappings ADD COLUMN IF NOT EXISTS method text NOT NULL DEFAULT 'descriptive' CHECK(method IN ('descriptive','regression','welch','survival'));
 ALTER TABLE ${s}.analysis_mappings ADD COLUMN IF NOT EXISTS comparison_key text;
 ALTER TABLE ${s}.analysis_mappings ADD COLUMN IF NOT EXISTS event_value text;
 CREATE INDEX IF NOT EXISTS platform_analysis_study ON ${s}.analysis_mappings(study_id,status,created_at);
 CREATE INDEX IF NOT EXISTS platform_deadlines_study ON ${s}.query_deadlines(study_id,site_id,status,due_date);
 CREATE INDEX IF NOT EXISTS platform_enrollment_trend ON ${s}.subjects(study_id,enrolled_at);
 CREATE TABLE IF NOT EXISTS ${s}.commercial_settings(
  company_id text PRIMARY KEY REFERENCES ${s}.companies(id), plan text NOT NULL CHECK(plan IN ('Trial','Standard','Enterprise')),
  state text NOT NULL CHECK(state IN ('Active','Suspended')), expires_on date,
  finance_enabled boolean NOT NULL DEFAULT true, etmf_enabled boolean NOT NULL DEFAULT true, analysis_enabled boolean NOT NULL DEFAULT true,
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0), updated_by text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
 CREATE TABLE IF NOT EXISTS ${s}.company_branding(
  company_id text PRIMARY KEY REFERENCES ${s}.companies(id), display_name text NOT NULL, accent text NOT NULL CHECK(accent ~ '^#[0-9A-Fa-f]{6}$'),
  logo text, revision integer NOT NULL DEFAULT 1 CHECK(revision>0), updated_by text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(length(logo)<=140000));
 CREATE TABLE IF NOT EXISTS ${s}.support_tickets(
  id text PRIMARY KEY, company_id text NOT NULL REFERENCES ${s}.companies(id), subject text NOT NULL, details text NOT NULL,
  priority text NOT NULL CHECK(priority IN ('Normal','High','Urgent')), status text NOT NULL DEFAULT 'Open' CHECK(status IN ('Open','In progress','Resolved')),
  resolution text NOT NULL DEFAULT '', revision integer NOT NULL DEFAULT 1 CHECK(revision>0), created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
 CREATE TABLE IF NOT EXISTS ${s}.commercial_events(
  id text PRIMARY KEY, company_id text NOT NULL REFERENCES ${s}.companies(id), actor_id text NOT NULL, action text NOT NULL,
  entity_id text NOT NULL, reason text NOT NULL, changes jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
 CREATE INDEX IF NOT EXISTS platform_commercial_events_company ON ${s}.commercial_events(company_id,created_at DESC);
 CREATE INDEX IF NOT EXISTS platform_support_company ON ${s}.support_tickets(company_id,updated_at DESC);
 CREATE INDEX IF NOT EXISTS platform_studies_sponsor ON ${s}.studies(sponsor_id,status);
  CREATE OR REPLACE FUNCTION ${s}.operator() RETURNS boolean LANGUAGE sql STABLE SET search_path TO pg_catalog,clinxel_pmp AS $$ SELECT COALESCE(clinxel_pmp.clinxel_actor_role()='System Administrator',false) $$;
 CREATE OR REPLACE FUNCTION ${s}.company_admin(x text) RETURNS boolean LANGUAGE sql STABLE SET search_path TO pg_catalog,${s} AS $$ SELECT EXISTS(SELECT 1 FROM ${s}.company_users WHERE company_id=x AND user_id=${actor} AND active AND role='Sponsor Admin') $$;
 CREATE OR REPLACE FUNCTION ${s}.company_member(x text) RETURNS boolean LANGUAGE sql STABLE SET search_path TO pg_catalog,${s} AS $$ SELECT EXISTS(SELECT 1 FROM ${s}.company_users WHERE company_id=x AND user_id=${actor} AND active) $$;
 CREATE OR REPLACE FUNCTION ${s}.has_study(x text) RETURNS boolean LANGUAGE sql STABLE SET search_path TO pg_catalog,${s} AS $$ SELECT EXISTS(SELECT 1 FROM ${s}.study_users WHERE study_id=x AND user_id=${actor} AND active AND valid_to>=current_date) $$;
 CREATE OR REPLACE FUNCTION ${s}.study_admin(x text) RETURNS boolean LANGUAGE sql STABLE SET search_path TO pg_catalog,${s} AS $$ SELECT EXISTS(SELECT 1 FROM ${s}.studies WHERE id=x AND ${s}.company_admin(sponsor_id)) $$;
 CREATE OR REPLACE FUNCTION ${s}.study_visible(x text) RETURNS boolean LANGUAGE sql STABLE SET search_path TO pg_catalog,${s} AS $$ SELECT EXISTS(SELECT 1 FROM ${s}.studies WHERE id=x) $$;
 CREATE OR REPLACE FUNCTION ${s}.sponsor_view(x text) RETURNS boolean LANGUAGE sql STABLE SET search_path TO pg_catalog,${s} AS $$ SELECT EXISTS(SELECT 1 FROM ${s}.studies WHERE id=x AND ${s}.company_member(sponsor_id)) $$;
 CREATE OR REPLACE FUNCTION ${s}.site_role(x text,y text,roles text[]) RETURNS boolean LANGUAGE sql STABLE SET search_path TO pg_catalog,${s} AS $$ SELECT EXISTS(SELECT 1 FROM ${s}.study_users WHERE study_id=x AND (y IS NULL OR site_id=y) AND user_id=${actor} AND active AND valid_to>=current_date AND role=ANY(roles)) $$;
 CREATE OR REPLACE FUNCTION ${s}.site_visible(x text,y text) RETURNS boolean LANGUAGE sql STABLE SET search_path TO pg_catalog,${s} AS $$ SELECT ${s}.sponsor_view(x) OR ${s}.site_role(x,y,ARRAY['CRC','PI','CRA','PM','DM','QA','Medical Monitor','Finance']) $$;
 CREATE OR REPLACE FUNCTION ${s}.platform_version() RETURNS integer LANGUAGE sql STABLE SET search_path TO pg_catalog AS $$ SELECT 1 $$;
 CREATE OR REPLACE FUNCTION ${s}.commercial_version() RETURNS integer LANGUAGE sql STABLE SET search_path TO pg_catalog AS $$ SELECT 1 $$;
 CREATE INDEX IF NOT EXISTS platform_company_actor ON ${s}.company_users(user_id,active);
 CREATE INDEX IF NOT EXISTS platform_study_actor ON ${s}.study_users(user_id,study_id,site_id,active);
 CREATE INDEX IF NOT EXISTS platform_sites_study ON ${s}.sites(study_id);
 CREATE INDEX IF NOT EXISTS platform_subjects_study_site ON ${s}.subjects(study_id,site_id);
 CREATE INDEX IF NOT EXISTS platform_entries_study_site ON ${s}.entries(study_id,site_id);
 CREATE INDEX IF NOT EXISTS platform_queries_study_site ON ${s}.queries(study_id,site_id);
 CREATE INDEX IF NOT EXISTS platform_operations_study_site ON ${s}.operations(study_id,site_id);
 CREATE INDEX IF NOT EXISTS platform_audit_study ON ${s}.audit(study_id,created_at);
 CREATE INDEX IF NOT EXISTS platform_subjects_queue ON ${s}.subjects(study_id,site_id,status,created_at DESC,id);
 CREATE INDEX IF NOT EXISTS platform_entries_subject ON ${s}.entries(study_id,subject_id,form_id);
 CREATE INDEX IF NOT EXISTS platform_queries_queue ON ${s}.queries(study_id,site_id,status,updated_at DESC,id);
 CREATE INDEX IF NOT EXISTS platform_ops_queue ON ${s}.operations(study_id,kind,status,updated_at DESC,id);
 `;
 for(const f of ['operator()','company_admin(text)','company_member(text)','has_study(text)','study_admin(text)','study_visible(text)','sponsor_view(text)','site_role(text,text,text[])','site_visible(text,text)','platform_version()','commercial_version()'])sql+=`REVOKE ALL ON FUNCTION ${s}.${f} FROM PUBLIC${test?'':', anon, authenticated'}; GRANT EXECUTE ON FUNCTION ${s}.${f} TO ${r};\n`;
 const subjectRead=`(${s}.sponsor_view(study_id) OR ${role('study_id','site_id',[...clinical,'QA','PM'])})`;
 const nonSponsor=`NOT ${s}.sponsor_view(study_id)`;
 const edit=`(${nonSponsor} AND ${role('study_id','site_id',editors)})`, monitor=`(${nonSponsor} AND ${role('study_id','site_id',monitors)})`;
 const rawClinical=`(${nonSponsor} AND ${role('study_id','site_id',[...clinical,'QA'])})`;
 const opsRead=`((${s}.sponsor_view(study_id)) OR (site_id IS NOT NULL AND ${role('study_id','site_id',staff)} AND (kind NOT IN ('budget','invoice') OR ${role('study_id','site_id',['Finance','PM'])})) OR (site_id IS NULL AND ${role('study_id','NULL',['PM','QA','DM'])} AND created_by=${actor} AND kind NOT IN ('budget','invoice')))`;
 const companyVisible=`(${op} OR ${s}.company_member(company_id) OR EXISTS(SELECT 1 FROM ${s}.studies st WHERE st.sponsor_id=company_id AND ${s}.has_study(st.id)))`;
 const ownerCompany=`(${op} AND EXISTS(SELECT 1 FROM ${s}.companies c WHERE c.id=company_id AND c.kind='Sponsor'))`;
 const companyManager=`(${op} OR ${ca('company_id')})`;
 const policies={
  commercial_settings:{select:companyVisible,insert:`(${ownerCompany} AND updated_by=${actor})`,update:ownerCompany},
  company_branding:{select:companyVisible,insert:`(${companyManager} AND updated_by=${actor} AND EXISTS(SELECT 1 FROM ${s}.companies c WHERE c.id=company_id AND c.kind='Sponsor'))`,update:companyManager},
  support_tickets:{select:companyManager,insert:`(${ca('company_id')} AND created_by=${actor})`,update:op},
  commercial_events:{select:companyManager,insert:`(actor_id=${actor} AND ${companyManager})`},
  companies:{select:`(${op} OR ${s}.company_member(id) OR (owner_sponsor_id IS NOT NULL AND ${s}.company_member(owner_sponsor_id)))`,insert:`(created_by=${actor} AND ((${op}) OR (kind='CRO' AND ${ca('owner_sponsor_id')})))`},
  company_users:{select:`(${op} OR user_id=${actor} OR created_by=${actor})`,insert:`(created_by=${actor} AND (${op} OR ${ca('company_id')}))`,update:`(${op} OR (${ca('company_id')} AND user_id<>${actor}))`},
  studies:{select:`(${op} OR ${s}.company_member(sponsor_id) OR ${s}.has_study(id))`,insert:`(created_by=${actor} AND ${ca('sponsor_id')})`,update:ca('sponsor_id')},
  study_cros:{select:`${s}.sponsor_view(study_id)`,insert:`(created_by=${actor} AND ${sa('study_id')} AND EXISTS (SELECT 1 FROM ${s}.companies c JOIN ${s}.studies st ON st.sponsor_id=c.owner_sponsor_id WHERE st.id=study_id AND c.id=cro_id AND c.kind='CRO'))`},
  sites:{select:site('study_id','id'),insert:sa('study_id'),update:sa('study_id')},
  study_users:{select:`(${op} OR user_id=${actor} OR created_by=${actor} OR ${ca('sponsor_id')})`,insert:`(created_by=${actor} AND ${sa('study_id')})`,update:sa('study_id')},
  forms:{select:`(${s}.sponsor_view(study_id) OR (${s}.has_study(study_id) AND (status='Published' OR ${role('study_id','NULL',['QA','DM','PM'])})))`,insert:`(created_by=${actor} AND (${sa('study_id')} OR ${role('study_id','NULL',['DM','PM'])}))`,update:`(${sa('study_id')} OR ${role('study_id','NULL',['QA'])})`},
  subjects:{select:subjectRead,insert:`(created_by=${actor} AND ${edit})`,update:`(${edit} OR ${monitor})`},
  entries:{select:rawClinical,insert:`(created_by=${actor} AND ${edit})`,update:`(${edit} OR ${monitor})`},
  entry_versions:{select:rawClinical,insert:`(actor_id=${actor} AND ${edit})`},
  queries:{select:rawClinical,insert:`(created_by=${actor} AND ${monitor})`,update:`(${edit} OR ${monitor})`},
  query_deadlines:{select:subjectRead,insert:monitor,update:`(${edit} OR ${monitor})`},
  operations:{select:opsRead,insert:`(created_by=${actor} AND (${sa('study_id')} OR (site_id IS NOT NULL AND ${role('study_id','site_id',staff)} AND (kind NOT IN ('budget','invoice') OR ${role('study_id','site_id',['Finance','PM'])}))))`,update:`(${sa('study_id')} OR (site_id IS NOT NULL AND ${role('study_id','site_id',staff)} AND (kind NOT IN ('budget','invoice') OR ${role('study_id','site_id',['Finance','PM'])})))`},
  invoice_payments:{select:`EXISTS(SELECT 1 FROM ${s}.operations o WHERE o.id=invoice_id AND o.study_id=invoice_payments.study_id)`,insert:`(created_by=${actor} AND ${sa('study_id')} AND EXISTS(SELECT 1 FROM ${s}.operations o WHERE o.id=invoice_id AND o.study_id=invoice_payments.study_id AND o.kind='invoice' AND o.status='Approved' AND o.currency=invoice_payments.currency AND o.paid_at IS NULL))`},
  analysis_mappings:{select:`${s}.sponsor_view(study_id)`,insert:`(created_by=${actor} AND ${sa('study_id')})`,update:sa('study_id')},
  audit:{select:`(${s}.sponsor_view(study_id) OR (site_id IS NOT NULL AND ${site('study_id','site_id')}) OR actor_id=${actor})`,insert:`(actor_id=${actor} AND (${sa('study_id')} OR (site_id IS NOT NULL AND ${site('study_id','site_id')}) OR ${s}.has_study(study_id)))`}
 };
 for(const [table,rules] of Object.entries(policies)){
  sql+=`ALTER TABLE ${s}.${table} ENABLE ROW LEVEL SECURITY; REVOKE ALL ON ${s}.${table} FROM PUBLIC${test?'':', anon, authenticated'}; REVOKE ALL ON ${s}.${table} FROM ${r};\n`;
  for(const [verb,predicate] of Object.entries(rules)){
   const columns=verb==='update'?({commercial_settings:'(plan,state,expires_on,finance_enabled,etmf_enabled,analysis_enabled,revision,updated_by,updated_at)',company_branding:'(display_name,accent,logo,revision,updated_by,updated_at)',support_tickets:'(status,resolution,revision,updated_at)',company_users:'(active)',study_users:'(active,valid_to)',studies:'(status,title)',sites:'(status,ec_reference,cro_id)',forms:'(status,reviewed_by)',subjects:'(status,consent_ref,submitted_count,verified_count,open_queries,enrolled_at,sdv_count)',entries:'(data,revision,status,sdv,verified,updated_at)',queries:'(response,status,updated_at)',query_deadlines:'(status)',operations:'(status,revision,updated_at,payment_reference,paid_at,paid_amount)',analysis_mappings:'(status,approval_ref,approved_by,approved_at)'}[table]||''):'';
   sql+=`GRANT ${verb.toUpperCase()}${columns} ON ${s}.${table} TO ${r}; DROP POLICY IF EXISTS platform_${verb} ON ${s}.${table}; CREATE POLICY platform_${verb} ON ${s}.${table} FOR ${verb.toUpperCase()} TO ${r} ${verb==='insert'?`WITH CHECK (${predicate})`:`USING (${predicate})${verb==='update'?` WITH CHECK (${predicate})`:''}`};\n`;
  }
 }
 // Credential administration is account-wide: never let a sponsor reset an identity
 // delegated to another sponsor or the separate PMP workspace. Private definer checks
 // all memberships rather than the caller's RLS-filtered subset.
 sql+=`
 CREATE TABLE IF NOT EXISTS ${s}.credential_events(id text PRIMARY KEY,company_id text REFERENCES ${s}.companies(id),actor_id text NOT NULL,target_id text NOT NULL,action text NOT NULL,previous_email text,new_email text,reason text NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
 ALTER TABLE ${s}.credential_events ENABLE ROW LEVEL SECURITY;
 REVOKE ALL ON ${s}.credential_events FROM PUBLIC${test?'':', anon, authenticated'}, ${r};
 CREATE OR REPLACE FUNCTION ${s}.credential_scope(c text,u text) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog AS $$
 SELECT COALESCE(u<>current_setting('clinxel.actor_id',true) AND
  CASE WHEN c IS NULL THEN
   clinxel_pmp.clinxel_actor_role()='System Administrator'
   AND EXISTS(SELECT 1 FROM clinxel_pmp.users WHERE id=u AND role<>'System Administrator')
   AND NOT EXISTS(SELECT 1 FROM ${s}.company_users WHERE user_id=u)
   AND NOT EXISTS(SELECT 1 FROM ${s}.study_users WHERE user_id=u)
  ELSE
   (clinxel_pmp.clinxel_actor_role()='System Administrator' OR EXISTS(SELECT 1 FROM ${s}.company_users WHERE company_id=c AND user_id=current_setting('clinxel.actor_id',true) AND active AND role='Sponsor Admin'))
   AND NOT EXISTS(SELECT 1 FROM clinxel_pmp.users WHERE id=u)
   AND (EXISTS(SELECT 1 FROM ${s}.company_users WHERE company_id=c AND user_id=u) OR EXISTS(SELECT 1 FROM ${s}.study_users WHERE sponsor_id=c AND user_id=u))
   AND NOT EXISTS(SELECT 1 FROM ${s}.company_users WHERE user_id=u AND company_id<>c)
   AND NOT EXISTS(SELECT 1 FROM ${s}.study_users WHERE user_id=u AND sponsor_id<>c)
  END,false) $$;
 CREATE OR REPLACE FUNCTION ${s}.credential_record(c text,u text,e text,prior text,reset boolean,why text,event_id text) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog AS $$
 BEGIN
 IF NOT ${s}.credential_scope(c,u) OR length(trim(why)) NOT BETWEEN 1 AND 500 OR (e IS NULL AND NOT reset) THEN RETURN false; END IF;
 IF e IS NOT NULL THEN
  IF length(e)>254 OR e !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN RETURN false; END IF;
  IF c IS NULL THEN UPDATE clinxel_pmp.users SET email=e WHERE id=u;
  ELSE UPDATE ${s}.company_users SET email=e WHERE user_id=u AND company_id=c; UPDATE ${s}.study_users SET email=e WHERE user_id=u AND sponsor_id=c; END IF;
 END IF;
 INSERT INTO ${s}.credential_events(id,company_id,actor_id,target_id,action,previous_email,new_email,reason)
 VALUES(event_id,c,current_setting('clinxel.actor_id',true),u,CASE WHEN e IS NOT NULL AND reset THEN 'EMAIL_AND_PASSWORD_RESET' WHEN e IS NOT NULL THEN 'EMAIL_CHANGED' ELSE 'PASSWORD_RESET' END,CASE WHEN e IS NOT NULL THEN prior END,e,why);
 RETURN true;
 END $$;
 CREATE OR REPLACE FUNCTION ${s}.managed_company_users() RETURNS SETOF ${s}.company_users
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog AS $$
 SELECT cu.* FROM ${s}.company_users cu WHERE clinxel_pmp.clinxel_actor_role()='System Administrator'
 OR cu.user_id=current_setting('clinxel.actor_id',true)
 OR EXISTS(SELECT 1 FROM ${s}.company_users a WHERE a.company_id=cu.company_id AND a.user_id=current_setting('clinxel.actor_id',true) AND a.active AND a.role='Sponsor Admin') $$;
 CREATE OR REPLACE FUNCTION ${s}.managed_credential_events() RETURNS SETOF ${s}.credential_events
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog AS $$
 SELECT ev.* FROM ${s}.credential_events ev WHERE clinxel_pmp.clinxel_actor_role()='System Administrator'
 OR EXISTS(SELECT 1 FROM ${s}.company_users a WHERE a.company_id=ev.company_id AND a.user_id=current_setting('clinxel.actor_id',true) AND a.active AND a.role='Sponsor Admin') ORDER BY ev.created_at DESC LIMIT 100 $$;
 `;
 for(const f of ['credential_scope(text,text)','credential_record(text,text,text,text,boolean,text,text)','managed_company_users()','managed_credential_events()'])sql+=`REVOKE ALL ON FUNCTION ${s}.${f} FROM PUBLIC${test?'':', anon, authenticated'}; GRANT EXECUTE ON FUNCTION ${s}.${f} TO ${r};\n`;
 // The runtime actor is set only after verified Edge authentication. This private function
 // deliberately bypasses raw-entry RLS solely to return fixed study-level aggregates.
 // Explicit tenant membership, approved mapping, published definition and fixed cohort are rechecked inside SQL.
 sql+=`
 CREATE OR REPLACE FUNCTION ${s}.analysis_result(p_study text,p_mapping text) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO pg_catalog AS $$
 DECLARE m record; field_def jsonb; field_type text; result jsonb; total_n integer; valid_n integer; distinct_small boolean; other_def jsonb; other_type text; events integer; censored integer;
 BEGIN
  IF NOT EXISTS(SELECT 1 FROM ${s}.studies st JOIN ${s}.company_users cu ON cu.company_id=st.sponsor_id
    WHERE st.id=p_study AND cu.user_id=current_setting('clinxel.actor_id',true) AND cu.active AND cu.role IN ('Sponsor Admin','Sponsor Reviewer')) THEN
   RETURN NULL;
  END IF;
  SELECT am.*,f.definition,f.status AS form_status INTO m FROM ${s}.analysis_mappings am JOIN ${s}.forms f
   ON f.study_id=am.study_id AND f.id=am.form_id WHERE am.study_id=p_study AND am.id=p_mapping AND am.status='Approved' AND am.approval_ref IS NOT NULL AND am.approval_ref<>'' AND am.approved_by IS NOT NULL AND am.approved_at IS NOT NULL AND f.status='Published';
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT x.value INTO field_def FROM jsonb_array_elements(m.definition) AS x(value) WHERE x.value->>'key'=m.field_key;
  field_type:=field_def->>'type';
  IF field_type IS NULL OR field_type NOT IN ('number','bmi','select') THEN RETURN NULL; END IF;
  -- One entry per participant/form, with no open queries. No arbitrary filter, date slice or subject selector.
  SELECT count(*)::int INTO total_n FROM ${s}.subjects p WHERE p.study_id=p_study AND p.status IN ('Enrolled','Completed','Withdrawn') AND p.enrolled_at IS NOT NULL;
  IF m.method<>'descriptive' THEN
   SELECT x.value INTO other_def FROM jsonb_array_elements(m.definition) AS x(value) WHERE x.value->>'key'=m.comparison_key;
   other_type:=other_def->>'type';
   IF field_type NOT IN ('number','bmi') OR m.field_key=m.comparison_key OR other_type IS NULL THEN RETURN NULL; END IF;
   IF m.method='regression' AND other_type IN ('number','bmi') THEN
    WITH pairs AS (
     SELECT (e.data->>m.field_key)::numeric AS y,(e.data->>m.comparison_key)::numeric AS x
     FROM ${s}.entries e JOIN ${s}.subjects p ON p.study_id=e.study_id AND p.site_id=e.site_id AND p.id=e.subject_id
     WHERE e.study_id=p_study AND e.form_id=m.form_id AND e.status='Attested' AND e.verified AND p.enrolled_at IS NOT NULL
     AND p.status IN ('Enrolled','Completed','Withdrawn') AND jsonb_typeof(e.data->m.field_key)='number' AND jsonb_typeof(e.data->m.comparison_key)='number'
     AND NOT EXISTS(SELECT 1 FROM ${s}.queries q WHERE q.study_id=e.study_id AND q.entry_id=e.id AND q.status<>'Closed')
     AND abs((e.data->>m.field_key)::numeric)<=1e100 AND abs((e.data->>m.comparison_key)::numeric)<=1e100
    ) SELECT count(*)::int,jsonb_build_object('slope',regr_slope(y::float8,x::float8),'intercept',regr_intercept(y::float8,x::float8),'r_squared',CASE WHEN regr_r2(y::float8,x::float8) IS NOT NULL THEN LEAST(1,GREATEST(0,regr_r2(y::float8,x::float8))) END,'correlation',CASE WHEN corr(y::float8,x::float8) IS NOT NULL THEN LEAST(1,GREATEST(-1,corr(y::float8,x::float8))) END) INTO valid_n,result FROM pairs;
   ELSIF m.method IN ('welch','survival') AND other_type='select' AND jsonb_array_length(other_def->'options')=2 THEN
    IF m.method='welch' THEN
     WITH pairs AS (
      SELECT (e.data->>m.field_key)::numeric AS y,e.data->>m.comparison_key AS grp
      FROM ${s}.entries e JOIN ${s}.subjects p ON p.study_id=e.study_id AND p.site_id=e.site_id AND p.id=e.subject_id
      WHERE e.study_id=p_study AND e.form_id=m.form_id AND e.status='Attested' AND e.verified AND p.enrolled_at IS NOT NULL
      AND p.status IN ('Enrolled','Completed','Withdrawn') AND jsonb_typeof(e.data->m.field_key)='number' AND other_def->'options' @> jsonb_build_array(e.data->m.comparison_key)
      AND NOT EXISTS(SELECT 1 FROM ${s}.queries q WHERE q.study_id=e.study_id AND q.entry_id=e.id AND q.status<>'Closed')
     ), counts AS (SELECT opt.category,count(p.y)::int AS n,avg(p.y)::float8 AS mean,var_samp(p.y)::float8 AS variance FROM jsonb_array_elements_text(other_def->'options') WITH ORDINALITY opt(category,ord) LEFT JOIN pairs p ON p.grp=opt.category GROUP BY opt.category,opt.ord ORDER BY opt.ord)
     SELECT sum(n)::int,bool_or(n<5),jsonb_agg(jsonb_build_object('category',category,'n',n,'mean',mean,'variance',variance)) INTO valid_n,distinct_small,result FROM counts;
    ELSE
     IF NOT (other_def->'options' @> jsonb_build_array(m.event_value)) THEN RETURN NULL; END IF;
     WITH observed AS (
      SELECT (e.data->>m.field_key)::numeric AS t,(e.data->>m.comparison_key=m.event_value) AS event
      FROM ${s}.entries e JOIN ${s}.subjects p ON p.study_id=e.study_id AND p.site_id=e.site_id AND p.id=e.subject_id
      WHERE e.study_id=p_study AND e.form_id=m.form_id AND e.status='Attested' AND e.verified AND p.enrolled_at IS NOT NULL
      AND p.status IN ('Enrolled','Completed','Withdrawn') AND jsonb_typeof(e.data->m.field_key)='number' AND other_def->'options' @> jsonb_build_array(e.data->m.comparison_key)
      AND NOT EXISTS(SELECT 1 FROM ${s}.queries q WHERE q.study_id=e.study_id AND q.entry_id=e.id AND q.status<>'Closed')
      AND (e.data->>m.field_key)::numeric>=0
     ), freq AS (SELECT t,count(*) AS removed,count(*) FILTER(WHERE event) AS d FROM observed GROUP BY t),
     risk AS (SELECT t,d,sum(removed) OVER(ORDER BY t DESC) AS at_risk FROM freq),
     curve AS (SELECT t,at_risk,CASE WHEN max(CASE WHEN d=at_risk THEN 1 ELSE 0 END) OVER(ORDER BY t)>0 THEN 0 ELSE exp(sum(CASE WHEN d<at_risk THEN ln(1-d/at_risk) ELSE 0 END) OVER(ORDER BY t)) END AS survival FROM risk),
     grid AS (SELECT g.day,(SELECT count(*) FROM observed o WHERE o.t>=g.day) AS at_risk,COALESCE((SELECT c.survival FROM curve c WHERE c.t<=g.day ORDER BY c.t DESC LIMIT 1),1) AS survival FROM generate_series(0,3600,30) g(day))
     SELECT (SELECT count(*)::int FROM observed),(SELECT count(*)::int FROM observed WHERE event),(SELECT count(*)::int FROM observed WHERE NOT event),
       (SELECT jsonb_agg(jsonb_build_object('day',day,'survival',round(survival*100,3),'at_risk',at_risk) ORDER BY day) FROM grid WHERE at_risk>=5)
       INTO valid_n,events,censored,result;
     distinct_small:=(events BETWEEN 1 AND 4 OR censored BETWEEN 1 AND 4);
    END IF;
   ELSE RETURN NULL; END IF;
   IF valid_n<5 OR COALESCE(distinct_small,false) THEN RETURN jsonb_build_object('suppressed',true,'cohort',total_n,'type',m.method); END IF;
   RETURN jsonb_build_object('suppressed',false,'cohort',total_n,'observed',valid_n,'unavailable',total_n-valid_n,'type',m.method,'summary',result);
  END IF;
  IF field_type IN ('number','bmi') THEN
   WITH observed AS (
    SELECT CASE WHEN jsonb_typeof(e.data->m.field_key)='number' THEN (e.data->>m.field_key)::numeric END AS v
    FROM ${s}.entries e JOIN ${s}.subjects p ON p.study_id=e.study_id AND p.site_id=e.site_id AND p.id=e.subject_id
    WHERE e.study_id=p_study AND e.form_id=m.form_id AND e.status='Attested' AND e.verified AND p.enrolled_at IS NOT NULL
     AND p.status IN ('Enrolled','Completed','Withdrawn') AND NOT EXISTS(SELECT 1 FROM ${s}.queries q WHERE q.study_id=e.study_id AND q.entry_id=e.id AND q.status<>'Closed')
   )
   SELECT count(v)::int,jsonb_build_object('mean',round(avg(v),2),'sd',round(stddev_samp(v),2),
      'median',round((percentile_cont(0.5) WITHIN GROUP (ORDER BY v))::numeric,2),
      'q1',round((percentile_cont(0.25) WITHIN GROUP (ORDER BY v))::numeric,2),
      'q3',round((percentile_cont(0.75) WITHIN GROUP (ORDER BY v))::numeric,2),
      'variance',var_samp(v),'se',stddev_samp(v)/sqrt(NULLIF(count(v),0)::numeric),
      'min',min(v),'max',max(v),'range',max(v)-min(v),
      'iqr',(percentile_cont(0.75) WITHIN GROUP (ORDER BY v))-(percentile_cont(0.25) WITHIN GROUP (ORDER BY v))) INTO valid_n,result FROM observed;
  ELSE
   WITH observed AS (
    SELECT e.data->>m.field_key AS v FROM ${s}.entries e JOIN ${s}.subjects p ON p.study_id=e.study_id AND p.site_id=e.site_id AND p.id=e.subject_id
    WHERE e.study_id=p_study AND e.form_id=m.form_id AND e.status='Attested' AND e.verified AND p.enrolled_at IS NOT NULL
     AND p.status IN ('Enrolled','Completed','Withdrawn') AND jsonb_typeof(e.data->m.field_key)='string'
     AND field_def->'options' @> jsonb_build_array(e.data->m.field_key)
     AND NOT EXISTS(SELECT 1 FROM ${s}.queries q WHERE q.study_id=e.study_id AND q.entry_id=e.id AND q.status<>'Closed')
   ), counts AS (SELECT opt.category,count(o.v)::int AS n FROM jsonb_array_elements_text(field_def->'options') opt(category) LEFT JOIN observed o ON o.v=opt.category GROUP BY opt.category)
   SELECT COALESCE(sum(n),0)::int,COALESCE(bool_or(n BETWEEN 1 AND 4),false),jsonb_agg(jsonb_build_object('category',category,'count',n) ORDER BY category) INTO valid_n,distinct_small,result FROM counts;
  END IF;
  IF valid_n<5 OR COALESCE(distinct_small,false) THEN RETURN jsonb_build_object('suppressed',true,'cohort',total_n,'type',field_type); END IF;
  RETURN jsonb_build_object('suppressed',false,'cohort',total_n,'observed',valid_n,'unavailable',total_n-valid_n,'type',field_type,'summary',result);
 END $$;
 REVOKE ALL ON FUNCTION ${s}.analysis_result(text,text) FROM PUBLIC${test?'':', anon, authenticated'};
 GRANT EXECUTE ON FUNCTION ${s}.analysis_result(text,text) TO ${r};
 `;
 // Synthetic-only export: immutable first fixture revisions, no operational entries or user-entered text.
 sql+=`
 CREATE OR REPLACE FUNCTION ${s}.demo_snapshot(p_study text) RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog AS $$
 WITH eligible AS (
 SELECT st.id,st.code FROM ${s}.studies st JOIN ${s}.companies co ON co.id=st.sponsor_id
 JOIN ${s}.company_users cu ON cu.company_id=co.id
 WHERE st.id=p_study AND co.id='673f9ee4-274f-413e-9060-65ed0d041486' AND co.code='VZDEMO01'
 AND st.created_by='VZ-DEMO-FIXTURE-2027' AND st.code IN ('VZ-DEMO-CARDIO','VZ-DEMO-DIAB','VZ-DEMO-ONC','VZ-DEMO-RESP','VZ-DEMO-NEURO')
 AND cu.user_id=current_setting('clinxel.actor_id',true) AND cu.active AND cu.role='Sponsor Admin'
 ), data AS (
 SELECT p.id AS participant, si.code AS site, f.code AS form, f.visit_code AS visit,
 f.version, v.status, e.verified AND e.revision=1 AS verified,
 COALESCE((SELECT jsonb_object_agg(d.value->>'key',CASE WHEN d.value->>'type' IN ('number','bmi')
 AND jsonb_typeof(v.data->(d.value->>'key'))='number' THEN v.data->(d.value->>'key')
 WHEN d.value->>'type'='select' AND jsonb_typeof(v.data->(d.value->>'key'))='string'
 AND d.value->'options' @> jsonb_build_array(v.data->(d.value->>'key')) THEN v.data->(d.value->>'key') ELSE 'null'::jsonb END)
 FROM jsonb_array_elements(f.definition) d(value) WHERE d.value->>'type' IN ('number','bmi','select')), '{}'::jsonb) AS fields
 FROM eligible st JOIN ${s}.subjects p ON p.study_id=st.id AND p.created_by='VZ-DEMO-FIXTURE-2027'
 JOIN ${s}.sites si ON si.id=p.site_id AND si.study_id=st.id
 JOIN ${s}.entries e ON e.study_id=st.id AND e.subject_id=p.id AND e.site_id=p.site_id AND e.created_by='VZ-DEMO-FIXTURE-2027'
 JOIN ${s}.entry_versions v ON v.entry_id=e.id AND v.study_id=e.study_id AND v.site_id=e.site_id AND v.revision=1 AND v.actor_id='VZ-DEMO-FIXTURE-2027'
 JOIN ${s}.forms f ON f.id=e.form_id AND f.study_id=st.id AND f.created_by='VZ-DEMO-FIXTURE-2027' AND f.version=1
 )
 SELECT CASE WHEN EXISTS(SELECT 1 FROM eligible) THEN jsonb_build_object(
 'study',(SELECT code FROM eligible),'dataset','VZ-DEMO-FIXTURE-2027 / immutable revision 1',
 'asOf',now(),'rows',COALESCE((SELECT jsonb_agg(to_jsonb(data) ORDER BY form,site,participant) FROM data),'[]'::jsonb)) END
 $$;
 REVOKE ALL ON FUNCTION ${s}.demo_snapshot(text) FROM PUBLIC${test?'':', anon, authenticated'};
 GRANT EXECUTE ON FUNCTION ${s}.demo_snapshot(text) TO ${r};
 `;
 // Query age uses the actual opening audit event, never the last-update timestamp.
 // Role and expiry checks are inside the security-definer function; no query text or identifiers returned.
 sql+=`
 CREATE INDEX IF NOT EXISTS platform_query_open_event ON ${s}.audit(study_id,site_id,entity_id,created_at) WHERE action='RAISE_QUERY';
 CREATE OR REPLACE FUNCTION ${s}.query_ageing(p_study text) RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog AS $$
 WITH permitted AS (
 SELECT si.id FROM ${s}.sites si JOIN ${s}.studies st ON st.id=si.study_id
 WHERE st.id=p_study AND (
 EXISTS(SELECT 1 FROM ${s}.company_users cu WHERE cu.company_id=st.sponsor_id AND cu.user_id=current_setting('clinxel.actor_id',true) AND cu.active)
 OR EXISTS(SELECT 1 FROM ${s}.study_users u WHERE u.study_id=p_study AND u.site_id=si.id AND u.user_id=current_setting('clinxel.actor_id',true) AND u.active AND u.valid_to>=CURRENT_DATE AND u.role IN ('CRC','PI','CRA','PM','DM','QA','Medical Monitor'))
 )), dates AS (
 SELECT (CURRENT_DATE-(SELECT min(a.created_at)::date FROM ${s}.audit a WHERE a.study_id=q.study_id AND a.site_id=q.site_id AND a.entity_id=q.id AND a.action='RAISE_QUERY')) AS age
 FROM ${s}.queries q JOIN permitted p ON p.id=q.site_id WHERE q.study_id=p_study AND q.status<>'Closed'
 ) SELECT CASE WHEN EXISTS(SELECT 1 FROM permitted) THEN jsonb_build_object(
 'total',count(*),'under7',count(*) FILTER(WHERE age BETWEEN 0 AND 6),
 'days7to14',count(*) FILTER(WHERE age BETWEEN 7 AND 14),
 'days15to29',count(*) FILTER(WHERE age BETWEEN 15 AND 29),
 'days30plus',count(*) FILTER(WHERE age>=30),
 'unknown',count(*) FILTER(WHERE age IS NULL OR age<0)) END FROM dates
 $$;
 REVOKE ALL ON FUNCTION ${s}.query_ageing(text) FROM PUBLIC${test?'':', anon, authenticated'};
 GRANT EXECUTE ON FUNCTION ${s}.query_ageing(text) TO ${r};
 `;
 return sql;
}
