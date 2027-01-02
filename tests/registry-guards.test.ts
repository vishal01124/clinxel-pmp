import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLatestRequest,createSubmissionGuard,canConfirmDifferentParticipant} from '../src/lib/requestGuards.js';

test('late selected-patient read cannot replace a newer profile',async()=>{
  const gate=createLatestRequest();
  let displayed='';
  let completeOld!:(value:string)=>void;
  const old=new Promise<string>(resolve=>{completeOld=resolve;});
  const first=gate.begin();
  const pending=old.then(value=>{if(gate.isCurrent(first))displayed=value;});
  const second=gate.begin();
  if(gate.isCurrent(second))displayed='Synthetic B';
  completeOld('Synthetic A');
  await pending;
  assert.equal(displayed,'Synthetic B');
});
test('closing the registry profile or remounting invalidates pending requests',()=>{
  const gate=createLatestRequest();
  const old=gate.begin();
  gate.invalidate();
  assert.equal(gate.isCurrent(old),false);
  const latest=gate.begin();
  assert.equal(gate.isCurrent(latest),true);
  assert.equal(gate.isCurrent(old),false);
});
test('rapid registration submit events run only one in-flight mutation',()=>{
  const guard=createSubmissionGuard();
  assert.equal(guard.enter(),true);
  assert.equal(guard.isPending(),true);
  assert.equal(guard.enter(),false);
  guard.leave();
  assert.equal(guard.isPending(),false);
  assert.equal(guard.enter(),true);
  guard.leave();
});
test('possible duplicate confirmation is explicit and bound to exact data reviewed',()=>{
  const review={registrationKey:'synthetic-site-A / subject-A',candidateCode:'SCR-TEST-0001',confirmed:false};
  assert.equal(canConfirmDifferentParticipant(null,review.registrationKey),false);
  assert.equal(canConfirmDifferentParticipant(review,review.registrationKey),false);
  assert.equal(canConfirmDifferentParticipant({...review,confirmed:true},review.registrationKey),true);
  assert.equal(canConfirmDifferentParticipant({...review,confirmed:true},'synthetic-site-B / subject-B'),false);
});

import {moveField,monitoringQueue} from '../src/lib/phaseTwo.js';
test('CRF moves preserve definitions and ignore invalid drops',()=>{
 const f=[{key:'a',columns:[1,2]},{key:'b'},{key:'c'}];
 assert.deepEqual(moveField(f,0,2),[f[1],f[2],f[0]]);
 assert.equal(moveField(f,1,-1),f);assert.equal(f[0].key,'a');
});
test('monitoring prioritizes overdue queries, scopes to listed sites and separates SDV from attestation',()=>{
 const q=monitoringQueue({sites:['a','b','c','d'].map(id=>({id,code:id})),siteStats:[{site_id:'a',submitted:8,sdv:6,verified:1},{site_id:'b',queries:12},{site_id:'c',queries:1},{site_id:'other',queries:30}],overdue:[{site_id:'c',overdue:1}]});
 assert.deepEqual(q.map(r=>r.site.id),['c','b','a','d']);assert.equal(q[2].pending,2);assert.equal(q[3].label,'No subjects');
});
import {checkedSuggestions,report} from '../src/lib/drafting.js';
test('PDF proposals require literal evidence and no inferred required flag',()=>{
 const q={label:'Study date',quote:'Study date recorded',type:'date',required:true};
 const rows=checkedSuggestions(JSON.stringify([q,q,{...q,label:'Invented'},{...q,quote:'Study date invented'}]),q.quote,7);
 assert.equal(rows.length,1);assert.equal(rows[0].required,false);assert.match(rows[0].source,/Page 7/);
 assert.throws(()=>checkedSuggestions('[]','',1))
});
test('Study drafts use aggregates and do not expose subject or operation details',()=>{
 const s={study:{code:'T',protocol_version:'1',target:24},stats:{screened:12,enrolled:10,submitted:7,sdv:5,queries:3},sites:[{status:'Active'}],overdue:[{overdue:2}],breakdown:[{kind:'safety',status:'Approved',count:5},{kind:'invoice',status:'Paid',count:3}],subjects:[{name:'PRIVATE'}],operations:[{details:'PRIVATE'}]};
 assert.match(report(s,false,'today'),/10 cumulative enrollments/);
 const safety=report(s,true,'today');assert.match(safety,/Approved 5/);assert.doesNotMatch(safety,/PRIVATE|Paid/);assert.match(safety,/2 overdue/)
});

import {ocrScale} from '../src/lib/protocolOcr.js';
test('OCR bounds page raster size and rejects invalid page dimensions',()=>{
 for(const [w,h] of [[612,792],[50000,50000],[20,50000]]){
  const s=ocrScale(w,h);
  assert.ok(s>0&&s<=3&&Math.max(w,h)*s<=3600.000001&&w*h*s*s<=9000000.000001);
 }
 assert.throws(()=>ocrScale(0,1));assert.throws(()=>ocrScale(Infinity,1));
});

import {planProtocol} from '../src/lib/protocolPlanner.js';
test('Whole PDF suggests grouped forms from actual text on multiple pages',()=>{
 const plan=planProtocol(['Record age and height.','Record systolic blood pressure.','', 'Record serious adverse event and cardiac death.'],new Set([4]));
 assert.equal(plan.readable,3);assert.deepEqual(plan.unreadable,[3]);
 assert.deepEqual(plan.forms.map(x=>x.code),['DEMO','VITALS','SAFETY']);
 assert.deepEqual(plan.forms[0].fields.map(x=>x.label),['age','height']);
 assert.ok(plan.forms[2].fields.every(f=>f.source.includes('Page 4 (OCR')));
 assert.ok(plan.forms.flatMap(f=>f.fields).every(f=>!f.required));
 assert.ok(plan.forms.every(f=>f.fields.length<=50));
});
test('Protocol planner does not insert unsupported conditions, timing or fields',()=>{
 const plan=planProtocol(['This document describes a project.','Record smoking status at screening.']);
 assert.equal(plan.forms.length,1);assert.equal(plan.forms[0].fields.length,1);
 assert.equal(plan.forms[0].fields[0].label,'smoking status');
 assert.equal(plan.forms[0].fields[0].type,'text');
 assert.deepEqual(planProtocol(['','  ']).forms,[]);
});

import {appendFields,fieldProblem} from '../src/lib/crfEditor.js';
test('CRF editor supports empty restart, append, unique keys and limit',()=>{
 const f={key:'field',type:'text' as const,label:'Test',required:false,source:''};
 const rows=appendFields([f],[f,f]);
 assert.deepEqual(rows.map(r=>r.key),['field','field_2','field_3']);
 assert.equal(fieldProblem(rows),'');
 assert.ok(fieldProblem([f,f]));assert.ok(fieldProblem([]));
 assert.ok(fieldProblem([{...f,type:'select',options:['Yes',' Yes']}]));
 assert.throws(()=>appendFields(Array(50).fill(f),[f]));
});

import {crfDraftAccess,readPortableCrfDraft} from '../src/lib/crfEditor.js';
import {ROLE_NAV} from '../src/lib/workspace.js';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ProtocolPdf from '../src/pages/ProtocolPdf.js';
test('PDF to CRF can be discovered from legacy sponsor and all sponsor study statuses',()=>{
 assert.ok(ROLE_NAV.Sponsor.includes('crfStudio'));
 assert.ok(ROLE_NAV['System Administrator'].includes('crfStudio'));
 assert.ok(!ROLE_NAV['Clinical Research Coordinator'].includes('crfStudio'));
 assert.deepEqual(crfDraftAccess('Draft',true,true,[]),{visible:true,canSave:true});
 for(const status of ['Active','Locked','Closed'])assert.deepEqual(crfDraftAccess(status,true,true,[]),{visible:true,canSave:false});
 assert.deepEqual(crfDraftAccess('Draft',true,false,[]),{visible:true,canSave:false});
 assert.deepEqual(crfDraftAccess('Draft',false,false,['DM']),{visible:true,canSave:true});
 assert.deepEqual(crfDraftAccess('Draft',false,false,['CRC']),{visible:false,canSave:false});
 assert.match(renderToStaticMarkup(createElement(ProtocolPdf,{apply:()=>{}})),/Upload protocol PDF/);
});
test('exported CRF draft round trip preserves source evidence and rejects invalid definitions',()=>{
 const d={format:'vilokzent-crf-draft-v1',code:'TEST',visit_code:'V1',visit_day:'0',title:'Synthetic history',source_ref:'Protocol v1 page 2',fields:[{key:'field',label:'Medication',type:'text',required:false,source:'Page 2 · Medication'}]};
 assert.deepEqual(readPortableCrfDraft(JSON.stringify(d)),d);
 assert.throws(()=>readPortableCrfDraft(JSON.stringify({...d,fields:[...d.fields,...d.fields]})));
 assert.throws(()=>readPortableCrfDraft(JSON.stringify({...d,fields:[{...d.fields[0],type:'repeat'}]})));
 assert.throws(()=>readPortableCrfDraft(JSON.stringify({...d,format:'other'})));
});

import {candidateDraft,draftLibrary,readDraftLibrary} from '../src/lib/crfEditor.js';
import ProtocolDraft from '../src/pages/ProtocolDraft.js';
import {WorkspaceDashboard} from '../src/pages/WorkspaceDashboard.js';
test('CRF Studio exposes manual and PDF paths and preserves a multi-form draft library',()=>{
 const html=renderToStaticMarkup(createElement(ProtocolDraft,{}));
 assert.match(html,/Create manual CRF/);assert.match(html,/Generate from protocol PDF/);
 const plan=planProtocol(['Age and height are recorded.','Systolic blood pressure is measured.','Serious adverse event is reported.']);
 const drafts=plan.forms.map(f=>candidateDraft(f,'protocol-v1.pdf'));
 assert.equal(drafts.length,3);
 assert.ok(drafts.every(d=>d.visit_code===''&&d.visit_day===''&&d.source_ref.includes('PDF page(s)')));
 assert.ok(drafts.flatMap(d=>d.fields).every(f=>!f.required&&f.source.startsWith('Page ')));
 assert.deepEqual(readDraftLibrary(JSON.stringify(draftLibrary(drafts))),drafts);

 assert.deepEqual(readDraftLibrary(JSON.stringify(drafts[0])),[drafts[0]]);
 assert.throws(()=>readDraftLibrary(JSON.stringify({format:'vilokzent-crf-library-v1',forms:[...drafts,{...drafts[0],fields:[]}]})));
});
test('Dashboard metric cards are real keyboard-accessible buttons',()=>{
 const user={id:'sample',username:'sample',full_name:'Sample',email:'sample@example.invalid',role:'Sponsor',organization:'Synthetic',status:'Active',can_access_pii:0,permissions_json:'{}',delegation_valid_from:'',delegation_valid_to:''};
 const html=renderToStaticMarkup(createElement(WorkspaceDashboard,{user,onNavigate:()=>{}}));
 for(const label of ['Active sites','Enrolled subjects','Open queries','Overdue queries'])assert.ok(html.includes('aria-label="'+label+' — view details"'));
});

import {CRF_SECTIONS,emptyBrief,guidedDrafts,recommendedSections,simpleQuestion} from '../src/lib/guidedCrf.js';
import {parseSmartFields,cleanSmartData,fieldComplete,visibleField,smartFieldPaths,pruneHidden,isSmartDefinition} from '../server/services/smartCrf.js';
import {crfDictionaryRows} from '../src/lib/crfEditor.js';
import {renameQuestion} from '../src/components/CrfQuestionEditor.js';
test('beginner guided CRF library includes all 21 selectable sections, precise user criteria and no invented thresholds',()=>{
 const brief={...emptyBrief,title:'Synthetic study',design:'Observational cohort',objectives:'Assess blood pressure and outcomes',condition:'Test condition',inclusion:'Documented diagnosis',exclusion:'Declined participation',endpoints:'Documented outcome at follow-up',reference:'P v1'};
 assert.equal(CRF_SECTIONS.length,21);
 const chosen=CRF_SECTIONS.map(s=>s.id),drafts=guidedDrafts(brief,chosen);
 assert.equal(drafts.length,21);
 assert.ok(drafts.every(d=>!fieldProblem(d.fields)&&d.visit_day===''));
 const elig=drafts.find(d=>d.code==='ELIG')!;assert.ok(elig.fields.some(f=>f.label==='Documented diagnosis'&&f.source.includes('Documented diagnosis')));
 assert.ok(!guidedDrafts({...emptyBrief,title:'Test'},['ELIG'])[0].fields.some(f=>f.key.startsWith('inclusion_')));
 assert.ok(recommendedSections(brief).includes('VITALS'));
 assert.ok(!drafts.some(d=>d.fields.some(f=>f.max!==undefined)));
 assert.deepEqual(readDraftLibrary(JSON.stringify(draftLibrary(drafts))),drafts);
 const dictionary=crfDictionaryRows(drafts);assert.ok(dictionary.some(row=>row.Variable==='bmi'&&String(row.Calculation).includes('BMI')));assert.ok(dictionary.some(row=>String(row.Variable).includes('[].')));
 assert.equal(isSmartDefinition([{key:'test',label:'Legacy',type:'number',required:true}]),false);assert.equal(isSmartDefinition(drafts[0].fields),true);
 assert.equal(simpleQuestion('Body Weight','number',[]).key,'body_weight');
 assert.equal(simpleQuestion('Body Weight','number',[simpleQuestion('Body Weight','number',[])]).key,'body_weight_2');
});
test('smart rules are shared, conditionals hide stale values, choices validate and BMI is computed from approved units',()=>{
 const fields=parseSmartFields([
 {key:'event',label:'Event?',type:'select',options:['Yes','No'],display:'radio',required:true},
 {key:'details',label:'Details',type:'text',required:true,visible_when:{field:'event',equals:'Yes'}},
 {key:'symptoms',label:'Symptoms',type:'multiselect',options:['A','B','Unknown'],required:false},
 {key:'height',label:'Height',type:'number',unit:'cm',min:1,required:false},
 {key:'weight',label:'Weight',type:'number',unit:'kg',required:false},
 {key:'bmi',label:'BMI',type:'bmi',height_key:'height',weight_key:'weight',required:false},
 {key:'medi',label:'Meds',type:'repeat',required:false,columns:[{key:'medicine',label:'Medicine',type:'text',required:true}]}]);
 assert.equal(visibleField(fields[1],{event:'No'}),false);
 assert.equal(fieldComplete(fields[1],{event:'No'}),true);
 assert.throws(()=>cleanSmartData(fields,{event:'Yes'},true),/Complete required field/);
 assert.throws(()=>cleanSmartData(fields,{event:'No',symptoms:['A','Unknown']},true),/cannot be combined/);
 assert.throws(()=>cleanSmartData(fields,{event:'No',height:0},true),/minimum/);
 assert.throws(()=>cleanSmartData(fields,{event:'No',medi:[{}]},true),/required field/);
 const out=cleanSmartData(fields,{event:'No',details:'stale',symptoms:['A','B'],height:170,weight:70,bmi:999,medi:[{medicine:'Synthetic'}]},true);
 assert.equal(out.bmi,24.2);assert.ok(!('details' in out));assert.deepEqual(out.symptoms,['A','B']);
 assert.ok(smartFieldPaths(out).includes('symptoms'));assert.ok(smartFieldPaths(out).includes('medi.0.medicine'));
 assert.deepEqual(pruneHidden(fields,{event:'No',details:'stale'}),{event:'No'});
 assert.throws(()=>parseSmartFields([fields[1],fields[0]]),/earlier unconditional/);
 assert.throws(()=>parseSmartFields([{...fields[3],max:0}]),/Minimum exceeds/);
 const renamed=renameQuestion(fields.map(f=>({...f,source:''})),0,'event_present');assert.equal(renamed[1].visible_when?.field,'event_present');
});

import {protocolAnalysis,coverageRows,templateLibrary,versionCopy,scheduleDrafts,localProposal,syntheticSample,invalidSample,simulate} from '../src/lib/crfSuper.js';
import {blankWord,blankLines} from '../src/lib/crfExports.js';
test('advanced studio: source coverage, reviewed visits, reusable templates, version copy and schedule expansion',()=>{
 const analysis=protocolAnalysis(['Primary objective: Assess age and weight. Screening visit; Day 30.','Inclusion criteria: Documented diagnosis. Primary endpoint: myocardial infarction.',''], 'test.pdf');
 assert.ok(analysis.visits.some(v=>v.code==='DAY_30'&&v.day==='30'));
 assert.equal(analysis.unreadable.length,1);assert.ok(analysis.evidence.some(e=>e.kind==='Endpoint'));
 const drafts=analysis.forms.map(c=>candidateDraft(c,'test.pdf'));
 assert.ok(coverageRows(analysis,drafts).every(r=>r.status==='Source matched'));
 assert.ok(coverageRows(analysis,[]).every(r=>r.status==='Not mapped'));
 assert.ok(templateLibrary().some(t=>t.id==='ONCO'));assert.ok(planProtocol(['RECIST 1.1 and ECOG performance status are documented.']).forms.some(f=>f.code==='ONCOLOGY'));assert.ok(templateLibrary().length>21);
 const d=drafts[0],v=versionCopy(d,[d.code,d.code+'_V2']);
 assert.equal(v.code,d.code+'_V3');assert.equal(v.source_ref,'');assert.notEqual(v.fields,d.fields);
 const scheduled=scheduleDrafts(d,[{code:'V1',day:'0',source:''},{code:'V2',day:'30',source:''}],[d.code]);
 assert.equal(scheduled.length,2);assert.notEqual(scheduled[0].code,scheduled[1].code);assert.equal(scheduled[1].visit_day,'30');assert.equal(d.visit_code,'');
 const doc=blankWord(scheduled,true);assert.equal(doc[0],0x50);assert.equal(doc[1],0x4b);
 assert.ok(blankLines(scheduled,true).some(r=>r.text.includes('[')));
});
test('advanced studio: cross-field comparison, safe BSA and sum, layout, labels, synthetic simulation, proposed changes',()=>{
 const fields=parseSmartFields([
 {key:'date1',label:'Start',type:'date',required:true,section:'Dates',width:'half',labels:{hi:'आरंभ',gu:'શરૂઆત'}},
 {key:'date2',label:'End',type:'date',required:true,compare:{field:'date1',operator:'gte'}},
 {key:'h',label:'Height',type:'number',required:true,unit:'cm'},
 {key:'w',label:'Weight',type:'number',required:true,unit:'kg'},
 {key:'bsa',label:'BSA',type:'bsa',required:true,unit:'m²',height_key:'h',weight_key:'w',formula_ref:'Approved Mosteller specification'},
 {key:'sum',label:'Component sum',type:'score',required:true,score_keys:['h','w'],formula_ref:'Synthetic arithmetic test'},
 ]).map(f=>({...f,source:''}));
 const data={date1:'2000-01-01',date2:'2000-01-02',h:170,w:70,bsa:999,sum:999};
 const cleaned=cleanSmartData(fields,data,true);assert.equal(cleaned.bsa,1.82);assert.equal(cleaned.sum,240);
 assert.throws(()=>cleanSmartData(fields,{...data,date2:'1999-01-01'},true),/Must be at least/);
 assert.throws(()=>parseSmartFields(fields.map(f=>f.key==='bsa'?{...f,formula_ref:''}:f)),/calculation reference/);
 assert.equal(simulate(fields,syntheticSample(fields)).ok,true);
 assert.equal(simulate(fields,invalidSample(fields,syntheticSample(fields))).ok,false);
 const proposal=localProposal('Add Notes as text',fields);assert.equal(proposal.fields.length,fields.length+1);assert.equal(fields.length,6);
 const renamed=localProposal('Rename Height to Body height',fields);assert.equal(renamed.fields[2].label,'Body height');
 assert.equal(fields[0].labels?.hi,'आरंभ');
 assert.throws(()=>localProposal('Remove Height',fields),/requires/);
});

import {descriptive,kaplanMeier,fisherExact,syntheticAllocation,parseSyntheticTable,crfChecks,compareCrfs,riskRows} from '../src/lib/enterpriseTools.js';
import type {PortableCrfDraft} from '../src/lib/crfEditor.js';
test('enterprise descriptive statistics use sample SD and linear quantiles',()=>{
 const d=descriptive([1,2,3,4,5]);assert.equal(d.mean,3);assert.equal(d.median,3);assert.equal(d.q1,2);assert.ok(Math.abs(d.sd!-Math.sqrt(2.5))<1e-12);
 assert.equal(descriptive([1]).sd,null);assert.throws(()=>descriptive([NaN]));assert.throws(()=>descriptive([]));
});
test('Kaplan-Meier handles tied events and censoring',()=>{
 const r=kaplanMeier([{time:1,event:true},{time:1,event:false},{time:2,event:true},{time:3,event:false}]);assert.equal(r[0]['At risk'],4);assert.equal(r[0].Survival,0.75);assert.equal(r[1]['At risk'],2);assert.equal(r[2].Survival,0.375);assert.throws(()=>kaplanMeier([{time:-1,event:true}]));
});
test('Fisher exact reproduces reference two-sided p-value',()=>{
 assert.ok(Math.abs(fisherExact(1,9,11,3).p-0.0027594561852200836)<1e-12);assert.throws(()=>fisherExact(-1,2,3,4));assert.equal(fisherExact(1,1,1,1).p,1);
});
test('synthetic allocation balances complete blocks and rejects invalid size',()=>{
 const r=syntheticAllocation(12,4,()=>0.5);assert.equal(new Set(r.map(x=>x.DemoID)).size,12);for(let b=1;b<=3;b++)assert.equal(r.filter(x=>x.Block===b&&x.Arm==='A').length,2);assert.throws(()=>syntheticAllocation(10,4));
});
test('integration preview rejects malformed and duplicate headers',()=>{
 assert.equal(parseSyntheticTable('DEMO_ID,VALUE\nDEMO-1,3').rows[0].VALUE,'3');assert.throws(()=>parseSyntheticTable('A,A\n1,2'));assert.throws(()=>parseSyntheticTable('A,B\n1'));assert.throws(()=>parseSyntheticTable('A,B\n"1",2'));
});
test('CRF amendment checks detect nested rule changes and source-linked UAT',()=>{
 const f:PortableCrfDraft={format:'vilokzent-crf-draft-v1',code:'BASE',visit_code:'V0',visit_day:'0',title:'Baseline',source_ref:'Protocol 3.1',fields:[{key:'x',label:'X',type:'number',required:true,min:0,max:10,source:'§3.1',visible_when:{field:'y',equals:'Yes'}}]};
 const rows=crfChecks([f]);assert.equal(rows.length,5);assert.equal(rows[0].Source,'§3.1');assert.equal(compareCrfs([f],[f]).length,0);
 const g=structuredClone(f);g.fields[0].visible_when!.equals='No';assert.equal(compareCrfs([f],[g])[0].Change,'Modified');assert.equal(compareCrfs([f],[])[0].Change,'Removed');
});
test('risk flags use only supplied scoped counts and configured threshold',()=>{
 const rows=riskRows([{id:'1',code:'SITE1'},{id:'2',code:'SITE2'}],[{site_id:'1',queries:4,enrolled:3}],[{site_id:'1',overdue:2}],2);assert.equal(rows[0]['Review flag'],'Review required');assert.equal(rows[1].Overdue,0);assert.throws(()=>riskRows([],[],[],0));
});
