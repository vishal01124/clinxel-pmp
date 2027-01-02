import test from 'node:test';import assert from 'node:assert/strict';
import {reconcileBank} from '../src/lib/bankReconciliation';
test('bank comparison flags differences, duplicate references, and missing records without writes',()=>{
 const rows=reconcileBank('reference,amount,currency\nref1,20.50,INR\nref2,3,USD\nref3,2,INR\nref3,2,INR\nref4,5,INR',[{reference:'REF1',amount:'20.50',currency:'INR'},{reference:'REF2',amount:3,currency:'INR'},{reference:'REF4',amount:4,currency:'INR'},{reference:'REF5',amount:10,currency:'INR'}]);
 assert.deepEqual(rows.map(r=>r.Status),['Matched','Currency mismatch','Duplicate bank reference','Duplicate bank reference','Amount mismatch','Not on statement']);
 assert.throws(()=>reconcileBank('reference,amount,currency\na,1.234,INR',[]));
});
