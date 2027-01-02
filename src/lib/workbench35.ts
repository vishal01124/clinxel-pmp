import {parseSyntheticTable} from './enterpriseTools';

export const reconciliationColumns=['DEMO_ID','VISIT','TEST_CODE','RESULT','UNIT'] as const;
export const reconciliationStates=['Matched','Value mismatch','Unit mismatch','Missing in EDC','Missing in external','Duplicate key','Incomplete value'] as const;
type State=typeof reconciliationStates[number];
type Entry=Record<typeof reconciliationColumns[number],string>;
export type ReconciliationRow={Subject:string;Visit:string;Test:string;EDC:string;External:string;EDCUnit:string;ExternalUnit:string;EDCRows:number;ExternalRows:number;Status:State};
function parse(raw:string){
 const {header,rows}=parseSyntheticTable(raw.replace(/^\uFEFF/,''));
 if(header.length!==reconciliationColumns.length||reconciliationColumns.some(k=>!header.includes(k)))throw Error('Use exactly DEMO_ID,VISIT,TEST_CODE,RESULT,UNIT columns.');
 return rows.map((r,i)=>{
  if(!/^DEMO-[0-9]{1,8}$/.test(r.DEMO_ID)||!/^[-A-Za-z0-9_]{1,40}$/.test(r.VISIT)||!/^[-A-Za-z0-9_]{1,40}$/.test(r.TEST_CODE))throw Error('Invalid synthetic ID, visit or test code in row '+(i+2)+'.');
  if(r.RESULT.length>120||r.UNIT.length>40||/[\x00-\x1f]/.test(r.RESULT+r.UNIT))throw Error('Invalid or oversized result in row '+(i+2)+'.');
  return r as Entry;
 });
}
function index(rows:Entry[]){
 const result=new Map<string,Entry[]>();
 for(const row of rows){const k=[row.DEMO_ID,row.VISIT,row.TEST_CODE].join('|'); const matches=result.get(k)||[];matches.push(row);result.set(k,matches)}
 return result;
}
export function reconcileSynthetic(edc:string,external:string):ReconciliationRow[]{
 const a=index(parse(edc)),b=index(parse(external));
 return [...new Set([...a.keys(),...b.keys()])].sort().map(key=>{
  const left=a.get(key)||[],right=b.get(key)||[], x=left[0],y=right[0];
  const [Subject,Visit,Test]=key.split('|');
  const Status:State=left.length>1||right.length>1?'Duplicate key':!x?'Missing in EDC':!y?'Missing in external':!x.RESULT||!y.RESULT?'Incomplete value':x.UNIT!==y.UNIT?'Unit mismatch':x.RESULT!==y.RESULT?'Value mismatch':'Matched';
  return {Subject,Visit,Test,EDC:left.length===1?x.RESULT:'',External:right.length===1?y.RESULT:'',EDCUnit:left.length===1?x.UNIT:'',ExternalUnit:right.length===1?y.UNIT:'',EDCRows:left.length,ExternalRows:right.length,Status};
 });
}
export type Evidence={id:number;text:string;score:number};
const stop=new Set(['what','when','where','which','does','from','with','this','that','have','will','the','and','for','how','are','any','about','please','can','is','of','to','in','a']);
export function findEvidence(source:string,question:string):Evidence[]{
 if(source.length>120000||question.length>500)throw Error('Limit source to 120,000 characters and question to 500 characters.');
 const tokens=[...new Set((question.toLowerCase().match(/[a-z0-9]+/g)||[]).filter(t=>!stop.has(t)))];
 if(!tokens.length)return [];
 // Bounded, deterministic retrieval; preserves verbatim passages rather than inventing answers.
 const chunks=source.split(/\n+/).flatMap(line=>line.match(/.{1,650}(?:\s|$)|.{1,650}/g)||[]).map(s=>s.trim()).filter(Boolean);
 return chunks.map((text,i)=>{const words=new Set(text.toLowerCase().match(/[a-z0-9]+/g)||[]);return {id:i+1,text,score:tokens.filter(t=>words.has(t)).length}}).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.id-b.id).slice(0,8);
}
export function selectEvidence(raw:string,candidates:Evidence[]):Evidence[]{
 const ids:unknown=JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*/i,'').replace(/\x60{3}$/,'').trim());
 if(!Array.isArray(ids)||ids.length>8||ids.some(id=>!Number.isInteger(id)||!candidates.some(c=>c.id===id)))throw Error('Model returned invalid source references.');
 return [...new Set(ids as number[])].map(id=>candidates.find(c=>c.id===id)!);
}
