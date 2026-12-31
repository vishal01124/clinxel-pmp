// Staging checklist references Clinexel-PMP-001 v2.0, sections 6.5.1.1 and 6.5.2.2–3.
// These short prompts are not a replacement for the approved protocol; PI must review the source.
export const ELIGIBILITY_CRITERIA = [
  {key:'I1',label:'I1 — Minimum age of 18 years',expected:'Yes'},
  {key:'I2a',label:'I2 — Symptomatic IHD; de novo lesion in native coronary artery; study device confirmed',expected:'Yes'},
  {key:'I2b',label:'I2 — Post-index hospitalization window, or documented provisional pathway under §6.5.1.1',expected:'Yes'},
  {key:'I3',label:'I3 — Understanding, willingness to provide written consent and comply with the study',expected:'Yes'},
  {key:'E1',label:'E1 — Relevant hypersensitivity or idiosyncratic reaction (review all drug/alloy/polymer components in protocol)',expected:'No'},
  {key:'E2',label:'E2 — Terminal illness / life expectancy criterion (verify wording in approved protocol)',expected:'No'},
  {key:'E3',label:'E3 — CVA history within the previous 3 months',expected:'No'},
  {key:'E4',label:'E4 — Diabetic haemorrhagic retinopathy history',expected:'No'},
  {key:'E5',label:'E5 — Prior stent in target lesion within one calendar year',expected:'No'},
  {key:'E6',label:'E6 — Unwilling to attend same site over five years',expected:'No'},
  {key:'E7',label:'E7 — Childbearing potential criterion',expected:'No'},
  {key:'E8',label:'E8 — Significant condition interfering with participation, per investigator',expected:'No'},
  {key:'E9',label:'E9 — Other investigational study participation / planned enrollment',expected:'No'},
] as const;
export function currentDate(){return new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});}
export function validDate(value:unknown):value is string {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(value+'T00:00:00Z');
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
export function allowedSite(site:Record<string,unknown>|undefined){
  return Boolean(site&&site.status==='Active'&&String(site.ec_approval_number||'').trim()&&
    (!site.ec_approval_validity||(validDate(site.ec_approval_validity)&&site.ec_approval_validity>=currentDate())));
}
export function consentVersionAllowed(value:unknown,site:Record<string,unknown>|undefined){
  const allowed=String(site?.approved_consent_versions||'').split(/[,;\n]/).map(v=>v.trim().toLowerCase()).filter(Boolean);
  return typeof value==='string'&&allowed.includes(value.trim().toLowerCase());
}
export function checklistComplete(responses:unknown):responses is Record<string,string>{
  return Boolean(responses&&typeof responses==='object'&&!Array.isArray(responses)&&
    Object.keys(responses).length===ELIGIBILITY_CRITERIA.length&&ELIGIBILITY_CRITERIA.every(c=>['Yes','No','Unknown'].includes((responses as Record<string,string>)[c.key])));
}
export function checklistMet(responses:unknown){
  return checklistComplete(responses)&&ELIGIBILITY_CRITERIA.every(c=>responses[c.key]===c.expected);
}

// Missing electronic entries are not clinical failures or affirmative answers.
export function normalizeChecklist(responses:unknown):Record<string,string>|null{
  if(!responses||typeof responses!=='object'||Array.isArray(responses))return null;
  const record=responses as Record<string,unknown>;
  if(Object.entries(record).some(([key,value])=>!ELIGIBILITY_CRITERIA.some(c=>c.key===key)||!['Yes','No','Unknown'].includes(String(value))||typeof value!=='string'))return null;
  return Object.fromEntries(ELIGIBILITY_CRITERIA.map(c=>[c.key,record[c.key]??'Unknown'])) as Record<string,string>;
}
export function unknownCriteria(responses:Record<string,string>){
  return ELIGIBILITY_CRITERIA.filter(c=>responses[c.key]==='Unknown').map(c=>c.key);
}
export function failedCriteria(responses:Record<string,string>){
  return ELIGIBILITY_CRITERIA.filter(c=>responses[c.key]!=='Unknown'&&responses[c.key]!==c.expected).map(c=>c.key);
}
// A source-confirmed approval is a prospective clinical decision, not an eCRF completion claim.
export function validEligibilityApproval(e:Record<string,unknown>|undefined):boolean{
  if(!e||e.final_status!=='Eligible'||!e.confirmed_by||!e.confirmed_at)return false;
  try{
    const data=JSON.parse(String(e.criteria_json)),responses=data.responses;
    if(!checklistComplete(responses))return false;
    if(checklistMet(responses))return true;
    const review=data.sourceConfirmation;
    const missing=unknownCriteria(responses);
    return missing.length>0&&failedCriteria(responses).length===0&&data.documentationMode==='Prospective'&&
      review?.allCriteriaMet===true&&typeof review.sourceReference==='string'&&!!review.sourceReference.trim()&&
      review.confirmedBy===e.confirmed_by&&review.confirmedAt===e.confirmed_at&&
      JSON.stringify(review.missingItems)===JSON.stringify(missing);
  }catch{return false;}
}

// A missing checklist on a legacy enrollment can be documented, but never backdated
// or treated as the prospective eligibility decision that authorized enrollment.
export function eligibilityMode(p:Record<string,unknown>, e?:Record<string,unknown>|null):'Prospective'|'Retrospective'|null {
  const open=!e||['Pending PI Confirmation','Returned'].includes(String(e.final_status));
  if(!open)return null;
  if(!p.participant_id&&p.status==='Screened')return 'Prospective';
  if(!p.participant_id)return null;
  if(!e)return 'Retrospective';
  try{return JSON.parse(String(e.criteria_json)).documentationMode==='Retrospective'?'Retrospective':null;}
  catch{return null;}
}
