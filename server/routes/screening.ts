import {Router,Request} from 'express';
import crypto from 'node:crypto';
import {getDb,logAudit} from '../db/connection.js';
import {route} from '../middleware/route.js';
import {requirePermission} from '../middleware/auth.js';
import {generateVisitSchedule} from '../services/visitScheduler.js';
import {allowedSite,normalizeChecklist,checklistMet,unknownCriteria,failedCriteria,validEligibilityApproval,eligibilityMode,consentVersionAllowed,currentDate,validDate,ELIGIBILITY_CRITERIA} from '../services/screeningWorkflow.js';

export const screeningRouter=Router();
const hosted=()=>process.env.PMP_MODE==='edge-staging';
const rowLock=()=>hosted()?' FOR UPDATE':'';
async function subject(req:Request){
  return getDb().prepare('SELECT * FROM participants WHERE id=?'+rowLock()).get(String(req.params.id));
}
async function latestConsent(id:string){
  return getDb().prepare('SELECT * FROM consent_records WHERE participant_record_id=? ORDER BY created_at DESC, id DESC LIMIT 1').get(id);
}
async function eligibility(id:string){
  return getDb().prepare('SELECT * FROM eligibility_assessments WHERE participant_record_id=? ORDER BY updated_at DESC LIMIT 1').get(id);
}
function editable(p:Record<string,unknown>){
  return !p.participant_id&&p.status==='Screened';
}
function consentOkay(c:Record<string,unknown>|undefined,site:Record<string,unknown>|undefined){
  return Boolean(c&&site&&['Pending PI Review','Verified'].includes(String(c.verification_status))&&Number(c.patient_signed)===1&&
    String(c.signed_document_ref||'').trim()&&!c.withdrawal_date&&c.ec_reference===site.ec_approval_number&&
    consentVersionAllowed(c.icf_version,site)&&validDate(String(c.consent_datetime).slice(0,10)));
}
function audit(req:Request,p:Record<string,unknown>,action:string,type:string,id:string,newValue:string,reason?:string,oldValue?:string){
  const a=req.authUser!;
  return logAudit({userId:a.id,userName:a.full_name,userRole:a.role,siteId:String(p.site_id),participantId:String(p.id),action,entityType:type,entityId:id,newValue,reason,previousValue:oldValue});
}
export async function returnProspectiveReview(req:Request,p:Record<string,unknown>,reason:string,returnConsent:boolean){
  const db=getDb(),now=new Date().toISOString(),e=await eligibility(String(p.id)),c=await latestConsent(String(p.id));
  if(e&&e.final_status!=='Returned'){
    await db.prepare("UPDATE eligibility_assessments SET final_status='Returned',confirmed_by=NULL,confirmed_at=NULL,screen_failure_reason=NULL,updated_at=? WHERE id=?").run(now,e.id);
    await audit(req,p,'RETURN_ELIGIBILITY_FOR_CORRECTION','eligibility',String(e.id),'Returned',reason,String(e.final_status));
  }
  if(returnConsent&&c&&['Pending PI Review','Verified'].includes(String(c.verification_status))){
    await db.prepare("UPDATE consent_records SET verification_status='Returned' WHERE id=?").run(c.id);
    await audit(req,p,'RETURN_CONSENT_FOR_CORRECTION','consent',String(c.id),'Returned',reason,String(c.verification_status));
  }
  await db.prepare("UPDATE participants SET status='Screened',provisional_reviewed_by=NULL,provisional_review_date=NULL,consent_date=CASE WHEN ?=1 THEN NULL ELSE consent_date END,updated_at=? WHERE id=?").run(returnConsent&&c&&['Pending PI Review','Verified'].includes(String(c.verification_status))?1:0,now,p.id);
}
screeningRouter.post('/participants/:id/consent/return',requirePermission('edit'),route(async(req,res)=>{
  if(!hosted()||!['Clinical Research Coordinator','Principal Investigator'].includes(req.authUser!.role)||req.authUser!.can_access_pii!==1)return res.status(403).json({error:'Assigned site staff with restricted identity access required.'});
  const p=await subject(req),reason=String(req.body?.reason||'').trim();
  if(!p)return res.status(404).json({error:'Participant not found.'});
  if(!reason||reason.length>500)return res.status(400).json({error:'Record a correction reason (max 500 characters).'});
  if(p.participant_id||!['Screened','Eligible'].includes(String(p.status))||String(req.body?.expectedUpdatedAt)!==String(p.updated_at))return res.status(409).json({error:'Only current pre-enrollment consent may be returned. Refresh if the record changed.'});
  const c=await latestConsent(String(p.id));
  if(!c||!['Pending PI Review','Verified'].includes(String(c.verification_status)))return res.status(409).json({error:'There is no submitted consent to return.'});
  await returnProspectiveReview(req,p,reason,true);
  res.json({status:'Returned'});
}));
screeningRouter.post('/participants/:id/consent',requirePermission('create'),route(async(req,res)=>{
  if(!hosted())return res.status(403).json({error:'Hosted staging workflow only.'});
  const db=getDb(),p=await subject(req);
  if(!p)return res.status(404).json({error:'Participant not found.'});
  if(!editable(p))return res.status(409).json({error:'Consent intake is available only for a screened subject before PI approval.'});
  const site=await db.prepare('SELECT * FROM sites WHERE id=?').get(p.site_id);
  if(!allowedSite(site))return res.status(409).json({error:'Site approval is inactive or expired.'});
  const b=req.body||{}, icf=String(b.icf_version||'').trim(),pis=String(b.pis_version||'').trim(), language=String(b.consent_language||'').trim();
  const date=String(b.consent_date||''), time=String(b.consent_time||''), person=String(b.person_obtaining_consent||'').trim(),ref=String(b.signed_document_ref||'').trim();
  const draft=b.status==='Draft';
  if((b.status!==undefined&&!['Draft','Submitted'].includes(b.status))||icf.length>60||pis.length>60||language.length>60||person.length>160||ref.length>200||
    (icf&&!consentVersionAllowed(icf,site))||(date&&(!validDate(date)||date>currentDate()))||(time&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))||
    (!draft&&(!icf||!pis||!language||!date||!time||!person||!ref||b.patient_signed!==true)))
    return res.status(400).json({error:'For submission, record approved ICF/PIS versions, date/time, language, consent taker, signed consent evidence and reference. Drafts may be incomplete.'});
  const approvedLanguages=String(site!.approved_languages||'').split(/[,;\n]/).map(s=>s.trim().toLowerCase()).filter(Boolean);
  if(language&&!approvedLanguages.includes(language.toLowerCase()))return res.status(400).json({error:'Consent language is not among the recorded approved site languages.'});
  const dt=date&&time?date+'T'+time+':00+05:30':date||'';
  if(date&&time&&Date.parse(dt)>Date.now())return res.status(400).json({error:'Consent date/time cannot be in the future.'});
  const prior=await latestConsent(String(p.id));
  if(prior?.verification_status==='Pending PI Review')return res.status(409).json({error:'Consent already awaits PI review. Ask the PI to return it for clarification before replacing it.'});
  const id=prior?.verification_status==='Draft'?String(prior.id):'CON-'+crypto.randomUUID(),now=new Date().toISOString(),state=draft?'Draft':'Pending PI Review';
  const values=[pis,icf,site!.ec_approval_number,language,dt,person,b.patient_signed===true?1:0,b.discussion_documented===true?1:0,b.questions_opportunity===true?1:0,b.risks_benefits_explained===true?1:0,ref,state];
  if(prior?.verification_status==='Draft')await db.prepare("UPDATE consent_records SET pis_version=?,icf_version=?,ec_reference=?,consent_language=?,consent_datetime=?,person_obtaining_consent=?,patient_signed=?,discussion_documented=?,questions_opportunity=?,risks_benefits_explained=?,signed_document_ref=?,verification_status=? WHERE id=?").run(...values,id);
  else await db.prepare("INSERT INTO consent_records (id,participant_record_id,pis_version,icf_version,ec_reference,consent_language,consent_datetime,person_obtaining_consent,patient_signed,discussion_documented,questions_opportunity,risks_benefits_explained,signed_document_ref,verification_status,consent_type,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'Paper',?)").run(id,p.id,...values,now);
  if(!draft)await db.prepare('UPDATE participants SET consent_date=?,updated_at=? WHERE id=?').run(date,now,p.id);
  await audit(req,p,draft?'SAVE_CONSENT_DRAFT':'RECORD_CONSENT_EVIDENCE','consent',id,state,undefined,prior?String(prior.verification_status):undefined);
  res.status(201).json({id,status:state});
}));
screeningRouter.post('/participants/:id/eligibility',requirePermission('record_eligibility'),route(async(req,res)=>{
  if(!hosted())return res.status(403).json({error:'Hosted staging workflow only.'});
  const db=getDb(),p=await subject(req);
  if(!p)return res.status(404).json({error:'Participant not found.'});
  const old=await eligibility(String(p.id)),mode=eligibilityMode(p,old);
  if(!mode)return res.status(409).json({error:'This eligibility record is finalized or not available for entry.'});
  if(old?.final_status==='Pending PI Confirmation')return res.status(409).json({error:'Checklist already awaits PI review. The PI must return it before editing.'});
  const b=req.body||{},notes=String(b.notes||'').trim(),provisional=Number(p.is_provisional)===1,responses=normalizeChecklist(b.responses);
  if(!responses||notes.length>2000||(provisional&&!notes))return res.status(400).json({error:'Use valid checklist responses. Unanswered electronic items may be left Unknown. Provisional pathways require supporting notes.'});
  if(mode==='Retrospective'&&!notes)return res.status(400).json({error:'Historical documentation requires the source evidence reference and reason for late entry.'});
  const data={protocol:'Clinexel-PMP-001 v2.0',documentationMode:mode,responses,notes};
  const value=JSON.stringify(data),now=new Date().toISOString();
  const preliminary=checklistMet(responses)?'Criteria recorded as met':failedCriteria(responses).length?'Requires PI assessment':'Electronic checklist incomplete';
  let id=String(old?.id||'ELG-'+crypto.randomUUID());
  if(old)await db.prepare("UPDATE eligibility_assessments SET criteria_json=?,preliminary_status=?,final_status='Pending PI Confirmation',screen_failure_reason=NULL,confirmed_by=NULL,confirmed_at=NULL,provisional_flag=?,provisional_notes=?,updated_at=? WHERE id=?").run(value,preliminary,provisional?1:0,notes,now,id);
  else await db.prepare("INSERT INTO eligibility_assessments (id,participant_record_id,criteria_json,preliminary_status,final_status,provisional_flag,provisional_notes,created_at,updated_at) VALUES (?,?,?,?,'Pending PI Confirmation',?,?,?,?)").run(id,p.id,value,preliminary,provisional?1:0,notes,now,now);
  await audit(req,p,mode==='Retrospective'?'SUBMIT_RETROSPECTIVE_ELIGIBILITY':'SUBMIT_ELIGIBILITY','eligibility',id,value,mode==='Retrospective'?'Late documentation; existing enrollment unchanged':'Submitted for PI assessment',old?String(old.criteria_json):undefined);
  res.json({id,status:'Saved',missingItems:unknownCriteria(responses)});
}));
screeningRouter.post('/participants/:id/eligibility/review',requirePermission('review'),route(async(req,res)=>{
  if(!hosted()||req.authUser!.role!=='Principal Investigator')return res.status(403).json({error:'Assigned PI required.'});
  const db=getDb(),p=await subject(req);
  if(!p)return res.status(404).json({error:'Participant not found.'});
  const e=await eligibility(String(p.id)),mode=eligibilityMode(p,e),b=req.body||{},decision=String(b.decision||''),reason=String(b.reason||'').trim();
  if(!mode||!e||e.final_status!=='Pending PI Confirmation')return res.status(409).json({error:'A submitted eligibility checklist is required.'});
  if(mode==='Retrospective'){
    if(!['Retrospective Reviewed','Retrospective Discrepancy','Returned'].includes(decision)||!reason||reason.length>2000||b.source_reviewed!==true)return res.status(400).json({error:'Record the historical documentation decision, source review and reason.'});
    if(decision==='Retrospective Reviewed'&&(!checklistMet(JSON.parse(String(e.criteria_json)).responses)||Number(p.age)<18))return res.status(409).json({error:'Unmet or unknown criteria must be recorded as a discrepancy or returned for clarification.'});
    const now=new Date().toISOString();
    await db.prepare('UPDATE eligibility_assessments SET final_status=?,screen_failure_reason=?,confirmed_by=?,confirmed_at=?,updated_at=? WHERE id=?').run(decision,decision==='Retrospective Discrepancy'?reason:null,req.authUser!.id,now,now,e.id);
    await audit(req,p,'PI_RETROSPECTIVE_ELIGIBILITY_REVIEW','eligibility',String(e.id),decision,reason,String(e.final_status));
    return res.json({status:decision});
  }
  const c=await latestConsent(String(p.id));
  if(!['Eligible','Screen Failure','Returned'].includes(decision)||!reason||reason.length>2000||b.source_reviewed!==true)return res.status(400).json({error:'Record the PI decision, review confirmation, and reason.'});
  const site=await db.prepare('SELECT * FROM sites WHERE id=?').get(p.site_id);
  const parsed=JSON.parse(String(e.criteria_json)),responses=normalizeChecklist(parsed.responses);
  if(!responses)return res.status(409).json({error:'Invalid checklist record. Return for correction.'});
  const missing=unknownCriteria(responses),failed=failedCriteria(responses),sourceReference=typeof b.source_reference==='string'?b.source_reference.trim():'';
  if(decision==='Eligible'){
    const blockers:string[]=[];
    if(!allowedSite(site))blockers.push('Site EC approval is missing, inactive or expired');
    if(!consentOkay(c,site))blockers.push('Submit signed consent evidence using the current approved ICF and EC reference');
    if(b.consent_verified!==true)blockers.push('PI consent source review confirmation is required');
    if(Number(p.age)<18)blockers.push('Recorded age does not meet the minimum age criterion');
    if(failed.length)blockers.push('Recorded criteria not met: '+failed.join(', '));
    if(missing.length&&(b.all_criteria_met_from_source!==true||!sourceReference||sourceReference.length>250))blockers.push('Incomplete electronic checklist: PI must confirm all protocol criteria actually meet the approved source and record the source reference');
    if(blockers.length)return res.status(409).json({error:'Eligibility approval blocked. '+blockers.join('. ')+'. Review the actual source evidence; return the record for correction if needed.'});
  }
  const now=new Date().toISOString(),actor=req.authUser!;
  // Only an explicit PI decision can authorize enrollment with missing electronic entries.
  // Keep the actual responses unchanged: never turn Unknown into Yes/No.
  delete parsed.sourceConfirmation;
  if(decision==='Eligible'&&missing.length)parsed.sourceConfirmation={allCriteriaMet:true,sourceReference,missingItems:missing,confirmedBy:actor.id,confirmedAt:now,reason};
  await db.prepare('UPDATE eligibility_assessments SET final_status=?,screen_failure_reason=?,confirmed_by=?,confirmed_at=?,updated_at=?,criteria_json=? WHERE id=?').run(decision,decision==='Screen Failure'?reason:null,actor.id,now,now,JSON.stringify(parsed),e.id);
  if(c){
    if(decision==='Eligible')await db.prepare("UPDATE consent_records SET verification_status='Verified' WHERE id=?").run(c.id);
    else if(decision==='Returned'&&c.verification_status==='Pending PI Review')await db.prepare("UPDATE consent_records SET verification_status='Returned' WHERE id=?").run(c.id);
  }
  if(decision==='Eligible'||decision==='Screen Failure')await db.prepare('UPDATE participants SET status=?,provisional_reviewed_by=?,provisional_review_date=?,updated_at=? WHERE id=?').run(decision,Number(p.is_provisional)===1?actor.id:null,Number(p.is_provisional)===1?now.slice(0,10):null,now,p.id);
  await audit(req,p,'PI_ELIGIBILITY_REVIEW','eligibility',String(e.id),decision,reason,String(e.final_status));
  if(decision==='Eligible'&&missing.length)await audit(req,p,'PI_SOURCE_ELIGIBILITY_CONFIRMATION','eligibility',String(e.id),JSON.stringify(parsed.sourceConfirmation),'Clinical criteria verified from source; electronic entries remain incomplete.');
  res.json({status:decision});
}));
screeningRouter.post('/participants/:id/enroll',requirePermission('create'),route(async(req,res)=>{
  if(!hosted())return res.status(403).json({error:'Hosted staging workflow only.'});
  const db=getDb(),p=await subject(req);
  if(!p)return res.status(404).json({error:'Participant not found.'});
  if(p.participant_id)return res.status(409).json({error:'Participant already enrolled.'});
  const site=await db.prepare('SELECT * FROM sites WHERE id=?'+rowLock()).get(p.site_id),e=await eligibility(String(p.id)),c=await latestConsent(String(p.id)),b=req.body||{};
  if(!allowedSite(site)||p.status!=='Eligible'||Number(p.age)<18||!validEligibilityApproval(e)||!consentOkay(c,site)||c?.verification_status!=='Verified')
    return res.status(409).json({error:'Enrollment blocked until approved consent and PI eligibility review are complete.'});
  const day=String(b.enrolment_date||''),implant=String(p.implantation_date||'');
  if(!validDate(day)||day< String(c!.consent_datetime).slice(0,10)||day>currentDate()||!validDate(implant)||implant>day)return res.status(400).json({error:'Confirm valid enrollment date after consent and on/after implantation.'});
  const id=String(p.screening_id).replace(/^SCR-/,'PMP-'),state=Number(p.is_provisional)===1?'Provisionally Enrolled':'Active',now=new Date().toISOString();
  await db.prepare('UPDATE participants SET participant_id=?,status=?,enrolment_date=?,updated_at=? WHERE id=?').run(id,state,day,now,p.id);
  const actor=req.authUser!;
  const visits=await generateVisitSchedule(String(p.id),implant,actor.full_name,{userId:actor.id,userName:actor.full_name,userRole:actor.role,siteId:String(p.site_id)});
  const pending=unknownCriteria(JSON.parse(String(e!.criteria_json)).responses);
  await audit(req,p,'ENROLL_APPROVED_SUBJECT','participant',String(p.id),id,'Consent and PI eligibility verified; generated '+visits.created+' visits'+(pending.length?'; electronic checklist items not entered: '+pending.join(', '):''));
  res.status(201).json({participantId:id,status:state,visitsCreated:visits.created});
}));

// Optional late transcription of previously unknown electronic items. Original
// prospective PI confirmation and original responses are retained without rewriting history.
screeningRouter.post('/participants/:id/eligibility/supplement',requirePermission('record_eligibility'),route(async(req,res)=>{
  if(!hosted())return res.status(403).json({error:'Hosted staging workflow only.'});
  const db=getDb(),p=await subject(req);
  if(!p)return res.status(404).json({error:'Participant not found.'});
  const e=await eligibility(String(p.id));
  if(!p.participant_id||!validEligibilityApproval(e))return res.status(409).json({error:'An enrolled subject with prospective source confirmation is required.'});
  const data=JSON.parse(String(e!.criteria_json)),prior=data.supplementalDocumentation||{};
  if(!data.sourceConfirmation)return res.status(409).json({error:'No missing source-confirmed checklist items.'});
  if(String(req.body?.expectedUpdatedAt)!==String(e!.updated_at))return res.status(409).json({error:'Checklist changed. Refresh before saving.'});
  const responses=req.body?.responses,reason=typeof req.body?.reason==='string'?req.body.reason.trim():'';
  if(!responses||typeof responses!=='object'||Array.isArray(responses)||!reason||reason.length>500)return res.status(400).json({error:'Record late source evidence and reason (max 500 characters).'});
  const missing=unknownCriteria(data.responses).filter(k=>!Object.prototype.hasOwnProperty.call(prior,k));
  const entries=Object.entries(responses);
  if(!entries.length||entries.some(([key,value])=>!missing.some(k=>k===key)||!['Yes','No'].includes(String(value))||typeof value!=='string'))return res.status(400).json({error:'Only previously unrecorded electronic items may be entered. Original evidence cannot be overwritten.'});
  const now=new Date().toISOString(),actor=req.authUser!,documented={...prior};
  for(const [key,value] of entries)documented[key]={value,recordedBy:actor.id,recordedAt:now,reason};
  data.supplementalDocumentation=documented;
  const conflicts=entries.filter(([key,value])=>ELIGIBILITY_CRITERIA.find(c=>c.key===key)?.expected!==value).map(([key])=>key);
  let deviationId:string|undefined;
  if(conflicts.length){
    // A discovered contradiction is not silently approved or backdated. Flag for PI/CRA follow-up.
    deviationId='DEV-'+crypto.randomUUID();
    await db.prepare("INSERT INTO protocol_deviations (id,site_id,participant_record_id,detection_date,occurrence_date,protocol_section,category,description,impact,ec_reporting_required,status,created_at) VALUES (?,?,?,?,?,'6.5.2','Eligibility discrepancy',?,'Requires PI assessment',1,'Open',?)").run(deviationId,p.site_id,p.id,currentDate(),String(p.enrolment_date||currentDate()),'Late eligibility documentation contradicts prospective source confirmation: '+conflicts.join(', '),now);
    await audit(req,p,'FLAG_ELIGIBILITY_DISCREPANCY','protocol_deviation',deviationId,conflicts.join(', '),'PI assessment and applicable EC reporting required');
  }
  await db.prepare('UPDATE eligibility_assessments SET criteria_json=?,updated_at=? WHERE id=?').run(JSON.stringify(data),now,e!.id);
  await audit(req,p,'SUPPLEMENT_ELIGIBILITY_DOCUMENTATION','eligibility',String(e!.id),JSON.stringify(documented),reason,JSON.stringify(prior));
  res.json({status:'Saved',remainingItems:missing.filter(k=>!Object.prototype.hasOwnProperty.call(documented,k)),deviationId});
}));
