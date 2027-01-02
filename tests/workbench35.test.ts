import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileSynthetic,findEvidence,selectEvidence} from '../src/lib/workbench35';
import {ocrScale} from '../src/lib/protocolOcr';
import {ROLE_NAV} from '../src/lib/workspace';
const header='DEMO_ID,VISIT,TEST_CODE,RESULT,UNIT\n';
test('V3.5 reconciliation distinguishes matches, missing, duplicates, unit, blank and value mismatch',()=>{
 const edc=header+'DEMO-1,V0,A,1,U\nDEMO-2,V0,A,2,U\nDEMO-3,V0,A,3,U\nDEMO-4,V0,A,4,U\nDEMO-5,V0,A,5,U\nDEMO-6,V0,A,6,U\nDEMO-6,V0,A,6,U\nDEMO-7,V0,A,,U';
 const feed=header+'DEMO-1,V0,A,1,U\nDEMO-2,V0,A,22,U\nDEMO-3,V0,A,3,X\nDEMO-5,V0,A,5,U\nDEMO-6,V0,A,6,U\nDEMO-7,V0,A,7,U\nDEMO-8,V0,A,8,U';
 assert.deepEqual(reconcileSynthetic(edc,feed).map(x=>x.Status),['Matched','Value mismatch','Unit mismatch','Missing in external','Matched','Duplicate key','Incomplete value','Missing in EDC']);
 assert.equal(reconcileSynthetic(edc,feed)[5].EDCRows,2);
});
test('reject unexpected columns, non-demo identifiers, malformed records',()=>{
 assert.throws(()=>reconcileSynthetic(header+'REAL-1,V0,A,1,U',header),/Invalid synthetic/);
 assert.throws(()=>reconcileSynthetic('DEMO_ID,TEST_CODE\nDEMO-1,A',header),/exactly/);
 assert.throws(()=>reconcileSynthetic(header+'DEMO-1,V0,A,1',header),/Malformed/);
});
test('source ranking uses verbatim excerpts and rejects nonexistent or malformed AI references',()=>{
 const passages=findEvidence('Screening requires documented consent.\nFollow-up visits are scheduled monthly.\nAE reporting instructions.','when are follow-up visits?');
 assert.equal(passages[0].text,'Follow-up visits are scheduled monthly.');
 assert.deepEqual(selectEvidence(JSON.stringify([passages[0].id]),passages),[passages[0]]);
 assert.throws(()=>selectEvidence('[999]',passages),/invalid/);
 assert.throws(()=>selectEvidence('{"answer":"invented"}',passages),/invalid/);
 assert.deepEqual(findEvidence('baseline exam','what is the'),[]);
});
test('OCR rendering respects memory bound and rejects invalid page dimensions',()=>{
 const s=ocrScale(5000,9000);assert.ok(5000*9000*s*s<=9000000);assert.ok(9000*s<=3600);assert.throws(()=>ocrScale(-1,2));
});
test('only sponsor and system admin see the legacy intelligent workbench',()=>{
 for(const [role,nav] of Object.entries(ROLE_NAV))assert.equal(nav.includes('intelligent'),['Sponsor','System Administrator'].includes(role));
});
