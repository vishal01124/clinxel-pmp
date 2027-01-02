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
-- Explicit lineage for new site-level eTMF filings; existing rows remain unlinked.
ALTER TABLE ${s}.management_records ADD COLUMN IF NOT EXISTS document_family_id text;
ALTER TABLE ${s}.management_records ADD COLUMN IF NOT EXISTS document_previous_id text REFERENCES ${s}.management_records(id);
ALTER TABLE ${s}.management_records ADD COLUMN IF NOT EXISTS document_sequence integer;
ALTER TABLE ${s}.management_records ADD COLUMN IF NOT EXISTS document_expiry date;
ALTER TABLE ${s}.management_records DROP CONSTRAINT IF EXISTS mgmt_etmf_lineage_check;
ALTER TABLE ${s}.management_records ADD CONSTRAINT mgmt_etmf_lineage_check CHECK (
 (document_family_id IS NULL AND document_previous_id IS NULL AND document_sequence IS NULL AND document_expiry IS NULL)
 OR (kind='etmf' AND site_id IS NOT NULL AND document_family_id IS NOT NULL AND document_sequence IS NOT NULL AND
 ((document_sequence=1 AND document_family_id=id AND document_previous_id IS NULL)
 OR (document_sequence>1 AND document_family_id<>id AND document_previous_id IS NOT NULL AND document_previous_id<>id))));
CREATE UNIQUE INDEX IF NOT EXISTS mgmt_etmf_family_sequence ON ${s}.management_records(document_family_id,document_sequence) WHERE document_family_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS mgmt_etmf_version_label ON ${s}.management_records(document_family_id,(payload_json::jsonb->>'version')) WHERE document_family_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS mgmt_etmf_one_successor ON ${s}.management_records(document_previous_id) WHERE document_previous_id IS NOT NULL;
CREATE OR REPLACE FUNCTION ${s}.guard_etmf_lineage() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path TO pg_catalog, clinxel_pmp AS $$
DECLARE prior clinxel_pmp.management_records%ROWTYPE;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF OLD.document_family_id IS NULL AND NEW.document_family_id IS NOT NULL THEN RAISE EXCEPTION 'Legacy documents cannot be silently linked'; END IF;
  IF OLD.document_family_id IS NOT NULL AND
   (NEW.id IS DISTINCT FROM OLD.id OR NEW.due_date IS DISTINCT FROM OLD.due_date OR NEW.cro_id IS DISTINCT FROM OLD.cro_id OR NEW.document_family_id IS DISTINCT FROM OLD.document_family_id OR NEW.document_previous_id IS DISTINCT FROM OLD.document_previous_id OR NEW.document_sequence IS DISTINCT FROM OLD.document_sequence OR NEW.document_expiry IS DISTINCT FROM OLD.document_expiry OR NEW.kind IS DISTINCT FROM OLD.kind OR NEW.site_id IS DISTINCT FROM OLD.site_id OR NEW.title IS DISTINCT FROM OLD.title OR NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.payload_json IS DISTINCT FROM OLD.payload_json OR NEW.created_at IS DISTINCT FROM OLD.created_at)
   THEN RAISE EXCEPTION 'Filed document metadata and content are immutable'; END IF;
  IF OLD.document_family_id IS NOT NULL AND NEW.status=OLD.status AND
   (NEW.history_json IS DISTINCT FROM OLD.history_json OR NEW.revision IS DISTINCT FROM OLD.revision OR NEW.updated_at IS DISTINCT FROM OLD.updated_at) THEN RAISE EXCEPTION 'Document review history cannot be rewritten'; END IF;
  IF OLD.document_family_id IS NOT NULL AND NEW.status IS DISTINCT FROM OLD.status THEN
   IF NEW.revision<>OLD.revision+1 OR jsonb_array_length(NEW.history_json::jsonb)<>jsonb_array_length(OLD.history_json::jsonb)+1 OR (NEW.history_json::jsonb - (jsonb_array_length(NEW.history_json::jsonb)-1))<>OLD.history_json::jsonb THEN RAISE EXCEPTION 'An appended transition and revision are required'; END IF;
   IF NOT ((OLD.status IN ('Draft','Returned') AND NEW.status='Submitted' AND OLD.owner_id=current_setting('clinxel.actor_id',true) AND NOT EXISTS(SELECT 1 FROM clinxel_pmp.management_records c WHERE c.document_previous_id=OLD.id)) OR
    (OLD.status='Submitted' AND NEW.status IN ('Approved','Returned') AND OLD.owner_id<>current_setting('clinxel.actor_id',true) AND clinxel_pmp.clinxel_actor_role() IN ('QA Officer','CRO Project Manager','Clinical Research Associate'))) THEN RAISE EXCEPTION 'Independent authorized document review required'; END IF;
  END IF;
  RETURN NEW;
 END IF;
 IF NEW.document_family_id IS NOT NULL THEN
  IF NEW.status<>'Draft' THEN RAISE EXCEPTION 'New document versions start as draft'; END IF;
  IF NEW.document_previous_id IS NOT NULL THEN
   SELECT * INTO prior FROM clinxel_pmp.management_records WHERE id=NEW.document_previous_id FOR UPDATE;
   IF NOT FOUND OR prior.kind<>'etmf' OR prior.document_family_id IS DISTINCT FROM NEW.document_family_id OR prior.site_id IS DISTINCT FROM NEW.site_id OR prior.document_sequence+1<>NEW.document_sequence OR prior.status NOT IN ('Approved','Returned') OR prior.title IS DISTINCT FROM NEW.title OR (prior.payload_json::jsonb->>'category') IS DISTINCT FROM (NEW.payload_json::jsonb->>'category') THEN RAISE EXCEPTION 'Document predecessor is not a compatible reviewed record'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION ${s}.guard_etmf_lineage() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ${s}.guard_etmf_lineage() TO ${runtime};
DROP TRIGGER IF EXISTS mgmt_etmf_guard ON ${s}.management_records;
CREATE TRIGGER mgmt_etmf_guard BEFORE INSERT OR UPDATE ON ${s}.management_records FOR EACH ROW EXECUTE FUNCTION ${s}.guard_etmf_lineage();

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
CREATE OR REPLACE FUNCTION ${s}.clinxel_management_version() RETURNS integer LANGUAGE sql STABLE SET search_path TO pg_catalog AS $$ SELECT 4 $$;
REVOKE ALL ON FUNCTION ${s}.clinxel_management_version() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ${s}.clinxel_management_version() TO ${runtime};
`;
}
