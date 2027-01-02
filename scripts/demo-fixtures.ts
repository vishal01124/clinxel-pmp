/** Synthetic QA fixtures only. No patient names, records, or source protocol. */
import {createHash} from 'node:crypto';
import {parseSmartFields,cleanSmartData,smartFieldPaths,type SmartField} from '../server/services/smartCrf.js';
export const sponsorId='673f9ee4-274f-413e-9060-65ed0d041486';
export const actor='VZ-DEMO-FIXTURE-2027';
export const stable=(key:string)=>{const h=createHash('sha256').update('VILOKZENT-DEMO-2027-01:'+key).digest('hex').slice(0,32);return h.replace(/^(........)(....)(....)(....)(............)$/,'$1-$2-$3-$4-$5')};
const num=(key:string,label:string,unit='',required=true):SmartField=>({key,label,type:'number',unit,required,help:'Synthetic practice value only; not a clinical reference range.'});
const sel=(key:string,label:string,options:string[],required=true):SmartField=>({key,label,type:'select',options,required});
const txt=(key:string,label:string,required=false):SmartField=>({key,label,type:'text',required});
const dt=(key:string,label:string):SmartField=>({key,label,type:'date',required:true});
const yesno=['Yes','No','Unknown'];
export const definitions=[
 {code:'VZ-DEMO-CARDIO',title:'Coronary intervention registry',design:'Observational cardiovascular registry',measure:'systolic_bp',label:'Systolic blood pressure',unit:'mmHg',base:112,inc:2,history:['Hypertension','Diabetes','Dyslipidemia','Prior PCI'],extra:'PCI device type',opts:['Drug-eluting stent','Balloon angioplasty','Other']},
 {code:'VZ-DEMO-DIAB',title:'Type 2 diabetes longitudinal cohort',design:'Prospective metabolic cohort',measure:'hba1c',label:'HbA1c',unit:'%',base:6.3,inc:.23,history:['Hypertension','Dyslipidemia','Type 2 diabetes','Neuropathy'],extra:'Therapy category',opts:['Lifestyle only','Oral therapy','Injectable therapy']},
 {code:'VZ-DEMO-ONC',title:'Oncology treatment tolerability registry',design:'Observational oncology safety cohort',measure:'hemoglobin',label:'Hemoglobin',unit:'g/dL',base:9.4,inc:.37,history:['Prior chemotherapy','Prior radiotherapy','Anemia','Surgery'],extra:'Treatment modality',opts:['Systemic therapy','Radiotherapy','Combined modality']},
 {code:'VZ-DEMO-RESP',title:'Respiratory symptom follow-up cohort',design:'Prospective respiratory registry',measure:'spo2',label:'Oxygen saturation',unit:'%',base:90,inc:.65,history:['Asthma','COPD','Allergic rhinitis','Prior respiratory admission'],extra:'Assessment mode',opts:['Spirometry','Symptom review','Both']},
 {code:'VZ-DEMO-NEURO',title:'Neurology functional outcome registry',design:'Longitudinal neurological observational study',measure:'walk_seconds',label:'Timed walk assessment',unit:'s',base:8,inc:1.3,history:['Prior stroke','Neuropathy','Migraine','Balance difficulty'],extra:'Functional assessment',opts:['Independent','With assistance','Not assessed']},
];
export const demoAccounts=[
 {name:'Demo Sponsor Administrator',email:'vz-demo-sponsor@example.com',role:'Sponsor Admin',site:0},
 {name:'Demo CRC A',email:'vz-demo-crc-a@example.com',role:'CRC',site:1},
 {name:'Demo CRC B',email:'vz-demo-crc-b@example.com',role:'CRC',site:2},
 {name:'Demo Investigator A',email:'vz-demo-pi-a@example.com',role:'PI',site:1},
 {name:'Demo Investigator B',email:'vz-demo-pi-b@example.com',role:'PI',site:2},
 {name:'Demo CRA',email:'vz-demo-cra@example.com',role:'CRA',site:0},
 {name:'Demo Data Manager',email:'vz-demo-dm@example.com',role:'DM',site:0},
 {name:'Demo Quality Reviewer',email:'vz-demo-qa@example.com',role:'QA',site:0},
 {name:'Demo Finance',email:'vz-demo-finance@example.com',role:'Finance',site:0},
 {name:'Demo Project Manager',email:'vz-demo-pm@example.com',role:'PM',site:0},
];
type Row=Record<string,any>;
const s='clinxel_platform';
const date=(n:number)=>new Date(Date.UTC(2026,7,1+n)).toISOString().slice(0,10);
const q=(v:any)=>v===null?'NULL':typeof v==='boolean'?String(v):typeof v==='number'?String(v):"'"+(typeof v==='object'?JSON.stringify(v):v).replace(/'/g,"''")+"'";
const insert=(table:string,rows:Row[])=>rows.length?'INSERT INTO '+s+'.'+table+' ('+Object.keys(rows[0]).join(',')+') VALUES\n'+rows.map(row=>'('+Object.values(row).map(q).join(',')+')').join(',\n')+' ON CONFLICT DO NOTHING;\n':'';
function pdf(label:string){const content='BT /F1 15 Tf 40 750 Td (SYNTHETIC DEMO ONLY) Tj 0 -25 Td ('+label.replace(/[^A-Za-z0-9 -]/g,'')+') Tj ET';const objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>','<< /Length '+content.length+' >>\nstream\n'+content+'\nendstream','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];let out='%PDF-1.4\n';const offsets=[0];objs.forEach((o,i)=>{offsets.push(out.length);out+=(i+1)+' 0 obj\n'+o+'\nendobj\n'});const start=out.length;out+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n';return Buffer.from(out)}
export function fixtureRows(){
 const rows:Record<string,Row[]>={companies:[],studies:[],study_cros:[],sites:[],forms:[],subjects:[],entries:[],entry_versions:[],queries:[],query_deadlines:[],operations:[],analysis_mappings:[],audit:[]};
 const add=(table:string,row:Row)=>rows[table].push(row);
 const cro=stable('cro');
 add('companies',{id:cro,code:'VZ-DEMO-CRO',name:'[DEMO] Synthetic Research CRO',kind:'CRO',owner_sponsor_id:sponsorId,created_by:actor});
 for(const [ix,study] of definitions.entries()){
  const sid=stable(study.code),sites=[stable(study.code+':A'),stable(study.code+':B')],ref='SYNTHETIC QA protocol '+study.code+' v1.0 — '+study.design+'; not an approved clinical protocol';
  add('studies',{id:sid,sponsor_id:sponsorId,code:study.code,title:'[DEMO] '+study.title,protocol_version:'DEMO 1.0',protocol_reference:ref,target:50,status:'Active',created_by:actor});
  add('study_cros',{study_id:sid,cro_id:cro,created_by:actor});
  for(const [k,site] of sites.entries())add('sites',{id:site,study_id:sid,cro_id:cro,code:'DEMO-'+String(k+1).padStart(2,'0'),hospital:'[DEMO] Fictional '+study.title.split(' ')[0]+' research site '+(k+1),pi_name:'Demo Investigator '+(k?'B':'A'),ec_reference:'SYNTHETIC-EC-'+study.code+'-'+(k+1),target:25,status:'Active'});
  const measure=num(study.measure,study.label,study.unit);
  const forms=[
   {code:'SCREENING',visit:'V0',day:0,title:'Screening and consent',fields:[dt('screen_date','Screening date'),sel('consent','Synthetic consent status',yesno),sel('eligible','Eligibility assessment',yesno),txt('notes','Screening notes')]},
   {code:'DEMOGRAPHICS',visit:'V0',day:0,title:'Demographics and vital signs',fields:[num('age','Age','years'),sel('sex','Sex',['Female','Male','Other','Not reported']),num('height','Height','cm'),num('weight','Weight','kg'),{key:'bmi',label:'BMI',type:'bmi',required:true,height_key:'height',weight_key:'weight'} as SmartField]},
   {code:'HISTORY',visit:'V0',day:0,title:'Medical history and medications',fields:[{key:'conditions',label:'Relevant medical history',type:'multiselect',options:[...study.history,'None','Unknown'],required:true} as SmartField,{key:'medications',label:'Medication record',type:'repeat',required:false,columns:[txt('category','Medication category',true),sel('ongoing','Ongoing',yesno)]} as SmartField]},
   {code:'BASELINE',visit:'V0',day:0,title:study.label+' / baseline assessment',fields:[dt('visit_date','Baseline assessment date'),measure,sel('category',study.extra,study.opts),txt('assessment_notes','Assessment notes')]},
   {code:'FOLLOWUP',visit:'V1',day:30,title:'Day 30 follow-up',fields:[dt('visit_date','Follow-up date'),measure,sel('contact','Contact mode',['Clinic','Telephone','Remote']),sel('outcome','Reported outcome',['Improved','Stable','Worsened','Not assessed'])]},
   {code:'SAFETY',visit:'V1',day:30,title:'Safety and adverse events',fields:[sel('ae','New adverse event',yesno),{...txt('ae_term','Event description',true),visible_when:{field:'ae',equals:'Yes'}}, { ...sel('serious','Serious adverse event',yesno),visible_when:{field:'ae',equals:'Yes'}},sel('hospitalised','Hospitalisation',yesno)]},
   {code:'END',visit:'V2',day:90,title:'Study completion and outcome',fields:[dt('visit_date','Study outcome date'),measure,sel('disposition','Disposition',['Completed','Withdrawn','Lost to follow-up']),txt('notes','Outcome notes')]}
  ].map(f=>({...f,fields:parseSmartFields(f.fields),id:stable(study.code+':form:'+f.code)}));
  for(const f of forms)add('forms',{id:f.id,study_id:sid,code:f.code,visit_code:f.visit,title:f.title,version:1,definition:f.fields,source_ref:ref,status:'Published',created_by:actor,reviewed_by:actor,visit_day:f.day});
  add('analysis_mappings',{id:stable(study.code+':mapping'),study_id:sid,form_id:forms[3].id,field_key:study.measure,label:study.label,sap_ref:'SYNTHETIC DEMO SAP draft; human approval required',status:'Draft',created_by:actor,method:'descriptive'});
  for(let n=1;n<=50;n++){
   const site=sites[n<=25?0:1],subject=stable(study.code+':subject:'+n),code=study.code.replace('VZ-DEMO-','')+'-'+String(n).padStart(3,'0'),start=(n*3+ix*7)%60,first=date(start),metric=Number((study.base+((n*7+ix*3)%19)*study.inc).toFixed(2)),age=32+(n*11+ix*3)%47;
   const complete=n<=25,blank=n>=46,partial=n>=36&&!blank,screened=blank;
   let submitted=0,verified=0,sdv=0,open=0;
   const subjectRow={id:subject,study_id:sid,site_id:site,code,status:complete?'Completed':screened?'Screened':'Enrolled',consent_ref:blank?'':'SYNTHETIC-CONSENT-'+code,created_by:actor,created_at:first,enrolled_at:blank?null:first,submitted_count:0,verified_count:0,sdv_count:0,open_queries:0};
   add('subjects',subjectRow);
   const values:Row[]=[
    {screen_date:first,consent:'Yes',eligible:'Yes',notes:'Synthetic screening fixture'},
    {age,sex:n%3===0?'Female':'Male',height:150+(n*7)%38,weight:49+(n*13)%48},
    {conditions:n%5===0?['None']:[study.history[n%4],...(n%7===0?[study.history[(n+1)%4]]:[])],medications:n%4===0?[]:[{category:'Synthetic medication class '+(n%3+1),ongoing:'Yes'}]},
    {visit_date:first,[study.measure]:metric,category:study.opts[n%3],assessment_notes:'Synthetic baseline observation'},
    {visit_date:date(start+30),[study.measure]:Number((metric+((n%5)-2)*study.inc).toFixed(2)),contact:n%3===0?'Telephone':'Clinic',outcome:['Improved','Stable','Worsened'][n%3]},
    {ae:n%9===0?'Yes':'No',...(n%9===0?{ae_term:'Synthetic reported event for monitoring practice',serious:n%18===0?'Yes':'No'}:{}),hospitalised:n%18===0?'Yes':'No'},
    {visit_date:date(start+90),[study.measure]:Number((metric+((n%7)-3)*study.inc).toFixed(2)),disposition:'Completed',notes:'Synthetic outcome; no clinical inference'}
   ];
   for(const [j,f] of forms.entries()){
    const status=complete?'Attested':!blank&&(j<(partial?2:4))?'Submitted':'Draft';
    const raw=blank?{}:status!=='Draft'?values[j]:j===(partial?2:4)?Object.fromEntries(Object.entries(values[j]).slice(0,1)):{};
    const data=cleanSmartData(f.fields,raw,status!=='Draft'),entry=stable(study.code+':entry:'+n+':'+f.code);
    const isVerified=complete||status==='Submitted'&&n%4===0;
    const sdvData=isVerified?Object.fromEntries(smartFieldPaths(data).map(k=>[k,{status:'Verified',reason:'Imported synthetic QA fixture; not real source verification',actor,revision:1}])):{};
    submitted+=status!=='Draft'?1:0;verified+=complete?1:0;sdv+=isVerified?1:0;
    add('entries',{id:entry,study_id:sid,site_id:site,subject_id:subject,form_id:f.id,data,revision:1,status,sdv:sdvData,verified:isVerified,created_by:actor,updated_at:date(start+f.day)});
    add('entry_versions',{id:stable(entry+':v1'),study_id:sid,site_id:site,entry_id:entry,revision:1,status,data,reason:'Imported synthetic fixture; no actual consent, SDV or signature',actor_id:actor,created_at:date(start+f.day)});
    if(j===3&&n>=26&&n<=35&&n%2===0){
      const qid=stable(entry+':query'),state=n%6===0?'Closed':n%4===0?'Answered':'Open';if(state!=='Closed')open++;
      add('queries',{id:qid,study_id:sid,site_id:site,entry_id:entry,field_key:study.measure,description:'DEMO: Verify synthetic recorded measurement against test source.',response:state==='Open'?'':'Synthetic response entered for QA.',status:state,created_by:actor,entry_revision:1,updated_at:date(start+1)});
      add('query_deadlines',{query_id:qid,study_id:sid,site_id:site,due_date:date(start+7),status:state});
    }
   }
   Object.assign(subjectRow,{submitted_count:submitted,verified_count:verified,sdv_count:sdv,open_queries:open});
  }
  const types=[['task','Site readiness checklist','Submitted'],['milestone','First subject enrolled','Approved'],['training','EDC user training','Approved'],['regulatory','Synthetic EC approval tracking','Approved'],['budget','Site operating budget','Approved'],['invoice','Site visit invoice 01','Approved'],['invoice','Site visit invoice 02','Submitted'],['etmf','Synthetic study startup document','Approved'],['validation','UAT evidence review','Draft'],['amendment','Demo protocol amendment proposal','Draft'],['deviation','Synthetic visit-window deviation','Submitted'],['safety','Synthetic safety case review','Submitted']];
  for(const [k,site] of sites.entries())for(const [j,[kind,title,status]] of types.entries()){
   const id=stable(study.code+':op:'+k+':'+j),file=kind==='etmf'?pdf(study.code+' site '+(k+1)):null;
   add('operations',{id,study_id:sid,site_id:site,title:'[DEMO] '+title,kind,reference:'SYNTHETIC-'+study.code+'-'+(k+1)+'-'+j,details:'Synthetic practice record; no real payment or clinical approval.',due_date:date(110+j*4+k),status,revision:1,amount:kind==='budget'?250000:kind==='invoice'?(j===5?45000:17500):null,currency:['budget','invoice'].includes(kind)?'INR':null,file_name:file?'DEMO-startup-'+(k+1)+'.pdf':null,file_hash:file?createHash('sha256').update(file).digest('hex'):null,file_base64:file?.toString('base64')||null,created_by:actor});
  }
  add('audit',{id:stable(study.code+':audit'),study_id:sid,site_id:null,actor_id:actor,action:'DEMO_FIXTURE_IMPORTED',entity_id:sid,reason:'250 cohort subjects across five fictional studies. Attested/verified statuses are seeded QA fixtures only, not actual investigator signatures.'});
 }
 return rows;
}
export function seedSql(){const rows=fixtureRows();return "DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM clinxel_platform.companies WHERE id='"+sponsorId+"' AND code='VZDEMO01' AND kind='Sponsor') THEN RAISE EXCEPTION 'Dedicated demo sponsor missing'; END IF; END $$;\n"+Object.entries(rows).map(([table,data])=>insert(table,data)).join('\n')}
