'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const code=fs.readFileSync(path.join(__dirname,'../apps-script/unpaid-order-picker/Code.gs'),'utf8');
let fail=false,broken=false;
const rows=[
 ['a','Edit requested','PF-99-001','Ready to invoice','Invoice sent',24.10,'Pending'],
 ['a','Edit applied','PF-99-001','Ready to invoice','Invoice sent',24.10,'Saved'],
 ['b','Edit requested','PF-99-002','Ready to invoice','Invoice sent',11,'Pending'],
 ['b','Edit applied','PF-99-002','Ready to invoice','Invoice sent',11,'Saved'],
 ['c','Edit requested','PF-99-002','Ready to invoice','Invoice sent',12,'Pending'],
 ['d','Edit requested','PF-99-003','Ready to invoice','Invoice sent',60,'Pending'],
 ['d','Edit failed','PF-99-003','Ready to invoice','Invoice sent',60,'Manual review'],
 ['e','Edit requested','PF-99-004','Ready to invoice','Invoice sent',125.25,'Pending'],
 ['e','Edit applied','PF-99-004','Ready to invoice','Invoice sent',125.25,'Saved'],
 ['f','Edit requested','PF-99-005','Ready to invoice','Invoice sent',0.01,'Pending'],
 ['f','Edit applied','PF-99-005','Ready to invoice','Invoice sent',0.01,'Saved'],
];
let reads=0;
const ctx=vm.createContext({Sheets:{Spreadsheets:{Values:{batchGet:(id,opts)=>{reads++;assert.equal(id,'AUDIT');assert.deepEqual(Array.from(opts.ranges),['Events!A1:D','Events!F1:G','Events!I1:I','Events!K1:K']);if(fail)throw Error('Offline');return {valueRanges:[{values:[[broken?'Bad':'Timestamp UTC','Event ID','Event','Ticket'],...rows.map(r=>[new Date(Date.now()-8*86400000).toISOString(),...r.slice(0,3)])]},{values:[['Previous status','New status'],...rows.map(r=>r.slice(3,5))]},{values:[['Invoice/verified amount USD'],...rows.map(r=>[r[5]])]},{values:[['Outcome'],...rows.map(r=>[r[6]])]}]}}}}}});
vm.runInContext(code,ctx);
const c={mode:'LIVE',id:'ORDERS',auditId:'AUDIT'};
const fresh=()=>({jobs:[1,2,3,4,5].map(n=>({id:'PF-99-00'+n,status:n===4?'Ready to invoice':'Invoice sent'}))});
let result=ctx.attachInvoiceBalances_(c,fresh());assert.equal(result.invoiceBalances.knownCents,2411);assert.equal(result.invoiceBalances.knownCount,2);assert.equal(result.invoiceBalances.unknownCount,2);assert.equal(result.invoiceBalances.overdueCount,2);assert.equal(result.jobs[0].paymentFollowup,true);assert.equal(result.jobs[1].paymentFollowup,false);assert.equal(ctx.confirmedInvoiceAge_('bad'),null);const reminder=ctx.reminderData_({id:'PF-99-001',status:'Invoice sent',firstName:'Sample',lastName:'Customer',email:'test@example.invalid'},result.jobs[0]);assert.equal(reminder.amountCents,2410);assert.throws(()=>ctx.reminderData_({id:'PF-99-001',status:'Paid'},result.jobs[0]),/eligible/);assert.throws(()=>ctx.reminderData_({id:'PF-99-001',status:'Invoice sent',emailConflict:true,email:'test@example.invalid'},result.jobs[0]),/missing or conflicting/);assert.equal(result.jobs[0].invoiceAmountCents,2410);assert.equal(result.jobs[1].invoiceAmountCents,null);assert.equal(result.jobs[2].invoiceAmountCents,null);assert.equal(result.jobs[3].invoiceAmountCents,undefined);assert.equal(result.jobs[4].invoiceAmountCents,1);
assert.ok(!JSON.stringify(result).includes('Edit requested'));assert.ok(!JSON.stringify(result).includes('AUDIT'));
let before=reads;let empty=ctx.attachInvoiceBalances_(c,{jobs:[]});assert.equal(reads,before);assert.equal(empty.invoiceBalances.knownCents,0);
fail=true;result=ctx.attachInvoiceBalances_(c,fresh());assert.equal(result.invoiceBalances.available,false);assert.equal(result.invoiceBalances.unknownCount,4);fail=false;broken=true;assert.equal(ctx.attachInvoiceBalances_(c,fresh()).invoiceBalances.available,false);
for(const n of ['',-3,0,1.234,100001,'$50','garbage'])assert.equal(ctx.invoiceCents_(n),null);
console.log('PASS: exact applied events only; integer cents; pending/failed unknown; unpaid stages excluded; private audit fields minimized; error and empty states.');
