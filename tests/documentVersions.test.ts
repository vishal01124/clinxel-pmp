import test from 'node:test';
import assert from 'node:assert/strict';
import {documentFamilies,versionState,canCreateNext} from '../src/lib/documentVersions.js';
const root={id:'1',kind:'etmf',site_id:'A',title:'EC',status:'Approved',document_family_id:'1',document_sequence:1};
const replacement={...root,id:'2',document_sequence:2,document_previous_id:'1',status:'Draft'};
test('unapproved replacement retains prior current approved and prevents duplicate successor',()=>{
 const records=[replacement,root];assert.equal(documentFamilies(records)[0].current?.id,'1');assert.equal(versionState(root,records),'Current approved');assert.equal(canCreateNext(root,records),false);assert.equal(canCreateNext(replacement,records),false);
 const approved={...replacement,status:'Approved'};assert.equal(versionState(root,[root,approved]),'Superseded approved');assert.equal(versionState(approved,[root,approved]),'Current approved');assert.equal(canCreateNext(approved,[root,approved]),true);
});
test('returned candidate is retained and can be followed; unlinked records are not grouped',()=>{
 const returned={...replacement,status:'Returned'},legacy={...root,id:'legacy',document_family_id:null,document_sequence:null};
 assert.equal(documentFamilies([root,returned,legacy])[0].current?.id,'1');assert.equal(canCreateNext(returned,[root,returned]),true);assert.equal(versionState(legacy,[legacy]),'Unlinked legacy record');assert.equal(documentFamilies([legacy]).length,0);
});
