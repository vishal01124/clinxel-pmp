// Only the private CLINXEL schema and its existing restricted runtime role.
export const RUNTIME = 'clinxel_edge_runtime';
export const SITE_TABLES = ['sites','participants','participant_pii','consent_records','eligibility_assessments','visits','ecrf_forms','lesions','implanted_devices','medications','followup_calls','queries','query_messages','adverse_events','clinical_endpoints','incident_reports','protocol_deviations','monitoring_visits','electronic_signatures','documents','audit_trail'];
export function buildWorkspaceScopeSql() {
  const s='clinxel_pmp';
  const globalRoles="('System Administrator','Sponsor','CRO Project Manager','Data Manager','QA Officer')";
  const funcs = `
CREATE OR REPLACE FUNCTION ${s}.clinxel_actor_role() RETURNS text LANGUAGE sql STABLE SET search_path TO pg_catalog, clinxel_pmp AS $$
  SELECT role FROM clinxel_pmp.users WHERE id=current_setting('clinxel.actor_id',true) AND status='Active'
    AND (delegation_valid_from IS NULL OR left(delegation_valid_from,10) <= to_char(current_date,'YYYY-MM-DD'))
    AND (delegation_valid_to IS NULL OR left(delegation_valid_to,10) >= to_char(current_date,'YYYY-MM-DD'))
$$;
CREATE OR REPLACE FUNCTION ${s}.clinxel_scope_site(target text) RETURNS boolean LANGUAGE sql STABLE SET search_path TO pg_catalog, clinxel_pmp AS $$
  SELECT COALESCE(clinxel_pmp.clinxel_actor_role() IN ${globalRoles},false)
    OR EXISTS (SELECT 1 FROM clinxel_pmp.user_site_assignments a
      WHERE a.user_id=current_setting('clinxel.actor_id',true) AND a.site_id=target
        AND a.role_at_site=clinxel_pmp.clinxel_actor_role()
        AND left(a.valid_from,10) <= to_char(current_date,'YYYY-MM-DD')
        AND (a.valid_to IS NULL OR left(a.valid_to,10) >= to_char(current_date,'YYYY-MM-DD')))
$$;
CREATE OR REPLACE FUNCTION ${s}.clinxel_scope_participant(target text) RETURNS boolean LANGUAGE sql STABLE SET search_path TO pg_catalog, clinxel_pmp AS $$
  SELECT EXISTS (SELECT 1 FROM clinxel_pmp.participants p WHERE p.id=target)
$$;
CREATE OR REPLACE FUNCTION ${s}.clinxel_scope_visit(target text) RETURNS boolean LANGUAGE sql STABLE SET search_path TO pg_catalog, clinxel_pmp AS $$
  SELECT EXISTS (SELECT 1 FROM clinxel_pmp.visits v WHERE v.id=target)
$$;
CREATE OR REPLACE FUNCTION ${s}.clinxel_workspace_version() RETURNS integer LANGUAGE sql STABLE SET search_path TO pg_catalog AS $$ SELECT 1 $$;
`;
  const child = 'clinxel_pmp.clinxel_scope_participant(participant_record_id)';
  const site = 'clinxel_pmp.clinxel_scope_site(site_id)';
  const actor = 'clinxel_pmp.clinxel_actor_role()';
  const global = `${actor} IN ${globalRoles}`;
  const pii = `(${actor} IN ('Clinical Research Coordinator','Principal Investigator') AND EXISTS (SELECT 1 FROM clinxel_pmp.users u WHERE u.id=current_setting('clinxel.actor_id',true) AND u.can_access_pii=1))`;
  const predicate = {
    sites:`(clinxel_pmp.clinxel_scope_site(id) OR ${actor}='Finance Officer')`,
    participants:site,
    participant_pii:`(${pii} AND ${child})`,
    consent_records:child, eligibility_assessments:child, visits:child,ecrf_forms:child,lesions:child,implanted_devices:child,
    medications:child,followup_calls:child,queries:`(${site} AND ${child})`,
    query_messages:'EXISTS (SELECT 1 FROM clinxel_pmp.queries q WHERE q.id=query_id)',
    adverse_events:child,clinical_endpoints:child,incident_reports:child,
    protocol_deviations:`(${site} AND (participant_record_id IS NULL OR ${child}))`,
    monitoring_visits:site,electronic_signatures:child,
    documents:`((restricted_access=0 OR ${pii}) AND (site_id IS NULL OR ${site}) AND (participant_record_id IS NULL OR ${child}) AND (site_id IS NOT NULL OR participant_record_id IS NOT NULL OR ${global}))`,
    audit_trail:`(${global} OR (user_id=current_setting('clinxel.actor_id',true) AND entity_id=user_id AND entity_type='user' AND action='SELF_PASSWORD_CHANGED') OR (site_id IS NOT NULL AND ${site}) OR (participant_id IS NOT NULL AND clinxel_pmp.clinxel_scope_participant(participant_id)) OR (visit_id IS NOT NULL AND clinxel_pmp.clinxel_scope_visit(visit_id)))`,
  };
  let sql=funcs;
  for (const f of ['clinxel_actor_role()','clinxel_scope_site(text)','clinxel_scope_participant(text)','clinxel_scope_visit(text)','clinxel_workspace_version()']) {
    sql+=`REVOKE ALL ON FUNCTION ${s}.${f} FROM PUBLIC; GRANT EXECUTE ON FUNCTION ${s}.${f} TO ${RUNTIME};\n`;
  }
  for (const [table,expr] of Object.entries(predicate)) {
    sql+=`ALTER TABLE ${s}.${table} ENABLE ROW LEVEL SECURITY; DROP POLICY IF EXISTS clinxel_workspace_scope ON ${s}.${table}; CREATE POLICY clinxel_workspace_scope ON ${s}.${table} AS RESTRICTIVE FOR ALL TO ${RUNTIME} USING (${expr}) WITH CHECK (${expr});\n`;
  }
  // Database authorization for account changes: only an active server-verified administrator.
  // The API additionally requires the original bootstrap admin's immutable UUID.
  sql+=`
GRANT INSERT ON ${s}.users, ${s}.user_site_assignments TO ${RUNTIME};
GRANT UPDATE(status) ON ${s}.users TO ${RUNTIME};
DROP POLICY IF EXISTS clinxel_access_insert ON ${s}.users;
CREATE POLICY clinxel_access_insert ON ${s}.users FOR INSERT TO ${RUNTIME} WITH CHECK (${actor}='System Administrator' AND role<>'System Administrator');
DROP POLICY IF EXISTS clinxel_access_update ON ${s}.users;
CREATE POLICY clinxel_access_update ON ${s}.users FOR UPDATE TO ${RUNTIME} USING (${actor}='System Administrator' AND role<>'System Administrator') WITH CHECK (${actor}='System Administrator' AND role<>'System Administrator');
DROP POLICY IF EXISTS clinxel_access_assignment ON ${s}.user_site_assignments;
CREATE POLICY clinxel_access_assignment ON ${s}.user_site_assignments FOR INSERT TO ${RUNTIME} WITH CHECK (${actor}='System Administrator');
CREATE INDEX IF NOT EXISTS workspace_assignment_user_site_idx ON ${s}.user_site_assignments(user_id,site_id);
CREATE INDEX IF NOT EXISTS workspace_participant_site_idx ON ${s}.participants(site_id);
CREATE INDEX IF NOT EXISTS workspace_visits_participant_idx ON ${s}.visits(participant_record_id);
CREATE INDEX IF NOT EXISTS workspace_queries_participant_idx ON ${s}.queries(participant_record_id);
CREATE INDEX IF NOT EXISTS workspace_ecrf_participant_idx ON ${s}.ecrf_forms(participant_record_id);
`;
  return sql;
}
