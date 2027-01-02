/** Exploratory synthetic analysis. No automatic hypothesis selection or imputation. */
import {ibeta} from './advancedStudy';
export type Cell=string|number|null;
export type DataRow=Record<string,Cell>;
export type Method='summary'|'frequency'|'welch'|'student'|'paired'|'anova'|'pearson'|'spearman'|'regression'|'fisher';
export const methods:Record<Method,string>={summary:'Numerical descriptive statistics',frequency:'Categorical frequency',welch:'Welch independent t-test',student:'Pooled independent t-test',paired:'Paired t-test',anova:'One-way ANOVA',pearson:'Pearson correlation',spearman:'Spearman rank correlation',regression:'Simple linear regression',fisher:"Fisher exact test (2 × 2)"};
const mean=(x:number[])=>x.reduce((a,b)=>a+b,0)/x.length;
const variance=(x:number[])=>{const m=mean(x);return x.length>1?x.reduce((a,b)=>a+(b-m)**2,0)/(x.length-1):null};
const quantile=(x:number[],p:number)=>{const s=[...x].sort((a,b)=>a-b),i=(s.length-1)*p,j=Math.floor(i);return s[j]+(s[Math.min(j+1,s.length-1)]-s[j])*(i-j)};
const finite=(v:Cell|undefined)=>v==null||String(v).trim()===''||!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(String(v).trim())||!Number.isFinite(Number(v))||Math.abs(Number(v))>1e8?null:Number(v);
const category=(v:Cell|undefined)=>v==null||String(v).trim()===''?null:String(v).trim();
function ensure(ok:unknown,message:string):asserts ok{if(!ok)throw Error(message)}
const pT=(t:number,df:number)=>ibeta(df/(df+t*t),df/2,.5);
function critical(df:number){let lo=0,hi=15;for(let i=0;i<70;i++){const mid=(lo+hi)/2;if(pT(mid,df)>.05)lo=mid;else hi=mid}return (lo+hi)/2}
const summarize=(x:number[])=>{
 const n=x.length;ensure(n>0,'No valid numeric observations.');const m=mean(x),v=variance(x),se=v==null?null:Math.sqrt(v/n),q1=quantile(x,.25),q3=quantile(x,.75),counts=new Map<number,number>();
 for(const a of x)counts.set(a,(counts.get(a)||0)+1);const maxFreq=Math.max(...counts.values()),modes=[...counts].filter(([,c])=>c===maxFreq).map(([a])=>a).sort((a,b)=>a-b);
 return {n,mean:m,median:quantile(x,.5),mode:maxFreq>1?modes.join(', '):'No repeated value',variance:v,sd:v==null?null:Math.sqrt(v),se,min:Math.min(...x),max:Math.max(...x),range:Math.max(...x)-Math.min(...x),q1,q3,iqr:q3-q1,ci95Lower:se==null?null:m-critical(n-1)*se,ci95Upper:se==null?null:m+critical(n-1)*se};
};
function ranks(x:number[]){const sorted=x.map((v,i)=>({v,i})).sort((a,b)=>a.v-b.v),out=Array(x.length).fill(0);for(let i=0;i<sorted.length;){let j=i+1;while(j<sorted.length&&sorted[j].v===sorted[i].v)j++;for(let k=i;k<j;k++)out[sorted[k].i]=(i+j+1)/2;i=j}return out}
const logChoose=(n:number,k:number)=>{if(k<0||k>n)return -Infinity;let v=0;for(let i=1;i<=Math.min(k,n-k);i++)v+=Math.log(n-i+1)-Math.log(i);return v};
export type Analysis={method:Method,total:number,n:number,excluded:number,statistics:Record<string,Cell>,groups:{Group:string;N:number;Mean?:number;SD?:number;Percent?:number}[],note:string,points:{x:number;y:number}[]};
export function runAnalysis(rows:DataRow[],method:Method,x:string,y=''):Analysis{
 ensure(rows.length>0&&rows.length<=3000,'Use 1–3000 observations.');ensure(x&&Object.prototype.hasOwnProperty.call(rows[0],x),'Select a valid first variable.');
 if(!['summary','frequency'].includes(method))ensure(y&&y!==x&&Object.prototype.hasOwnProperty.call(rows[0],y),'Select two distinct variables.');
 let n=0,statistics:Record<string,Cell>={},groups:Analysis['groups']=[],points:Analysis['points']=[],note='';
 if(method==='summary'){const a=rows.flatMap(r=>{const v=finite(r[x]);return v==null?[]:[v]});n=a.length;statistics=summarize(a);note='Sample SD and t-based 95% mean CI. Blank and nonnumeric observations excluded. CI assumes independent observations.'}
 else if(method==='frequency'){const m=new Map<string,number>();for(const r of rows){const v=category(r[x]);if(v!=null)m.set(v,(m.get(v)||0)+1)}n=[...m.values()].reduce((a,b)=>a+b,0);ensure(n>0&&m.size<=50,'Require 1–50 observed categories.');groups=[...m].map(([Group,N])=>({Group,N,Percent:100*N/n}));statistics={categories:m.size};note='Percent denominator is nonmissing observations.'}
 else if(['welch','student','anova'].includes(method)){
 const m=new Map<string,number[]>();for(const r of rows){const v=finite(r[x]),g=category(r[y]);if(v!=null&&g!=null){const a=m.get(g)||[];a.push(v);m.set(g,a)}}const aa=[...m.values()];n=aa.reduce((a,b)=>a+b.length,0);
 ensure(aa.length>=2&&aa.length<=20&&aa.every(a=>a.length>=2),'Each group needs at least two numeric observations; maximum 20 groups.');
 groups=[...m].map(([Group,a])=>({Group,N:a.length,Mean:mean(a),SD:Math.sqrt(variance(a)!)}));
 if(method==='anova'){const avg=mean(aa.flat()),between=aa.reduce((s,a)=>s+a.length*(mean(a)-avg)**2,0),within=aa.reduce((s,a)=>s+(a.length-1)*variance(a)!,0),df1=aa.length-1,df2=n-aa.length;
 ensure(within>0,'Within-group variance is zero. ANOVA is undefined.');const F=(between/df1)/(within/df2);statistics={F,df1,df2,p:ibeta(df2/(df2+df1*F),df2/2,df1/2),etaSquared:between/(between+within)};note='Independent groups, approximately normal residuals and comparable variances; omnibus result only, no post-hoc comparisons.'}
 else{ensure(aa.length===2,'Select exactly two groups for an independent t-test.');const [a,b]=aa,va=variance(a)!,vb=variance(b)!,pooled=((a.length-1)*va+(b.length-1)*vb)/(n-2),s1=va/a.length,s2=vb/b.length,df=method==='student'?n-2:(s1+s2)**2/(s1*s1/(a.length-1)+s2*s2/(b.length-1)),se=Math.sqrt(method==='student'?pooled*(1/a.length+1/b.length):s1+s2);
 ensure(se>0&&Number.isFinite(df),'Zero variance or undefined degrees of freedom.');const diff=mean(a)-mean(b),t=diff/se,c=critical(df);statistics={difference:diff,t,df,p:pT(t,df),ci95Lower:diff-c*se,ci95Upper:diff+c*se};note='Difference is first displayed group minus second. Independent observations; '+(method==='student'?'equal population variances assumed.':'unequal variances allowed.')+' Review distribution and outliers.'}
 }else if(method==='fisher'){
 const pairs=rows.flatMap(r=>{const a=category(r[x]),b=category(r[y]);return a==null||b==null?[]:[[a,b]]});n=pairs.length;const xs=[...new Set(pairs.map(p=>p[0]))],ys=[...new Set(pairs.map(p=>p[1]))];ensure(xs.length===2&&ys.length===2,'Each variable must contain exactly two observed categories.');
 const [a,b,c,d]=xs.flatMap(i=>ys.map(j=>pairs.filter(p=>p[0]===i&&p[1]===j).length)),r=a+b,k=a+c,logP=(i:number)=>logChoose(k,i)+logChoose(n-k,r-i)-logChoose(n,r),limit=logP(a);let p=0;
 for(let i=Math.max(0,r-(n-k));i<=Math.min(r,k);i++){const l=logP(i);if(l<=limit+1e-10)p+=Math.exp(l)}
 statistics={[xs[0]+' / '+ys[0]]:a,[xs[0]+' / '+ys[1]]:b,[xs[1]+' / '+ys[0]]:c,[xs[1]+' / '+ys[1]]:d,oddsRatio:b*c===0?null:a*d/(b*c),p:Math.min(1,p)};note='Two-sided exact probability test, independent observations. Odds ratio undefined when denominator is zero; no correction applied.';
 }else{
 const pairs=rows.flatMap(r=>{const a=finite(r[x]),b=finite(r[y]);return a==null||b==null?[]:[{x:a,y:b}]});n=pairs.length;ensure(n>=3,'At least three complete numeric pairs are required.');points=pairs;
 let a=pairs.map(p=>p.x),b=pairs.map(p=>p.y);
 if(method==='paired'){const dif=a.map((v,i)=>v-b[i]),s=summarize(dif),se=s.se;ensure(se!=null&&se>0,'All paired differences are constant.');const t=s.mean/se,df=n-1;statistics={difference:s.mean,t,df,p:pT(t,df),ci95Lower:s.ci95Lower,ci95Upper:s.ci95Upper};note='Pairing by row, first variable minus second. Independent, approximately normally distributed differences.'}
 else{if(method==='spearman'){a=ranks(a);b=ranks(b)}const va=variance(a)!,vb=variance(b)!;ensure(va>0&&vb>0,'Constant variable: correlation/regression undefined.');const ma=mean(a),mb=mean(b),cov=a.reduce((s,v,i)=>s+(v-ma)*(b[i]-mb),0)/(n-1),r=Math.max(-1,Math.min(1,cov/Math.sqrt(va*vb))),p=Math.abs(r)>=1?0:pT(r*Math.sqrt((n-2)/(1-r*r)),n-2);
 if(method==='regression'){const slope=cov/va,intercept=mb-slope*ma,ss=a.reduce((s,v,i)=>s+(b[i]-intercept-slope*v)**2,0),se=Math.sqrt(ss/(n-2)/((n-1)*va)),c=critical(n-2);statistics={slope,intercept,rSquared:r*r,p,ci95Lower:slope-c*se,ci95Upper:slope+c*se};note='Outcome is the second variable. Ordinary least squares; independent observations, linearity, normal/homoscedastic residuals for inference.'}
 else{statistics={correlation:r,p};note=method==='spearman'?'Average ranks for ties; approximate two-sided t-based p-value, not exact.':'Pearson product-moment correlation; two-sided t test assumes independent bivariate normal pairs.'}
 }
 }
 ensure(Object.values(statistics).every(v=>typeof v!=='number'||Number.isFinite(v)),'Numerical calculation did not converge or returned an undefined value.');
 return {method,total:rows.length,n,excluded:rows.length-n,statistics,groups,note,points};
}
/** Exact CSV grammar for small synthetic rectangular data; preserves quoted commas/newlines. */
export function parseSyntheticCsv(text:string):{columns:string[];rows:DataRow[]}{
 ensure(text.length<=2_000_000,'CSV exceeds the 2 MB limit.');const a:string[][]=[];let row:string[]=[],cell='',quoted=false,closed=false;const flush=()=>{row.push(cell);cell='';closed=false};const finish=()=>{flush();if(row.some(v=>v.trim()!==''))a.push(row);row=[]};
 const src=text.replace(/^\uFEFF/,'');for(let i=0;i<src.length;i++){const c=src[i];if(quoted){if(c==='"'){if(src[i+1]==='"'){cell+='"';i++}else{quoted=false;closed=true}}else cell+=c;continue}if(c===','){flush();continue}if(c==='\r'||c==='\n'){if(c==='\r'&&src[i+1]==='\n')i++;finish();continue}ensure(!closed,'Unexpected character after a quoted field.');if(c==='"'){ensure(cell==='','Quote inside an unquoted field.');quoted=true}else cell+=c}ensure(!quoted,'Unclosed quoted field.');if(cell.length||row.length||closed)finish();
 const columns=(a.shift()||[]).map(c=>c.trim());ensure(columns.length>=2&&columns.length<=80&&new Set(columns).size===columns.length&&columns.every(c=>c&&c.length<=100),'Require 2–80 unique nonempty column names.');ensure(a.length>=1&&a.length<=3000&&a.every(r=>r.length===columns.length),'Require 1–3000 rectangular data rows.');const ids=new Set<string>();const rows=a.map((r,i)=>{const id=r[0].trim();ensure(id&&!ids.has(id),'Blank or duplicate coded ID on data row '+(i+1)+'.');ids.add(id);return Object.fromEntries(columns.map((c,j)=>[c,r[j].trim()||null]))});return {columns,rows};
}
