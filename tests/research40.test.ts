import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseSyntheticCsv,runAnalysis} from '../src/lib/research40.js';
import {demoSheets,analysisRows} from '../src/lib/demoSnapshot.js';
import {operational40} from '../src/lib/operational40.js';
import {chartWorkbook} from '../src/lib/operationalReport.js';
const close=(actual:unknown,expected:number)=>assert.ok(typeof actual==='number'&&Math.abs(actual-expected)<1e-7,String(actual)+' != '+expected);
test('synthetic CSV accepts quoting and missing observations; rejects duplicates and ragged records',()=>{
 const data=parseSyntheticCsv('ID,group,value\r\n1,"A, B",1\r\n2,"said ""yes""",\r\n3,A,3');
 assert.equal(data.rows[0].group,'A, B');assert.equal(data.rows[1].group,'said "yes"');assert.equal(data.rows[1].value,null);
 assert.throws(()=>parseSyntheticCsv('ID,x\n1,1\n1,2'),/duplicate/);
 assert.throws(()=>parseSyntheticCsv('ID,x\n1,1,2'),/rectangular/);
 assert.throws(()=>parseSyntheticCsv('ID,x\n1,"unclosed'),/Unclosed/);
});
test('independent reference calculations (SciPy 1.14 and hand-checkable fixtures)',()=>{
 const rows=[1,2,3,4,5,7,8,9].map((x,i)=>({x,y:[2,4,5,8,8,12,15,17][i],g:i<5?'A':'B'}));
 const sum=runAnalysis(rows,'summary','x');close(sum.statistics.mean,4.875);close(sum.statistics.median,4.5);close(sum.statistics.q1,2.75);
 const w=runAnalysis(rows,'welch','x','g'),t=runAnalysis(rows,'student','x','g'),p=runAnalysis(rows,'paired','x','y'),a=runAnalysis(rows,'anova','x','g'),c=runAnalysis(rows,'pearson','x','y'),s=runAnalysis(rows,'spearman','x','y'),l=runAnalysis(rows,'regression','x','y');
 close(w.statistics.p,0.0016502461977637177);close(t.statistics.p,0.0028771877516310307);close(p.statistics.p,0.0027564059905230177);close(a.statistics.p,Number(t.statistics.p));close(c.statistics.correlation,0.9919559888168286);close(s.statistics.correlation,0.994029797389);close(l.statistics.rSquared,Number(c.statistics.correlation)**2);
 assert.throws(()=>runAnalysis([{x:2,y:1},{x:2,y:2},{x:2,y:3}],'pearson','x','y'),/Constant/);
 assert.throws(()=>runAnalysis([{x:null},{x:'bad'}],'summary','x'),/No valid/);
 const excluded=runAnalysis([{x:1},{x:null},{x:'bad'}],'summary','x');assert.equal(excluded.n,1);assert.equal(excluded.excluded,2);
 const table=Array.from({length:24},(_,i)=>({x:i<10?'A':'B',y:i<1||i>=10&&i<21?'Yes':'No'}));close(runAnalysis(table,'fisher','x','y').statistics.p,0.002759456185);
});
test('coded workbook reconciles form filters, freezes and filters headers, never exports formulas',()=>{
 const snapshot={study:'VZ-DEMO-CARDIO',dataset:'fixture',asOf:'2026-12-31',rows:[{participant:'P1',site:'A',form:'BASE',visit:'V0',version:1,status:'Attested',verified:true,fields:{age:42,category:'=text'}},{participant:'P2',site:'B',form:'BASE',visit:'V0',version:1,status:'Draft',verified:false,fields:{age:null,category:'B'}}]};
 const filtered=demoSheets(snapshot,'A');assert.equal(filtered.find(s=>s.name==='BASE')?.rows.length,1);assert.equal(analysisRows(snapshot,'BASE').rows.length,1);
 const bytes=chartWorkbook(filtered);const xml=new TextDecoder().decode(bytes);assert.ok(xml.includes('autoFilter ref='));assert.ok(xml.includes('state="frozen"'));assert.ok(xml.includes('=text'));assert.ok(!xml.includes('<f>'));
});
test('operational score, alerts and forecast respect missing denominators',()=>{
 const data={study:{target:100},sponsor:true,sites:[{status:'Active'}],stats:{enrolled:50,submitted:20,sdv:10,verified:5,queries:4},overdue:[{overdue:2}],operationsStats:{overdue:3,awaiting_review:1},trend:[{month:'2026-08',enrolled:5},{month:'2026-09',enrolled:15},{month:'2026-10',enrolled:15},{month:'2026-11',enrolled:15}]};
 const d=operational40(data,new Date('2026-12-15'));assert.equal(d.score,55);assert.equal(d.forecast?.monthsToTarget,4);assert.equal(operational40({...data,stats:{...data.stats,submitted:0}}).score,null);
 assert.equal(operational40({...data,trend:[{month:'2026-11',enrolled:1}]}).forecast,null);
});
