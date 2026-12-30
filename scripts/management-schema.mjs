// Additive migration restricted to the existing CLINXEL schema.
export function buildManagementSql({test=false}={}){
const s='clinxel_pmp', role=s+'.clinxel_actor_role()', runtime='clinxel_edge_runtime';
const central="('System Administrator','Sponsor','CRO Project Manager','Data Manager','QA Officer')";
const visible=`(${role} IS NOT NULL AND (kind='control' OR (kind='crf' AND status='Approved' AND ${role} IN ('Clinical Research Coordinator','Clinical Research Associate','Principal Investigator','Medical Monitor','Data Manager')) OR (${role}='Finance Officer' AND kind IN ('budget','invoice')) OR (${role} IN ${central} AND (kind NOT IN ('budget','invoice') OR ${role} IN ('Sponsor','CRO Project Manager','System Administrator','QA Officer'))) OR (site_id IS NOT NULL AND ${s}.clinxel_scope_site(site_id) AND kind IN ('task','milestone','training','regulatory','etmf','optional','validation'))))`;
return `
CREATE TABLE IF NOT EXISTS ${s}.management_records (
 id text PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('control','study','amendment','crf','task','milestone','training','regulatory','etmf','budget','invoice','lock','closeout','optional','validation')),
 site_id text REFERENCES ${s}.sites(id), title text NOT NULL, owner_id text NOT NULL,
 status text NOT NULL CHECK(status IN ('Draft','Submitted','QA Reviewed','Approved','Returned','Locked','Closed','Open')),
 payload_json text NOT NULL DEFAULT '{}', history_json text NOT NULL DEFAULT '[]', revision integer NOT NULL DEFAULT 1,
 due_date text, created_at text NOT NULL, updated_at text NOT NULL
);
INSERT INTO ${s}.management_records(id,kind,title,owner_id,status,created_at,updated_at) VALUES ('study-control','control','Study data control','system','Open',CURRENT_TIMESTAMP::text,CURRENT_TIMESTAMP::text) ON CONFLICT(id) DO NOTHING;
ALTER TABLE ${s}.management_records DROP CONSTRAINT IF EXISTS management_records_kind_check;
ALTER TABLE ${s}.management_records ADD CONSTRAINT management_records_kind_check CHECK (kind IN ('control','study','amendment','crf','task','milestone','training','regulatory','etmf','budget','invoice','lock','closeout','optional','validation'));
ALTER TABLE ${s}.management_records DROP CONSTRAINT IF EXISTS management_records_status_check;
ALTER TABLE ${s}.management_records ADD CONSTRAINT management_records_status_check CHECK (status IN ('Draft','Submitted','QA Reviewed','Approved','Returned','Locked','Closed','Open'));
CREATE INDEX IF NOT EXISTS mgmt_kind_site_idx ON ${s}.management_records(kind,site_id,status);
ALTER TABLE ${s}.management_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ${s}.management_records FROM PUBLIC${test?'':', anon, authenticated'};
GRANT SELECT, INSERT, UPDATE ON ${s}.management_records TO ${runtime};
DROP POLICY IF EXISTS mgmt_select ON ${s}.management_records;
CREATE POLICY mgmt_select ON ${s}.management_records FOR SELECT TO ${runtime} USING (${visible});
DROP POLICY IF EXISTS mgmt_insert ON ${s}.management_records;
CREATE POLICY mgmt_insert ON ${s}.management_records FOR INSERT TO ${runtime} WITH CHECK (kind<>'control' AND owner_id=current_setting('clinxel.actor_id',true) AND ${visible});
DROP POLICY IF EXISTS mgmt_update ON ${s}.management_records;
CREATE POLICY mgmt_update ON ${s}.management_records FOR UPDATE TO ${runtime} USING (${visible}) WITH CHECK (${visible});
GRANT INSERT ON ${s}.electronic_signatures TO ${runtime};
DROP POLICY IF EXISTS mgmt_pi_signature ON ${s}.electronic_signatures;
CREATE POLICY mgmt_pi_signature ON ${s}.electronic_signatures FOR INSERT TO ${runtime} WITH CHECK (${role}='Principal Investigator' AND signer_id=current_setting('clinxel.actor_id',true) AND ${s}.clinxel_scope_visit(visit_id));
CREATE OR REPLACE FUNCTION ${s}.clinxel_management_version() RETURNS integer LANGUAGE sql STABLE SET search_path TO pg_catalog AS $$ SELECT 3 $$;
REVOKE ALL ON FUNCTION ${s}.clinxel_management_version() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ${s}.clinxel_management_version() TO ${runtime};
`;
}
