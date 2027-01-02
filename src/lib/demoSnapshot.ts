import type {Cell,DataRow} from './research40';
import type {ChartSheet} from './operationalReport';
export type DemoRecord={participant:string;site:string;form:string;visit:string;version:number;status:string;verified:boolean;fields:Record<string,Cell>};
export type DemoSnapshot={study:string;dataset:string;asOf:string;rows:DemoRecord[]};
export const isFixtureStudy=(s:any)=>s?.sponsor_id==='673f9ee4-274f-413e-9060-65ed0d041486'&&['VZ-DEMO-CARDIO','VZ-DEMO-DIAB','VZ-DEMO-ONC','VZ-DEMO-RESP','VZ-DEMO-NEURO'].includes(s.code);
export function demoSheets(snapshot:DemoSnapshot,site='',visit='',form=''):ChartSheet[]{
 const selected=snapshot.rows.filter(r=>(!site||r.site===site)&&(!visit||r.visit===visit)&&(!form||r.form===form)),forms=[...new Set(selected.map(r=>r.form))].sort(),dictionary:Record<string,unknown>[]=[],recon:Record<string,unknown>[]=[],sheets:ChartSheet[]=[];
 for(const f of forms){const records=selected.filter(r=>r.form===f),keys=[...new Set(records.flatMap(r=>Object.keys(r.fields)))].sort(),cols=['Participant','Site','Visit','Version','Fixture status','Fixture verified',...keys.map(k=>'CRF '+k)];
 const rows=records.map(r=>({'Participant':r.participant,'Site':r.site,'Visit':r.visit,'Version':r.version,'Fixture status':r.status,'Fixture verified':r.verified?'Yes':'No',...Object.fromEntries(keys.map(k=>['CRF '+k,r.fields[k]??null]))}));
 recon.push({Form:f,Records:rows.length,Participants:new Set(records.map(r=>r.participant)).size,Attested:records.filter(r=>r.status==='Attested').length});
 for(const k of keys){const values=records.map(r=>r.fields[k]).filter(v=>v!=null);dictionary.push({Form:f,Field:k,Type:values.length?values.every(v=>typeof v==='number')?'Numeric':'Predefined category':'Unavailable',Observed:values.length,Missing:records.length-values.length})}
 sheets.push({name:f,columns:cols,rows});}
 const bySite=[...new Set(selected.map(r=>r.site))].map(Site=>({Site,Participants:new Set(selected.filter(r=>r.site===Site).map(r=>r.participant)).size,Records:selected.filter(r=>r.site===Site).length}));
 return [{name:'Export metadata',columns:['Metric','Value'],rows:[{Metric:'Study',Value:snapshot.study},{Metric:'Dataset',Value:snapshot.dataset},{Metric:'Snapshot UTC',Value:snapshot.asOf},{Metric:'Scope',Value:'Original immutable fixture revisions only; no current operational records'},{Metric:'Site filter',Value:site||'All'},{Metric:'Visit filter',Value:visit||'All'},{Metric:'Form filter',Value:form||'All'},{Metric:'Source rows',Value:snapshot.rows.length},{Metric:'Selected rows',Value:selected.length},{Metric:'Privacy',Value:'Synthetic only; free text, dates and nested/repeated fields excluded'}]},
 {name:'Coded participants',columns:['Participant','Site'],rows:[...new Map(selected.map(r=>[r.participant,{Participant:r.participant,Site:r.site}])).values()]},
 {name:'Reconciliation',columns:['Form','Records','Participants','Attested'],rows:recon},
 {name:'Site counts',columns:['Site','Participants','Records'],rows:bySite,chart:{title:'Synthetic coded participants by site',category:'Site',series:['Participants']}},
 ...sheets,{name:'Data dictionary',columns:['Form','Field','Type','Observed','Missing'],rows:dictionary}];
}
export function analysisRows(snapshot:DemoSnapshot,form:string,site='',verifiedOnly=true):{columns:string[];rows:DataRow[]}{
 const records=snapshot.rows.filter(r=>r.form===form&&(!site||r.site===site)&&(!verifiedOnly||r.status==='Attested'&&r.verified)),keys=[...new Set(records.flatMap(r=>Object.keys(r.fields)))].sort();
 return {columns:keys,rows:records.map(r=>Object.fromEntries(keys.map(k=>[k,r.fields[k]??null])))};
}
