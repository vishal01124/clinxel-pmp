import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtureRows,definitions,stable,demoAccounts} from '../scripts/demo-fixtures';
test('five independent synthetic studies contain 50 participants, complete/partial/blank EDC, and no direct identifiers',()=>{
 const r=fixtureRows();
 assert.equal(r.studies.length,5);assert.equal(r.subjects.length,250);assert.equal(r.entries.length,1750);assert.equal(r.entry_versions.length,1750);
 assert.equal(demoAccounts.length,10);
 for(const st of definitions){const id=stable(st.code),subjects=r.subjects.filter(x=>x.study_id===id);
  assert.equal(subjects.length,50);assert.equal(subjects.filter(x=>x.status==='Completed').length,25);assert.equal(subjects.filter(x=>x.status==='Screened').length,5);
  assert.equal(r.forms.filter(x=>x.study_id===id).length,7);
  assert.equal(r.sites.filter(x=>x.study_id===id).length,2);
  assert.equal(r.operations.filter(x=>x.study_id===id).length,24);
  for(const sub of subjects){const entries=r.entries.filter(x=>x.subject_id===sub.id);assert.equal(entries.length,7);if(sub.status==='Screened')assert.ok(entries.every(x=>x.status==='Draft'&&Object.keys(x.data).length===0));if(sub.status==='Completed')assert.ok(entries.every(x=>x.status==='Attested'&&x.verified&&Object.values(x.sdv).every((v:any)=>v.status==='Verified'&&v.revision===1)));assert.ok(!Object.hasOwn(sub,'name'));}
 }
});
