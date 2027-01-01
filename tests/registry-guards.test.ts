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
