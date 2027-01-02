import {Router,Request} from 'express';
import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';
import {getDb,logAudit,CLINXEL_PROJECT_REF} from '../db/connection.js';
import {route} from '../middleware/route.js';
import {SITE_ROLES,ROLES} from '../middleware/workspace.js';
import {PROTOCOL_FORMS,protocolFormsForVisit,FOLLOWUP_SAFETY_DEFINITION,safeDefinition,Definition} from '../services/protocolForms.js';
import {requiredForms} from '../services/edcWorkflow.js';
import {validDate} from '../services/screeningWorkflow.js';

export const managementRouter=Router();
const ADMIN='System Administrator',PM='CRO Project Manager',SP='Sponsor',DM='Data Manager',QA='QA Officer',CRC='Clinical Research Coordinator',PI='Principal Investigator',CRA='Clinical Research Associate',FIN='Finance Officer',MM='Medical Monitor';
const central=[ADMIN,PM,DM,QA,SP];
const validationCases:Record<string,string>={
 CRC_LOGIN:'CRC actual-account login and assigned site',ROLE_ISOLATION:'Site/CRO authorization and denied cross-scope requests',BASELINE_EDC:'Baseline CRF entry and draft recovery',CONCURRENT_UPDATE:'Concurrent editing/version conflict',CRA_SDV:'CRA field verification and query lifecycle',PI_ATTEST:'PI test attestation and withdrawal',REPORTS:'Report reconciliation and masked export',BACKUP_RESTORE:'Authorized backup and segregated recovery rehearsal',MFA_SESSION:'Authenticator, password reset and session expiry',CRF_PROTOCOL:'Approved protocol to CRF traceability',LOCK_CLOSEOUT:'Study lock and close-out readiness'
};
const rules:Record<string,{create:string[];review:string[];site?:boolean}>={
 study:{create:[ADMIN],review:[SP]},amendment:{create:[PM],review:[SP]},
 crf:{create:[DM,PM],review:[QA,SP]},task:{create:[PM,CRA,PI,DM,QA],review:[PM,CRA,PI,DM,QA],site:true},
 milestone:{create:[PM,CRA],review:[PM,SP],site:true},training:{create:[PM,CRA,PI,CRC],review:[PI,QA,CRA,PM],site:true},
 regulatory:{create:[PM,CRC,CRA,PI],review:[QA,PM],site:true},etmf:{create:[PM,CRC,CRA,PI,QA],review:[QA,PM,CRA],site:true},
 budget:{create:[FIN,PM],review:[SP],site:true},invoice:{create:[FIN],review:[SP,PM],site:true},
 lock:{create:[DM],review:[QA,SP]},closeout:{create:[PM,DM],review:[SP]},
 optional:{create:[PM,DM],review:[QA]},
 validation:{create:[ADMIN,QA,PM,DM,CRC,PI,CRA],review:[SP],site:true},
};
const canReviewRole=(roles:string[],role:string)=>roles.includes(role)||(role===ADMIN&&roles.includes(SP));
const twoStage=(kind:string)=>['crf','lock'].includes(kind);
const canReviewStage=(kind:string,status:string,role:string)=>{
 const rule=rules[kind];if(!rule)return false;
 if(twoStage(kind))return status==='Submitted'?role===QA:status==='QA Reviewed'&&[SP,ADMIN].includes(role);
 return status==='Submitted'&&canReviewRole(rule.review,role);
};
const txt=(v:unknown,max=500)=>typeof v==='string'&&v.trim().length<=max?v.trim():'';
const hosted=()=>process.env.PMP_MODE==='edge-staging';
const parse=(v:unknown)=>JSON.parse(String(v||'{}'));
function visibleKind(k:string,role:string){return role===FIN?['budget','invoice','control'].includes(k):central.includes(role)||['task','milestone','training','regulatory','etmf','optional','crf','control','validation'].includes(k);}
function siteScope(req:Request,site:any,kind:string){
 const a=req.authUser!;
 if(site && !rules[kind]?.site)return false;
 if(a.role===FIN)return ['budget','invoice'].includes(kind)&&Boolean(site);
 
 if(SITE_ROLES.includes(a.role))return Boolean(site&&a.assignedSites.includes(site));
 return !site||central.includes(a.role);
}
function publicRecord(r:any,role:string,actor:string){
 const p=parse(r.payload_json), history=parse(r.history_json);
 if(p.fileBase64){delete p.fileBase64;p.hasFile=true;}
 // Sponsor receives operational metadata only, not site-source documents or clinical notes.
 if(role===SP&&r.kind==='etmf'){delete p.reference;delete p.description;delete p.sha256;delete p.fileName;delete p.versionReason;}
 const rule=rules[r.kind],assigned=p.assigneeRole===role;
 return {id:r.id,kind:r.kind,site_id:r.site_id,title:r.title,status:r.status,revision:r.revision,due_date:r.due_date,owner_id:r.owner_id,
 payload:p,history,document_family_id:r.document_family_id??null,document_previous_id:r.document_previous_id??null,document_sequence:r.document_sequence??null,document_expiry:r.document_expiry??null,created_at:r.created_at,updated_at:r.updated_at,
 canSubmit:(r.owner_id===actor||(r.kind==='task'&&assigned))&&['Draft','Returned'].includes(r.status),
 canReview:canReviewStage(r.kind,r.status,role)&&r.owner_id!==actor&&history.at(-1)?.actor!==actor};
}
export async function dynamicDefinitions(visitNo:string){
 const rows=await getDb().prepare("SELECT id,payload_json FROM management_records WHERE kind='crf' AND status='Approved'").all();
 const defs:Record<string,Definition>=protocolFormsForVisit(visitNo);
 for(const row of rows){const d=safeDefinition(parse(row.payload_json).definition);if(d)defs['CUSTOM_'+String(row.id).replaceAll('-','')]=d;}
 return Object.fromEntries(Object.entries(defs).filter(([,d])=>d.visits.includes(visitNo)));
}
async function readiness(){
 const row=await getDb().prepare(`SELECT
  (SELECT count(*) FROM participants WHERE participant_id IS NOT NULL) AS "enrolled",
  (SELECT count(*) FROM participants WHERE status NOT IN ('Screen Failure','Study Completed','Consent Withdrawn','Investigator-Directed Exit','Lost to Follow-up','Deceased')) AS "unresolvedParticipants",
  (SELECT count(*) FROM protocol_deviations WHERE status NOT IN ('Closed','Resolved','Cancelled')) AS "unresolvedDeviations",
  (SELECT count(*) FROM visits WHERE visit_status NOT IN ('Completed','Missed')) AS "unresolvedVisits",
  (SELECT count(*) FROM visits WHERE visit_status='Completed' AND pi_signature_status<>'Signed') AS "unsignedVisits",
  (SELECT count(*) FROM visits WHERE visit_status='Completed' AND sdv_status<>'Verified') AS "unverifiedVisits",
  (SELECT count(*) FROM queries WHERE status NOT IN ('Closed','Cancelled')) AS "openQueries",
  (SELECT count(*) FROM ecrf_forms WHERE status='Draft') AS "draftForms",
  (SELECT count(*) FROM adverse_events WHERE safety_review_status LIKE 'Pending%') AS "pendingSafety",
  (SELECT count(*) FROM visits WHERE retrospective_outcome_pending=1) AS "pendingRetrospective"
 `).get();
 return Object.fromEntries(Object.entries(row||{}).map(([k,v])=>[k,Number(v)])) as Record<string,number>;
}
const ready=(r:Awaited<ReturnType<typeof readiness>>)=>r.enrolled>0&&Object.entries(r).every(([k,v])=>k==='enrolled'||v===0);
managementRouter.get('/management',route(async(req,res)=>{
 if(!hosted())return res.status(403).json({error:'Hosted test workspace only.'});
 const a=req.authUser!,db=getDb();
 const records=(await db.prepare("SELECT id,kind,site_id,title,owner_id,status,revision,due_date,created_at,updated_at,history_json,document_family_id,document_previous_id,document_sequence,document_expiry::text AS document_expiry,    CASE WHEN kind='etmf' THEN ((payload_json::jsonb - 'fileBase64') || jsonb_build_object('hasFile',jsonb_exists(payload_json::jsonb,'fileBase64')))::text ELSE payload_json END AS payload_json    FROM management_records ORDER BY created_at DESC").all()).filter(r=>visibleKind(String(r.kind),a.role));
 // Restrict draft CRF visibility to central roles; sponsor does not receive uploaded file contents.
 const rows=records.filter(r=>r.kind!=='control').map(r=>publicRecord(r,a.role,a.id));
 const hasSuccessor=new Set(rows.map(r=>r.document_previous_id).filter(Boolean));
 for(const r of rows){if(r.document_family_id&&hasSuccessor.has(r.id))r.canSubmit=false;}
 const siteList=await db.prepare('SELECT id,site_code,hospital_name FROM sites ORDER BY site_code').all();
 const study=await db.prepare('SELECT study_id,study_title,protocol_version,protocol_date,study_design,planned_enrolment,followup_duration_months,ctri_number,sponsor,cro FROM study_config LIMIT 1').get();
 res.json({userRole:a.role,records:rows,sites:siteList,study,control:records.find(r=>r.id==='study-control')?.status||'Open',
  rules:Object.fromEntries(Object.entries(rules).filter(([k])=>visibleKind(k,a.role)).map(([k,v])=>[k,{create:v.create.includes(a.role)&&(![PM,DM,QA,FIN].includes(a.role)||Boolean(a.cro_id)),review:canReviewRole(v.review,a.role),site:!!v.site}])),
  protocolForms: a.role===FIN?{}:{...PROTOCOL_FORMS,PMP_SAFETY_REVIEW_V2:{...PROTOCOL_FORMS.PMP_SAFETY_REVIEW_V2,visits:['V0']},PMP_SAFETY_REVIEW_V2_FOLLOWUP:FOLLOWUP_SAFETY_DEFINITION},validationCases:a.role===FIN?{}:validationCases,
  readiness:[SP,ADMIN].includes(a.role)?await readiness():null});
}));
managementRouter.post('/management',route(async(req,res)=>{
 if(!hosted())return res.status(403).json({error:'Hosted test workspace only.'});
 const a=req.authUser!,b=req.body||{},kind=txt(b.kind,30),rule=rules[kind];
 if(!rule?.create.includes(a.role))return res.status(403).json({error:'Your role cannot create this record.'});
 const title=txt(b.title,120),site=txt(b.site_id,100)||null,due=txt(b.due_date,10)||null,p=b.payload||{};
 if(!title||(!['System Administrator','Sponsor'].includes(a.role)&&!a.cro_id&&!SITE_ROLES.includes(a.role))||!siteScope(req,site,kind)||(due&&!validDate(due))||typeof p!=='object'||Array.isArray(p))return res.status(400).json({error:'Enter a valid title, site and due date.'});
 if(rule.site&&!site&&['task','milestone','training','regulatory','etmf','budget','invoice'].includes(kind))return res.status(400).json({error:'Select a permitted site for this operational record.'});
 if(site&&!await getDb().prepare('SELECT id FROM sites WHERE id=?').get(site))return res.status(404).json({error:'Site not found.'});
 const out:Record<string,unknown>={description:txt(p.description,2000),reference:txt(p.reference,200)};
 const id=crypto.randomUUID();let family:string|null=null,previous:string|null=null,sequence:number|null=null,expiry:string|null=null;
 if(kind==='study'){
   if(!txt(p.studyCode,80)||!txt(p.design,100)||!txt(p.sponsor,120)||!txt(p.protocolVersion,40)||!Number.isInteger(Number(p.target))||Number(p.target)<1||Number(p.target)>100000||!Number.isInteger(Number(p.followupMonths))||Number(p.followupMonths)<1||Number(p.followupMonths)>120)return res.status(400).json({error:'Complete study code, design, sponsor, protocol version, target and follow-up months.'});
   const codes=await getDb().prepare("SELECT payload_json FROM management_records WHERE kind='study'").all();
   const studyCode=txt(p.studyCode,80);
   if(await getDb().prepare('SELECT study_id FROM study_config WHERE lower(study_id)=lower(?)').get(studyCode)||codes.some(r=>String(parse(r.payload_json).studyCode).toLowerCase()===studyCode.toLowerCase()))return res.status(409).json({error:'Study code already exists.'});
   Object.assign(out,{studyCode:txt(p.studyCode,80),design:txt(p.design,100),sponsor:txt(p.sponsor,120),protocolVersion:txt(p.protocolVersion,40),target:Number(p.target),followupMonths:Number(p.followupMonths)});
 }else if(kind==='amendment'){
   if(!txt(p.protocolVersion,40)||!validDate(p.effectiveDate)||!out.description||!out.reference)return res.status(400).json({error:'Version, proposed effective date, approval reference and change summary required.'});
   Object.assign(out,{protocolVersion:txt(p.protocolVersion,40),effectiveDate:p.effectiveDate});
 }else if(kind==='crf'){
   const def=safeDefinition(p.definition);if(!def)return res.status(400).json({error:'Provide a valid CRF title, protocol reference, visit selection and unique fields.'});out.definition=def;
 }else if(kind==='task'||kind==='milestone'){
   if(!due||!ROLES.includes(p.assigneeRole)||!out.description)return res.status(400).json({error:'Owner role, due date and deliverable required.'});
   Object.assign(out,{assigneeRole:p.assigneeRole,priority:['Low','Normal','High'].includes(p.priority)?p.priority:'Normal'});
 }else if(['training','regulatory'].includes(kind)){
   if(!site||!out.reference||!out.description||!due)return res.status(400).json({error:'Site, evidence reference, scope and expiry/review date required.'});
 }else if(kind==='etmf'){
   if(!out.reference||!txt(p.category,60))return res.status(400).json({error:'Document reference and category required.'});
   const control=await getDb().prepare("SELECT status FROM management_records WHERE id='study-control'").get();
   if(control?.status==='Closed')return res.status(423).json({error:'Study is closed.'});
   if(p.expiryDate!=null&&p.expiryDate!==''&&(typeof p.expiryDate!=='string'||!validDate(p.expiryDate)))return res.status(400).json({error:'Use a valid document expiry date or leave unknown.'});
   expiry=p.expiryDate||null;family=id;sequence=1;
   Object.assign(out,{category:txt(p.category,60),version:txt(p.version,30)||'1.0'});
   if(p.previousDocumentId!=null&&p.previousDocumentId!==''){
     if(!txt(p.previousDocumentId,100)||!txt(p.version,30)||!txt(p.versionReason,500)||!p.fileBase64)return res.status(400).json({error:'A new version requires a predecessor, new version label, reason and synthetic PDF.'});
     const predecessor=await getDb().prepare("SELECT * FROM management_records WHERE id=? AND kind='etmf' FOR UPDATE").get(p.previousDocumentId);
     if(!predecessor||!predecessor.document_family_id||predecessor.site_id!==site)return res.status(404).json({error:'Linked document not available at this site.'});
     const pp=parse(predecessor.payload_json);
     if(!['Approved','Returned'].includes(String(predecessor.status))||title!==predecessor.title||out.category!==pp.category||out.version===pp.version||await getDb().prepare('SELECT id FROM management_records WHERE document_previous_id=?').get(predecessor.id))return res.status(409).json({error:'Choose the latest reviewed version at this site with the same title/category and a different version label.'});
     family=String(predecessor.document_family_id);previous=String(predecessor.id);sequence=Number(predecessor.document_sequence)+1;
     // Do not recycle a version label earlier in the same explicit family.
     const existing=await getDb().prepare("SELECT payload_json::jsonb->>'version' AS label FROM management_records WHERE document_family_id=?").all(family);
     if(existing.some(r=>r.label===out.version))return res.status(409).json({error:'This version label already exists in the document family.'});
     out.versionReason=txt(p.versionReason,500);
   }
   if(p.fileBase64){
     if(typeof p.fileBase64!=='string'||p.fileBase64.length>280000||!/^[A-Za-z0-9+/]+={0,2}$/.test(p.fileBase64)||!txt(p.fileName,120)?.toLowerCase().endsWith('.pdf'))return res.status(400).json({error:'Attach only a synthetic PDF up to 200 KB.'});
     const file=Buffer.from(p.fileBase64,'base64');if(file.length>200000||file.subarray(0,5).toString()!=='%PDF-')return res.status(400).json({error:'Invalid PDF attachment.'});
     Object.assign(out,{fileBase64:file.toString('base64'),fileName:txt(p.fileName,120).replace(/[^a-zA-Z0-9_. -]/g,'_'),sha256:crypto.createHash('sha256').update(file).digest('hex')});
   }
 }else if(['budget','invoice'].includes(kind)){
   const amount=Number(p.amount);if(!Number.isFinite(amount)||amount<=0||amount>1e9||Math.abs(amount*100-Math.round(amount*100))>0.0001||!out.reference)return res.status(400).json({error:'Unique budget/invoice reference and positive INR amount (two decimals) required.'});
   const previous=await getDb().prepare('SELECT payload_json FROM management_records WHERE kind=?').all(kind);
   if(previous.some(x=>parse(x.payload_json).reference===out.reference))return res.status(409).json({error:'This financial reference already exists.'});
   Object.assign(out,{amountPaise:Math.round(amount*100),currency:'INR'});
 }else if(kind==='lock'){
   if(!['Lock','Unlock'].includes(p.action)||!out.description)return res.status(400).json({error:'Choose lock or exceptional unlock and record reason.'});out.action=p.action;
 }else if(kind==='closeout'){
   if(!out.description||!out.reference)return res.status(400).json({error:'Archive/close-out reference and rationale required.'});
 }else if(kind==='validation'){
   if(!Object.hasOwn(validationCases,String(p.testCase))||!['Pass','Fail','Blocked'].includes(p.result)||!txt(p.expected,1500)||!txt(p.actual,1500)||!out.reference)return res.status(400).json({error:'Select the test case, expected and actual results, outcome and evidence reference.'});
   Object.assign(out,{testCase:p.testCase,result:p.result,expected:txt(p.expected,1500),actual:txt(p.actual,1500),executedAt:new Date().toISOString(),executedBy:a.id});
 }else if(kind==='optional'){
   if(!['ePRO','Imaging','IWRS','Drug accountability'].includes(p.module)||!out.description)return res.status(400).json({error:'Select optional module and justify applicability.'});out.module=p.module;
 }
 const now=new Date().toISOString();
 const history=[{action:'Created',actor:a.id,role:a.role,at:now,reason:'Draft created'}];
 await getDb().prepare('INSERT INTO management_records(id,kind,site_id,title,owner_id,status,payload_json,history_json,due_date,created_at,updated_at,cro_id,document_family_id,document_previous_id,document_sequence,document_expiry) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,kind,site,title,a.id,'Draft',JSON.stringify(out),JSON.stringify(history),due,now,now,a.cro_id||null,family,previous,sequence,expiry);
 res.status(201).json({id});
}));
managementRouter.post('/management/:id/transition',route(async(req,res)=>{
 const a=req.authUser!,db=getDb(),r=await db.prepare('SELECT * FROM management_records WHERE id=? FOR UPDATE').get(req.params.id),b=req.body||{};
 if(!r||r.kind==='control')return res.status(404).json({error:'Record not found.'});
 const kind=String(r.kind),rule=rules[kind],p=parse(r.payload_json),history=parse(r.history_json),actor=a.id;
 if(!rule||!visibleKind(kind,a.role)||!siteScope(req,r.site_id,kind))return res.status(403).json({error:'Not authorized.'});
 if(b.revision!==r.revision)return res.status(409).json({error:'Record changed. Refresh and review latest revision.'});
 if(kind==='etmf'&&r.document_family_id){
   const control=await db.prepare("SELECT status FROM management_records WHERE id='study-control'").get();
   if(control?.status==='Closed')return res.status(423).json({error:'Study is closed.'});
   if(await db.prepare('SELECT id FROM management_records WHERE document_previous_id=?').get(r.id))return res.status(409).json({error:'Earlier document version retained; review the latest version.'});
 }
 const action=txt(b.action,20),reason=txt(b.reason,1000);
 if(!reason)return res.status(400).json({error:'Enter an action reason / evidence.'});
 let next:string;
 if(action==='Submit'&&['Draft','Returned'].includes(String(r.status))&&(r.owner_id===actor||(kind==='task'&&p.assigneeRole===a.role)))next='Submitted';
 else if(['Approve','Return'].includes(action)&&canReviewStage(kind,String(r.status),a.role)&&r.owner_id!==actor&&history.at(-1)?.actor!==actor)next=action==='Return'?'Returned':twoStage(kind)&&r.status==='Submitted'?'QA Reviewed':'Approved';
 else return res.status(403).json({error:'Only the designated independent reviewer can review a submitted record.'});
 if(next==='Approved'&&kind==='validation'&&p.result!=='Pass')return res.status(409).json({error:'Failed or blocked tests cannot be accepted as passing. Return for remediation and record a new execution.'});
 if(next==='Approved'&&['lock','closeout'].includes(kind)){
   const control=await db.prepare("SELECT status FROM management_records WHERE id='study-control'").get();
   let state=String(control?.status);
   if(kind==='lock'&&p.action==='Lock'){
     if(state!=='Open'||!ready(await readiness()))return res.status(409).json({error:'Lock blocked: study must be open with enrolled subjects and all readiness checks cleared.'});state='Locked';
   }else if(kind==='lock'&&p.action==='Unlock'){
     if(state!=='Locked')return res.status(409).json({error:'Only locked, non-closed studies can be unlocked.'});state='Open';
   }else{
     if(state!=='Locked'||!ready(await readiness()))return res.status(409).json({error:'Close-out requires database lock and readiness clearance.'});state='Closed';
   }
   await db.prepare("UPDATE management_records SET status=?,revision=revision+1,updated_at=? WHERE id='study-control'").run(state,new Date().toISOString());
 }
 const now=new Date().toISOString();history.push({action,actor,role:a.role,at:now,reason});
 await db.prepare('UPDATE management_records SET status=?,history_json=?,revision=revision+1,updated_at=? WHERE id=?').run(next,JSON.stringify(history),now,r.id);
 res.json({status:next});
}));
managementRouter.get('/management/records/:id/file',route(async(req,res)=>{
 const a=req.authUser!,r=await getDb().prepare("SELECT * FROM management_records WHERE id=? AND kind='etmf'").get(req.params.id);
 if(!r||![ADMIN,PM,QA,CRA,PI,CRC].includes(a.role))return res.status(404).json({error:'Document not available.'});
 const p=parse(r.payload_json);if(!p.fileBase64)return res.status(404).json({error:'No attached file.'});
 res.json({fileName:p.fileName,base64:p.fileBase64,sha256:p.sha256});
}));
managementRouter.post('/pi-sign/:visitId',route(async(req,res)=>{
 const a=req.authUser!,b=req.body||{},db=getDb();
 if(a.role!==PI||!hosted())return res.status(403).json({error:'Assigned PI required.'});
 const visit=await db.prepare('SELECT * FROM visits WHERE id=? FOR UPDATE').get(req.params.visitId);
 if(!visit)return res.status(404).json({error:'Visit not found.'});
 if(visit.pi_signature_status==='Signed'||visit.freeze_status==='Frozen'||visit.lock_status==='Locked'||visit.version!==b.expectedVersion||b.confirm!==true||typeof b.password!=='string'||!b.password||b.password.length>512)return res.status(409).json({error:'Review the latest completed, unsigned and unlocked visit; confirm attestation and password.'});
 const forms=await db.prepare('SELECT id,form_code,data_json,version,status,completion_pct FROM ecrf_forms WHERE visit_id=? ORDER BY form_code').all(visit.id);
 const incomplete=[...new Set([...requiredForms(String(visit.visit_number),String(visit.visit_mode)).filter(code=>!forms.some(f=>f.form_code===code&&f.status==='Submitted'&&Number(f.completion_pct)===100)),...forms.filter(f=>f.status!=='Submitted'||Number(f.completion_pct)!==100).map(f=>String(f.form_code))])];
 const openQueries=await db.prepare("SELECT id,field_name,status FROM queries WHERE visit_id=? AND status NOT IN ('Closed','Cancelled')").all(visit.id);
 if(incomplete.length||openQueries.length)return res.status(409).json({error:[incomplete.length?'Submit all incomplete forms ('+incomplete.length+').':'',openQueries.length?'Resolve '+openQueries.length+' outstanding query(s) through site response and CRA closure.':''].filter(Boolean).join(' '),incompleteForms:incomplete,openQueries});
 if(visit.visit_status!=='Completed')return res.status(409).json({error:'Visit is not marked completed. Submit the latest complete visit before attesting.'});
 const key=process.env.SUPABASE_ANON_KEY||process.env.CLINXEL_PUBLISHABLE_KEY;
 let verified=false;
 try{
 const response=await fetch('https://'+CLINXEL_PROJECT_REF+'.supabase.co/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:key||'','Content-Type':'application/json'},body:JSON.stringify({email:a.email,password:b.password}),signal:AbortSignal.timeout(10000),redirect:'error'});
 if(response.ok){const data=await response.json();verified=data.user?.id===a.id;}
 }catch{}
 if(!verified)return res.status(403).json({error:'Password confirmation failed. No signature recorded.'});
 const id='SIG-'+crypto.randomUUID(),now=new Date().toISOString(),hash=crypto.createHash('sha256').update(JSON.stringify({visit:visit.id,version:visit.version,forms})).digest('hex'),meaning='TEST ONLY: PI attests review of the complete saved visit EDC snapshot.';
 await db.prepare("INSERT INTO electronic_signatures(id,participant_record_id,visit_id,form_code,signer_id,signer_name,signer_role,signature_meaning,signed_at,record_version,snapshot_hash) VALUES (?,?,?,'ALL_VISIT_FORMS',?,?,?,?,?,?,?)").run(id,visit.participant_record_id,visit.id,a.id,a.full_name,a.role,meaning,now,visit.version,hash);
 await db.prepare("UPDATE ecrf_forms SET status='Signed',pi_signed_by=?,pi_signed_at=? WHERE visit_id=?").run(a.full_name,now,visit.id);
 await db.prepare("UPDATE visits SET pi_signature_status='Signed',version=version+1,updated_at=? WHERE id=?").run(now,visit.id);
 await logAudit({userId:a.id,userName:a.full_name,userRole:a.role,action:'PI_TEST_ATTESTATION',entityType:'visit',entityId:String(visit.id),participantId:String(visit.participant_record_id),visitId:String(visit.id),newValue:hash,reason:meaning,recordVersion:Number(visit.version)});
 res.json({id,hash});
}));

// Only assigned PI can withdraw a test attestation, retaining the old signature and audit history.
managementRouter.post('/pi-reopen/:visitId',route(async(req,res)=>{
 const a=req.authUser!,b=req.body||{},db=getDb(),reason=txt(b.reason,500);
 if(a.role!==PI||!hosted())return res.status(403).json({error:'Assigned PI required.'});
 const visit=await db.prepare('SELECT * FROM visits WHERE id=? FOR UPDATE').get(req.params.visitId);
 if(!visit)return res.status(404).json({error:'Visit not found.'});
 if(visit.pi_signature_status!=='Signed'||visit.version!==b.expectedVersion||visit.freeze_status==='Frozen'||visit.lock_status==='Locked'||!reason||b.confirm!==true||typeof b.password!=='string'||!b.password||b.password.length>512)return res.status(409).json({error:'Enter a reason and password for the current signed, unlocked visit.'});
 const key=process.env.SUPABASE_ANON_KEY||process.env.CLINXEL_PUBLISHABLE_KEY;
 const proof=await fetch('https://'+CLINXEL_PROJECT_REF+'.supabase.co/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:key||'','Content-Type':'application/json'},body:JSON.stringify({email:a.email,password:b.password}),signal:AbortSignal.timeout(10000),redirect:'error'});
 if(!proof.ok||(await proof.json()).user?.id!==a.id)return res.status(403).json({error:'Password verification failed.'});
 const now=new Date().toISOString();
 await db.prepare("UPDATE electronic_signatures SET is_valid=0,invalidated_reason=? WHERE visit_id=? AND is_valid=1").run(reason,visit.id);
 await db.prepare("UPDATE ecrf_forms SET status='Submitted',pi_signed_by=NULL,pi_signed_at=NULL,sdv_status='Re-verification required',field_sdv_json='{}' WHERE visit_id=? AND status='Signed'").run(visit.id);
 await db.prepare("UPDATE visits SET pi_signature_status='Pending',sdv_status='Re-verification required',version=version+1,updated_at=? WHERE id=?").run(now,visit.id);
 await logAudit({userId:a.id,userName:a.full_name,userRole:a.role,action:'PI_TEST_ATTESTATION_WITHDRAWN',entityType:'visit',entityId:String(visit.id),participantId:String(visit.participant_record_id),visitId:String(visit.id),previousValue:'Signed',newValue:'Pending',reason,recordVersion:Number(visit.version)});
 res.json({ok:true});
}));
