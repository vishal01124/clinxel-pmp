// Additive, private CLINXEL workspace release. Existing study and account grants remain intact.
export function buildEnterpriseSql({test=false}={}) {
 const s='clinxel_pmp',r='clinxel_edge_runtime',admin=s+".clinxel_actor_role()='System Administrator'";
 return `
 CREATE TABLE IF NOT EXISTS ${s}.cro_organizations (
  id text PRIMARY KEY, code text NOT NULL UNIQUE, name text NOT NULL, created_at text NOT NULL, created_by text NOT NULL
 );
 ALTER TABLE ${s}.cro_organizations ENABLE ROW LEVEL SECURITY;
 REVOKE ALL ON ${s}.cro_organizations FROM PUBLIC${test?'':', anon, authenticated'};
 GRANT SELECT, INSERT ON ${s}.cro_organizations TO ${r};
 DROP POLICY IF EXISTS cro_admin_read ON ${s}.cro_organizations;
 CREATE POLICY cro_admin_read ON ${s}.cro_organizations FOR SELECT TO ${r} USING (${admin});
 DROP POLICY IF EXISTS cro_admin_create ON ${s}.cro_organizations;
 CREATE POLICY cro_admin_create ON ${s}.cro_organizations FOR INSERT TO ${r} WITH CHECK (${admin} AND created_by=current_setting('clinxel.actor_id',true));
 ALTER TABLE ${s}.users ADD COLUMN IF NOT EXISTS cro_id text REFERENCES ${s}.cro_organizations(id);
 GRANT UPDATE(organization,cro_id,delegation_valid_to) ON ${s}.users TO ${r};
 GRANT UPDATE(valid_to) ON ${s}.user_site_assignments TO ${r};
 DROP POLICY IF EXISTS clinxel_access_assignment_update ON ${s}.user_site_assignments;
 CREATE POLICY clinxel_access_assignment_update ON ${s}.user_site_assignments FOR UPDATE TO ${r} USING (${admin}) WITH CHECK (${admin});
 ALTER TABLE ${s}.ecrf_forms ADD COLUMN IF NOT EXISTS field_sdv_json text NOT NULL DEFAULT '{}';
 GRANT UPDATE(is_valid,invalidated_reason) ON ${s}.electronic_signatures TO ${r};
 DROP POLICY IF EXISTS clinxel_pi_invalidate ON ${s}.electronic_signatures;
 CREATE POLICY clinxel_pi_invalidate ON ${s}.electronic_signatures FOR UPDATE TO ${r} USING (${s}.clinxel_actor_role()='Principal Investigator' AND ${s}.clinxel_scope_visit(visit_id)) WITH CHECK (${s}.clinxel_actor_role()='Principal Investigator' AND ${s}.clinxel_scope_visit(visit_id));
 CREATE INDEX IF NOT EXISTS enterprise_users_cro_idx ON ${s}.users(cro_id);
 CREATE INDEX IF NOT EXISTS enterprise_visits_status_idx ON ${s}.visits(visit_status,sdv_status);
 CREATE INDEX IF NOT EXISTS enterprise_queries_status_idx ON ${s}.queries(status,due_date);
 CREATE OR REPLACE FUNCTION ${s}.clinxel_enterprise_version() RETURNS integer LANGUAGE sql STABLE SET search_path TO pg_catalog AS $$ SELECT 1 $$;
 REVOKE ALL ON FUNCTION ${s}.clinxel_enterprise_version() FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION ${s}.clinxel_enterprise_version() TO ${r};
 `;
}
