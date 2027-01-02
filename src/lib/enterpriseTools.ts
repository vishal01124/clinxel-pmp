// Staging-only research utilities. No patient identifiers or live clinical assignments.
import type {PortableCrfDraft} from './crfEditor';

export function crfChecks(forms:PortableCrfDraft[]){
 const rows:Record<string,string>[]=[];
 for(const form of forms)for(const f of form.fields){
  const base={Form:form.code,Visit:form.visit_code,Variable:f.key,Source:f.source||form.source_ref||'CONFIRM SOURCE'};
  const add=(check:string,steps:string,expected:string)=>rows.push({...base,Check:check,Steps:steps,Expected:expected,Result:'Not run'});
  add('Valid entry','Enter a protocol-consistent value','Value accepted and retained after save/reopen');
  if(f.required)add('Required field','Leave blank and attempt submission','Missing required value flagged');
  if(f.min!==undefined)add('Lower bound','Enter a value below '+f.min,'Invalid value flagged');
  if(f.max!==undefined)add('Upper bound','Enter a value above '+f.max,'Invalid value flagged');
  if(f.integer)add('Integer','Enter a fractional value','Invalid value flagged');
  if(f.options?.length)add('Controlled options','Check every allowed option and attempt unsupported value','Only defined options accepted');
  if(f.visible_when)add('Visibility','Change '+f.visible_when.field+' between matching and nonmatching values','Field shown only when condition met; hidden data handled per reviewed rule');
  if(f.compare)add('Cross-field check','Enter value conflicting with '+f.compare.field,'Inconsistency flagged');
  if(['bmi','bsa','score'].includes(f.type))add('Derived value','Compare reference calculation with rendered result','Matches independently verified formula');
  if(f.type==='repeat')add('Repeating rows','Add, edit and remove a synthetic row','Correct rows retained and audit reviewed');
 }
 return rows;
}
export function compareCrfs(before:PortableCrfDraft[],after:PortableCrfDraft[]){
 const flatten=(forms:PortableCrfDraft[])=>new Map(forms.flatMap(f=>f.fields.map(v=>[f.code+' / '+f.visit_code+' / '+v.key,v] as const)));
 const a=flatten(before),b=flatten(after);
 const normalize=(v:any):any=>Array.isArray(v)?v.map(normalize):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,normalize(v[k])])):v;
 return [...new Set([...a.keys(),...b.keys()])].sort().flatMap(k=>{
 const old=a.get(k),next=b.get(k);if(old&&next&&JSON.stringify(normalize(old))===JSON.stringify(normalize(next)))return [];
 return [{Variable:k,Change:!old?'Added':!next?'Removed':'Modified',Before:old?JSON.stringify(old):'',After:next?JSON.stringify(next):''}];
 });
}
export function descriptive(values:number[]){
 if(!values.length||values.some(v=>!Number.isFinite(v)||Math.abs(v)>1e12))throw Error('Enter finite synthetic observations (absolute value at most 1e12).');
 const x=[...values].sort((a,b)=>a-b),n=x.length,mean=x.reduce((a,b)=>a+b,0)/n;
 const quant=(p:number)=>{const i=(n-1)*p,j=Math.floor(i);return x[j]+(x[Math.min(j+1,n-1)]-x[j])*(i-j)};
 return {n,mean,sd:n>1?Math.sqrt(x.reduce((s,v)=>s+(v-mean)**2,0)/(n-1)):null,median:quant(.5),q1:quant(.25),q3:quant(.75),min:x[0],max:x[n-1]};
}
export type SurvivalObservation={time:number;event:boolean};
export function kaplanMeier(x:SurvivalObservation[]){
 if(!x.length||x.length>10000||x.some(r=>!Number.isFinite(r.time)||r.time<0||typeof r.event!=='boolean'))throw Error('Use 1–10,000 synthetic time/event observations with nonnegative time.');
 const grouped=new Map<number,{events:number;censored:number}>();
 for(const r of x){const g=grouped.get(r.time)||{events:0,censored:0};r.event?g.events++:g.censored++;grouped.set(r.time,g)}
 let risk=x.length,survival=1;
 return [...grouped.entries()].sort((a,b)=>a[0]-b[0]).map(([time,g])=>{survival*=1-g.events/risk;const row={Time:time,'At risk':risk,Events:g.events,Censored:g.censored,Survival:survival};risk-=g.events+g.censored;return row});
}
export function fisherExact(a:number,b:number,c:number,d:number){
 const v=[a,b,c,d],n=a+b+c+d;if(v.some(x=>!Number.isInteger(x)||x<0)||n<1||n>10000)throw Error('Enter nonnegative integer counts, total 1–10,000.');
 const r=a+b,k=a+c,lo=Math.max(0,r-(n-k)),hi=Math.min(r,k);
 const fact=[0];for(let i=1;i<=n;i++)fact.push(fact[i-1]+Math.log(i));
 const choose=(n:number,k:number)=>fact[n]-fact[k]-fact[n-k];
 const logp=(x:number)=>choose(k,x)+choose(n-k,r-x)-choose(n,r),observed=logp(a);
 let p=0;for(let x=lo;x<=hi;x++){const l=logp(x);if(l<=observed+1e-9)p+=Math.exp(l)}
 return {p:Math.min(1,p),riskA:r?a/r:null,riskB:c+d?c/(c+d):null};
}
export function syntheticAllocation(n:number,block:number,random:()=>number=Math.random){
 if(!Number.isInteger(n)||n<2||n>500||!Number.isInteger(block)||block<2||block>20||block%2||n%block)throw Error('Use 2–500 demo records and an even block size 2–20 dividing the total.');
 const rows:{DemoID:string;Arm:string;Block:number}[]=[];
 for(let offset=0;offset<n;offset+=block){const arms:string[]=Array.from({length:block},(_,i)=>i<block/2?'A':'B');for(let i=block-1;i>0;i--){const j=Math.min(i,Math.floor(random()*(i+1)));[arms[i],arms[j]]=[arms[j],arms[i]]}arms.forEach((Arm,i)=>rows.push({DemoID:'DEMO-'+String(offset+i+1).padStart(3,'0'),Arm,Block:offset/block+1}));}
 return rows;
}
export function parseSyntheticTable(raw:string){
 if(raw.length>500000)throw Error('Synthetic CSV maximum 500 KB.');
 // Strict comma-separated numeric/identifier sandbox, not a general-purpose CSV parser.
 const lines=raw.trim().split(/\r?\n/).filter(x=>x.trim()),header=lines.shift()?.split(',').map(x=>x.trim())||[];
 if(header.length<2||header.length>50||new Set(header).size!==header.length||header.some(x=>!/^([A-Za-z][A-Za-z0-9_]{0,39})$/.test(x)))throw Error('Use unique variable headers (letters, digits, underscores).');
 if(lines.length>10000)throw Error('Maximum 10,000 synthetic rows.');
 return {header,rows:lines.map((line,i)=>{const cells=line.split(',').map(x=>x.trim());if(cells.length!==header.length||cells.some(x=>/["\r\n]/.test(x)))throw Error('Malformed row '+(i+2)+'; quoted CSV is not supported in this sandbox.');return Object.fromEntries(header.map((h,j)=>[h,cells[j]]))})};
}
export function riskRows(sites:Record<string,any>[],stats:Record<string,any>[],overdue:Record<string,any>[],threshold:number){
 if(!Number.isInteger(threshold)||threshold<1)throw Error('Set a positive whole-number review threshold.');
 return sites.map(s=>{const x=stats.find(r=>r.site_id===s.id)||{},o=overdue.find(r=>r.site_id===s.id)||{},q=Number(x.queries||0),late=Number(o.overdue||0);return {Site:s.code,Enrolled:Number(x.enrolled||0),Queries:q,Overdue:late,'Review flag':late>=threshold?'Review required':'Below selected threshold'};});
}
