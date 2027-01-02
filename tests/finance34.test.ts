import test from 'node:test';
import assert from 'node:assert/strict';
import {financeGroups,sitePerformance,accessReview} from '../src/lib/finance34';
test('finance sums per currency and authorized site, excludes unknown budget from remaining',()=>{
 const rows=[{site_id:'A',currency:'INR',budget:1000,budget_count:1,invoiced:500,paid:150,pending_amount:80,pending_count:1,overdue_amount:200,overdue_count:1},{site_id:'B',currency:'INR',budget:200,budget_count:1,invoiced:300,paid:100},{site_id:'A',currency:'USD',budget:0,invoiced:20,paid:0},{site_id:null,currency:null,budget:0,invoiced:7,paid:0}];
 const g=financeGroups(rows);
 assert.equal(g.length,3);
 const inr=g.find(r=>r.currency==='INR')!;
 assert.equal(inr.outstanding,550); assert.equal(inr.remaining,400);assert.equal(inr.pending_count,1);assert.equal(inr.overdue_amount,200);
 assert.equal(financeGroups(rows,'A').find(r=>r.currency==='INR')?.remaining,500);
 assert.equal(g.find(r=>r.currency==='USD')?.remaining,null);
 assert.equal(financeGroups(rows,'central').length,1);
 assert.equal(financeGroups(rows,'not-visible').length,0);
});
test('site metrics honor CRO and status filters and avoid false zero SDV percentages',()=>{
 const s=[{id:'a',code:'01',cro_id:'c1',status:'Active',target:10},{id:'b',code:'02',status:'Pending',target:5}];
 const data=sitePerformance(s,[{site_id:'a',enrolled:12,submitted:4,sdv:3,queries:2}],[{site_id:'a',overdue:1}],'c1','Active');
 assert.equal(data.length,1);assert.equal(data[0].Recruitment,120);assert.equal(data[0].Gap,0);assert.equal(data[0].Overdue,1);assert.equal(data[0].SDVPercent,75);
 assert.equal(sitePerformance(s,[],[],'direct')[0].SDVPercent,null);
});
test('access expiry inclusive and unknown dates distinguished; suspended takes precedence',()=>{
 const data=accessReview([{valid_to:'2027-01-02',active:true},{valid_to:'2027-01-01',active:true},{valid_to:'2027-02-02',active:true},{valid_to:'2027-01-02',active:false},{valid_to:'2027-02-31',active:true},{valid_to:null}], '2027-01-02');
 assert.deepEqual(data.map(r=>r.state),['Expiring','Expired','Current','Suspended','Unknown','Unknown']);
});
