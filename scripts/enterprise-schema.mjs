// Additive, private CLINXEL workspace release. Existing study and account grants remain intact.
export function buildEnterpriseSql({test=false}={}) {
 const s='clinxel_pmp',r='clinxel_edge_runtime',admin=s+".clinxel_actor_role()='System Administrator'",croRegistrar=s+".clinxel_actor_role() IN ('System Administrator','Sponsor')";
 return `
 CREATE TABLE IF NOT EXISTS ${s}.cro_organizations (
  id text PRIMARY KEY, code text NOT NULL UNIQUE, name text NOT NULL, created_at text NOT NULL, created_by text NOT NULL
 );
 ALTER TABLE ${s}.cro_organizations ENABLE ROW LEVEL SECURITY;
 REVOKE ALL ON ${s}.cro_organizations FROM PUBLIC${test?'':', anon, authenticated'};
 GRANT SELECT, INSERT ON ${s}.cro_organizations TO ${r};
 DROP POLICY IF EXISTS cro_admin_read ON ${s}.cro_organizations;
 CREATE POLICY cro_admin_read ON ${s}.cro_organizations FOR SELECT TO ${r} USING (${croRegistrar});
 DROP POLICY IF EXISTS cro_admin_create ON ${s}.cro_organizations;
 CREATE POLICY cro_admin_create ON ${s}.cro_organizations FOR INSERT TO ${r} WITH CHECK (${croRegistrar} AND created_by=current_setting('clinxel.actor_id',true));
 ALTER TABLE ${s}.users ADD COLUMN IF NOT EXISTS cro_id text REFERENCES ${s}.cro_organizations(id);
 GRANT UPDATE(organization,cro_id,delegation_valid_to) ON ${s}.users TO ${r};
 GRANT UPDATE(valid_to) ON ${s}.user_site_assignments TO ${r};
 DROP POLICY IF EXISTS clinxel_access_assignment_update ON ${s}.user_site_assignments;
 CREATE POLICY clinxel_access_assignment_update ON ${s}.user_site_assignments FOR UPDATE TO ${r} USING (${admin}) WITH CHECK (${admin});
 ALTER TABLE ${s}.ecrf_forms ADD COLUMN IF NOT EXISTS field_sdv_json text NOT NULL DEFAULT '{}';
 GRANT UPDATE(is_valid,invalidated_reason) ON ${s}.electronic_signatures TO ${r};
 DROP POLICY IF EXISTS clinxel_pi_invalidate ON ${s}.electronic_signatures;
 CREATE POLICY clinxel_pi_invalidate ON ${s}.electronic_signatures FOR UPDATE TO ${r} USING (${s}.clinxel_actor_role()='Principal Investigator' AND ${s}.clinxel_scope_visit(visit_id)) WITH CHECK (${s}.clinxel_actor_role()='Principal Investigator' AND ${s}.clinxel_scope_visit(visit_id));

 ALTER TABLE ${s}.cro_organizations ADD COLUMN IF NOT EXISTS site_ids_json jsonb NOT NULL DEFAULT '[]'::jsonb;
 -- Preserve explicit, existing CRA/monitor delegations, never infer study-wide rights.
 DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='clinxel_pmp' AND p.proname='clinxel_cro_scope_version') THEN
   UPDATE ${s}.cro_organizations c SET site_ids_json=COALESCE((SELECT jsonb_agg(DISTINCT a.site_id) FROM ${s}.users u JOIN ${s}.user_site_assignments a ON a.user_id=u.id WHERE u.cro_id=c.id AND u.status='Active' AND a.role_at_site=u.role AND left(a.valid_from,10)<=to_char(current_date,'YYYY-MM-DD') AND (a.valid_to IS NULL OR left(a.valid_to,10)>=to_char(current_date,'YYYY-MM-DD'))),'[]'::jsonb);
 END IF;
 END $$;
 GRANT UPDATE(site_ids_json) ON ${s}.cro_organizations TO ${r};
 DROP POLICY IF EXISTS cro_admin_scope_update ON ${s}.cro_organizations;
 CREATE POLICY cro_admin_scope_update ON ${s}.cro_organizations FOR UPDATE TO ${r} USING (${admin}) WITH CHECK (${admin});
 DROP POLICY IF EXISTS cro_member_read ON ${s}.cro_organizations;
 CREATE POLICY cro_member_read ON ${s}.cro_organizations FOR SELECT TO ${r} USING (EXISTS (SELECT 1 FROM ${s}.users u WHERE u.id=current_setting('clinxel.actor_id',true) AND u.cro_id=cro_organizations.id AND u.status='Active'));
 CREATE OR REPLACE FUNCTION ${s}.clinxel_scope_site(target text) RETURNS boolean LANGUAGE sql STABLE SET search_path TO pg_catalog, clinxel_pmp AS $$
 SELECT COALESCE(clinxel_pmp.clinxel_actor_role() IN ('System Administrator','Sponsor'),false)
 OR EXISTS (SELECT 1 FROM clinxel_pmp.users u LEFT JOIN clinxel_pmp.cro_organizations c ON c.id=u.cro_id
   WHERE u.id=current_setting('clinxel.actor_id',true) AND u.role=clinxel_pmp.clinxel_actor_role()
   AND ((u.role IN ('CRO Project Manager','Data Manager','QA Officer','Finance Officer') AND jsonb_exists(c.site_ids_json,target))
    OR (u.role IN ('Clinical Research Coordinator','Principal Investigator','Clinical Research Associate','Medical Monitor')
     AND (u.cro_id IS NULL OR jsonb_exists(c.site_ids_json,target))
     AND EXISTS (SELECT 1 FROM clinxel_pmp.user_site_assignments a WHERE a.user_id=u.id AND a.site_id=target AND a.role_at_site=u.role
       AND left(a.valid_from,10)<=to_char(current_date,'YYYY-MM-DD') AND (a.valid_to IS NULL OR left(a.valid_to,10)>=to_char(current_date,'YYYY-MM-DD'))))))
 $$;
 REVOKE ALL ON FUNCTION ${s}.clinxel_scope_site(text) FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION ${s}.clinxel_scope_site(text) TO ${r};
 ALTER TABLE ${s}.management_records ADD COLUMN IF NOT EXISTS cro_id text REFERENCES ${s}.cro_organizations(id);
 DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='clinxel_pmp' AND p.proname='clinxel_cro_scope_version') THEN
   UPDATE ${s}.management_records m SET cro_id=u.cro_id FROM ${s}.users u WHERE m.owner_id=u.id AND m.cro_id IS NULL;
 END IF;
 END $$;
 -- Existing management policies still enforce role/kind rights; this restrictive policy adds organizational isolation.
 DROP POLICY IF EXISTS mgmt_cro_scope ON ${s}.management_records;
 CREATE POLICY mgmt_cro_scope ON ${s}.management_records AS RESTRICTIVE FOR ALL TO ${r} USING (
  ${s}.clinxel_actor_role() IN ('System Administrator','Sponsor') OR kind='control' OR (kind='crf' AND status='Approved')
  OR (site_id IS NOT NULL AND ${s}.clinxel_scope_site(site_id))
  OR (site_id IS NULL AND ((cro_id IS NULL AND owner_id=current_setting('clinxel.actor_id',true)) OR (cro_id IS NOT NULL AND EXISTS (SELECT 1 FROM ${s}.users u WHERE u.id=current_setting('clinxel.actor_id',true) AND u.cro_id=management_records.cro_id))))
 ) WITH CHECK (
  ${s}.clinxel_actor_role() IN ('System Administrator','Sponsor')
  OR (kind<>'control' AND (site_id IS NOT NULL AND ${s}.clinxel_scope_site(site_id) OR (site_id IS NULL AND ((cro_id IS NULL AND owner_id=current_setting('clinxel.actor_id',true)) OR (cro_id IS NOT NULL AND EXISTS (SELECT 1 FROM ${s}.users u WHERE u.id=current_setting('clinxel.actor_id',true) AND u.cro_id=management_records.cro_id))))))
 );

 DROP POLICY IF EXISTS clinxel_cro_locks ON ${s}.database_locks;
 CREATE POLICY clinxel_cro_locks ON ${s}.database_locks AS RESTRICTIVE FOR ALL TO ${r} USING (
  ${s}.clinxel_actor_role() IN ('System Administrator','Sponsor')
  OR (lock_level='Visit' AND ${s}.clinxel_scope_visit(target_id))
  OR (lock_level='Site' AND ${s}.clinxel_scope_site(target_id))
  OR (lock_level='Participant' AND ${s}.clinxel_scope_participant(target_id))
 ) WITH CHECK (${s}.clinxel_actor_role() IN ('System Administrator','Sponsor'));
 CREATE OR REPLACE FUNCTION ${s}.clinxel_cro_scope_version() RETURNS integer LANGUAGE sql STABLE SET search_path TO pg_catalog AS $$ SELECT 1 $$;
 REVOKE ALL ON FUNCTION ${s}.clinxel_cro_scope_version() FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION ${s}.clinxel_cro_scope_version() TO ${r};
 CREATE INDEX IF NOT EXISTS enterprise_users_cro_idx ON ${s}.users(cro_id);
 CREATE INDEX IF NOT EXISTS enterprise_visits_status_idx ON ${s}.visits(visit_status,sdv_status);
 CREATE INDEX IF NOT EXISTS enterprise_queries_status_idx ON ${s}.queries(status,due_date);
 CREATE OR REPLACE FUNCTION ${s}.clinxel_enterprise_version() RETURNS integer LANGUAGE sql STABLE SET search_path TO pg_catalog AS $$ SELECT 2 $$;
 REVOKE ALL ON FUNCTION ${s}.clinxel_enterprise_version() FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION ${s}.clinxel_enterprise_version() TO ${r};
 `;
}
