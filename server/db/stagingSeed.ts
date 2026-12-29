import { getDb, withTransaction, databaseKind } from './connection.js';

// This is deliberately minimal; it does not copy the existing demo patient
// database, study sponsor information, hospital names or personal information.
export async function seedStagingConfiguration(): Promise<void> {
  if (databaseKind() !== 'postgres') throw new Error('Staging seed requires CLINXEL PostgreSQL.');
  await withTransaction(async () => {
    const db = getDb();
    const now = new Date().toISOString();
    const existing = await db.prepare('SELECT id FROM study_config LIMIT 1').get();
    if (existing) throw new Error('Staging seed refused: project already has a study configuration.');
    await db.prepare(`INSERT INTO study_config
      (id,study_id,protocol_version,protocol_date,study_title,ctri_number,sponsor,cro,study_design,country,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run('STAGING-CONFIG', 'CLINXEL-STAGING', 'TEST', now.slice(0,10),
      'Synthetic integration test only', 'TEST-ONLY', 'Synthetic sponsor', 'Synthetic CRO', 'Integration test', 'India', now);
    await db.prepare(`INSERT INTO users
      (id,username,full_name,email,role,organization,mfa_enabled,can_access_pii,permissions_json,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run('USR-01','staging-operator','Synthetic Test Operator',
      'operator@example.invalid','System Administrator','Test only',0,1,
      JSON.stringify(['create','edit','review','raise_query','respond_query','close_query','verify_sdv','sign','freeze']),now);
  });
}
