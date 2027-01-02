import test from 'node:test';
import assert from 'node:assert/strict';
import {expiryReview,countExpiry,filterExpiry} from '../src/lib/documentExpiry.js';
import {filterDocuments} from '../src/lib/startupReview.js';
test('UTC expiry boundaries: yesterday, today, horizon inclusive, beyond horizon',()=>{
 const today='2027-01-02';
 assert.deepEqual(expiryReview('2027-01-01',today),{state:'Expired',days:-1});
 assert.deepEqual(expiryReview(today,today),{state:'Due today',days:0});
 assert.deepEqual(expiryReview('2027-02-01',today),{state:'Expiring soon',days:30});
 assert.deepEqual(expiryReview('2027-02-02',today),{state:'Current',days:31});
 assert.equal(expiryReview('2027-01-10',today,7).state,'Current');
});
test('null, empty and malformed dates are not treated as expired',()=>{
 for(const v of [null,undefined,'','  '])assert.deepEqual(expiryReview(v,'2027-01-02'),{state:'Not recorded',days:null});
 for(const v of ['2027-02-29','2027-04-31','2027-1-2','not a date','2027-01-02T00:00:00Z',123])assert.deepEqual(expiryReview(v,'2027-01-02'),{state:'Invalid date',days:null});
 assert.equal(expiryReview('2028-02-29','2028-02-28').days,1);
 assert.throws(()=>expiryReview(null,'bad'));assert.throws(()=>expiryReview(null,'2027-01-02',0));
});
test('counts and expiry filtering compose with existing scoped document filters without adding hidden rows',()=>{
 const docs=[{id:'A',scope:'Site',title:'EC A',expiry_date:'2027-01-01',verification_status:'Verified'},{id:'B',scope:'Site',title:'EC B',expiry_date:null,verification_status:'Verified'},{id:'C',scope:'Study',title:'EC C',expiry_date:'2027-01-01',verification_status:'Verified'}];
 const matching=filterDocuments(docs,'EC','Site','Verified',false);
 const counts=countExpiry(matching,'2027-01-02',30);
 assert.equal(counts.Expired,1);assert.equal(counts['Not recorded'],1);assert.equal(Object.values(counts).reduce((s,v)=>s+v,0),matching.length);
 assert.deepEqual(filterExpiry(matching,'Expired','2027-01-02',30).map(x=>x.id),['A']);
 assert.deepEqual(filterExpiry(matching,'Not recorded','2027-01-02',30).map(x=>x.id),['B']);
});
