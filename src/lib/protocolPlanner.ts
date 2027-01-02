import type {SuggestedField} from './advancedStudy';

export type ProtocolCandidate={code:string;title:string;fields:SuggestedField[];pages:number[]};
export type ProtocolPlan={forms:ProtocolCandidate[];readable:number;unreadable:number[]};
type Rule=[RegExp,SuggestedField['type']];
type Module=[string,string,Rule[]];
// Candidate discovery only. Never infer requirements, eligibility, visit windows or answer choices.
const modules:Module[]=[
 ['CONSENT','Consent and screening',[
  [/\binformed consent(?: date)?\b/i,'text'],[/\bscreening date\b/i,'date'],[/\beligibility criteria\b/i,'text'],[/\binclusion criteria\b/i,'text'],[/\bexclusion criteria\b/i,'text'],[/\bwithdrawal of consent\b/i,'text']]],
 ['DEMO','Demographics and lifestyle',[
  [/\bdate of birth\b/i,'date'],[/\bage\b/i,'number'],[/\bsex\b|\bgender\b/i,'text'],[/\bheight\b/i,'number'],[/\bweight\b/i,'number'],[/\bbody mass index\b|\bBMI\b/i,'number'],[/\bsmoking status\b|\btobacco use\b/i,'text'],[/\balcohol consumption\b/i,'text'],[/\bphysical activity\b/i,'text']]],
 ['HISTORY','Medical history',[
  [/\bmedical history\b/i,'text'],[/\bsurgical history\b/i,'text'],[/\bfamily history\b/i,'text'],[/\bhistory of [\w -]{3,65}(?=[.,;:\n]|$)/i,'text'],[/\bdiabetes mellitus\b/i,'text'],[/\bhypertension\b/i,'text'],[/\bdyslipid[ae]emia\b/i,'text'],[/\brenal impairment\b|\bchronic kidney disease\b/i,'text'],[/\ballerg(?:y|ies)\b/i,'text']]],
 ['VITALS','Physical examination and vital signs',[
  [/\bphysical examination\b/i,'text'],[/\bsystolic blood pressure\b|\bsystolic BP\b/i,'number'],[/\bdiastolic blood pressure\b|\bdiastolic BP\b/i,'number'],[/\bblood pressure\b/i,'text'],[/\bheart rate\b|\bpulse rate\b/i,'number'],[/\brespiratory rate\b/i,'number'],[/\bbody temperature\b/i,'number'],[/\boxygen saturation\b/i,'number'],[/\bECG\b|\belectrocardiogram\b/i,'text']]],
 ['LAB','Laboratory and assessments',[
  [/\bhemoglobin\b|\bhaemoglobin\b/i,'number'],[/\bplatelet count\b/i,'number'],[/\bwhite blood cell count\b/i,'number'],[/\bserum creatinine\b/i,'number'],[/\beGFR\b/i,'number'],[/\bfasting blood glucose\b/i,'number'],[/\bHbA1c\b/i,'number'],[/\btroponin\b/i,'text'],[/\blipid profile\b/i,'text'],[/\bliver function tests?\b/i,'text'],[/\brenal function tests?\b/i,'text'],[/\bechocardiography\b/i,'text'],[/\bejection fraction\b/i,'number']]],
 ['TREATMENT','Treatment and procedure',[
  [/\bprocedure date\b|\bimplantation date\b/i,'date'],[/\bangiography\b/i,'text'],[/\blesion length\b/i,'number'],[/\bvessel diameter\b/i,'number'],[/\bstenosis\b/i,'text'],[/\bstent diameter\b/i,'number'],[/\bstent length\b/i,'number'],[/\bdevice lot number\b|\bbatch number\b/i,'text'],[/\bimplantation\b/i,'text'],[/\btreatment allocation\b|\brandomization\b/i,'text'],[/\bdose\b/i,'text'],[/\broute of administration\b/i,'text']]],
 ['MEDS','Medication',[
  [/\bconcomitant medications?\b/i,'text'],[/\bprior medications?\b/i,'text'],[/\bdischarge medications?\b/i,'text'],[/\bmedication name\b/i,'text'],[/\bmedication start date\b/i,'date'],[/\bmedication stop date\b/i,'date']]],
 ['SAFETY','Safety and clinical endpoints',[
  [/\bserious adverse events?\b/i,'text'],[/\badverse device effects?\b/i,'text'],[/\badverse events?\b/i,'text'],[/\badverse drug reactions?\b/i,'text'],[/\bdevice[- ]related events?\b/i,'text'],[/\bcardiac death\b/i,'text'],[/\ball[- ]cause death\b/i,'text'],[/\bmyocardial infarction\b/i,'text'],[/\bstent thrombosis\b/i,'text'],[/\btarget lesion revasculari[sz]ation\b/i,'text'],[/\btarget vessel revasculari[sz]ation\b/i,'text'],[/\bbleeding events?\b/i,'text'],[/\bcausality\b/i,'text'],[/\bevent onset date\b/i,'date'],[/\bevent outcome\b/i,'text']]],
 ['ONCOLOGY','Oncology assessment',[
  [/\btumou?r histology\b/i,'text'],[/\b(?:TNM stage|clinical stage|pathological stage)\b/i,'text'],[/\bRECIST(?:\s+v?\d\.\d)?\b/i,'text'],[/\btumou?r response\b/i,'text'],[/\btarget lesion measurement\b/i,'number'],[/\bECOG performance status\b/i,'number'],[/\bprogression[- ]free survival\b/i,'text'],[/\boverall survival\b/i,'text']]],
 ['NEUROLOGY','Neurological assessment',[
  [/\bneurological examination\b/i,'text'],[/\bNIH Stroke Scale\b|\bNIHSS\b/i,'number'],[/\bmodified Rankin Scale\b/i,'number'],[/\bGlasgow Coma Scale\b/i,'number'],[/\bseizure frequency\b/i,'number']]],
 ['RESPIRATORY','Respiratory assessment',[
  [/\bspirometry\b/i,'text'],[/\bFEV1\b/i,'number'],[/\bforced vital capacity\b|\bFVC\b/i,'number'],[/\b6[- ]minute walk distance\b/i,'number'],[/\bdyspnea score\b/i,'number']]],
 ['IMAGING','Imaging and diagnostic assessment',[
  [/\bmagnetic resonance imaging\b|\bMRI\b/i,'text'],[/\bcomputed tomography\b|\bCT scan\b/i,'text'],[/\bimaging assessment\b/i,'text'],[/\bimaging report\b/i,'text']]],
 ['FOLLOWUP','Visit and follow-up',[
  [/\bvisit date\b|\bcontact date\b/i,'date'],[/\bfollow[- ]up visit\b/i,'text'],[/\bvisit mode\b/i,'text'],[/\bhospital discharge date\b|\bdischarge date\b/i,'date'],[/\blost to follow[- ]up\b/i,'text'],[/\bquality of life\b/i,'text'],[/\bstudy discontinuation\b/i,'text']]]
];
export function planProtocol(pages:readonly string[],ocrPages:ReadonlySet<number>=new Set()):ProtocolPlan{
 const forms:ProtocolCandidate[]=[],unreadable:number[]=[];
 const normalized=pages.map((s,i)=>{const t=s.trim();if(!t)unreadable.push(i+1);return t});
 for(const [code,title,rules] of modules){
  const fields:SuggestedField[]=[],matched=new Set<number>();
  for(const [pattern,type] of rules){
   for(let i=0;i<normalized.length;i++){
    const page=normalized[i],match=pattern.exec(page);
    if(!match)continue;
    // Do not count a broader label already present inside a more specific label.
    const label=match[0].replace(/\s+/g,' ').trim();
    if(fields.some(f=>f.label.toLowerCase()===label.toLowerCase()))break;
    const start=Math.max(0,match.index-65),end=Math.min(page.length,match.index+match[0].length+65);
    const quote=page.slice(start,end).replace(/\s+/g,' ').trim();
    fields.push({key:code.toLowerCase()+'_'+(fields.length+1),label,type,required:false,source:'Page '+(i+1)+(ocrPages.has(i+1)?' (OCR — verify image)':'')+' · '+quote});
    matched.add(i+1);break;
   }
  }
  if(fields.length)forms.push({code,title,fields,pages:[...matched].sort((a,b)=>a-b)});
 }
 return {forms,readable:pages.length-unreadable.length,unreadable};
}
