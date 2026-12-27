/**
 * Private order picker for the GCI invoice generator.
 * Deploy separately from anonymous public submissions/queue.
 * No writing orders, sending email, or processing payments.
 * Script properties (set privately): APP_MODE=TEST|LIVE,
 * SCHOOL_DOMAIN=<the verified approved school account domain>,
 * ACCESS_POLICY=DOMAIN|ALLOWLIST (explicit setting),
 * OPERATOR_ROLES_JSON={"approved-school-email":"staff"|"operator"} (optional only for ALLOWLIST),
 * ORDER_SHEET_ID=<school-owned spreadsheet ID> (LIVE only).
 * CUSTOMER_AUTOFILL_OPERATORS_JSON=["authorized-school-account"] (private exact allowlist).
 * CUSTOMER_AUTOFILL_POLICY=ALLOWLIST|DOMAIN; absent/invalid defaults to ALLOWLIST.
 */
function config_() {
  const p=PropertiesService.getScriptProperties();
  const mode=p.getProperty('APP_MODE');
  if(mode!=='TEST'&&mode!=='LIVE') throw new Error('App is not configured.');
  let roles;
  try { roles=JSON.parse(p.getProperty('OPERATOR_ROLES_JSON')||'{}'); } catch(e){throw new Error('App is not configured.');}
  if(!roles || typeof roles!=='object' || Array.isArray(roles))throw new Error('App is not configured.');
  const domain=String(p.getProperty('SCHOOL_DOMAIN')||'').trim().toLowerCase();
  const policy=p.getProperty('ACCESS_POLICY');
  if(!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(domain)||!['DOMAIN','ALLOWLIST'].includes(policy))throw new Error('App is not configured.');
  let customerOperators=[];
  try { const raw=JSON.parse(p.getProperty('CUSTOMER_AUTOFILL_OPERATORS_JSON')||'[]'); if(Array.isArray(raw))customerOperators=raw.filter(x=>typeof x==='string').map(x=>x.trim().toLowerCase()); }catch(e){ /* Fail closed for customer details. */ }
  const customerPolicy=p.getProperty('CUSTOMER_AUTOFILL_POLICY')==='DOMAIN'?'DOMAIN':'ALLOWLIST';
  let verifiers=[];
  try{const v=JSON.parse(p.getProperty('PAYMENT_VERIFIER_EMAILS_JSON')||'[]');if(Array.isArray(v))verifiers=v.filter(x=>typeof x==='string').map(x=>x.trim().toLowerCase());}catch(e){}
  return {mode,roles,domain,policy,customerOperators,customerPolicy,id:p.getProperty('ORDER_SHEET_ID')||'',editPolicy:p.getProperty('ORDER_EDIT_POLICY'),auditId:p.getProperty('ORDER_AUDIT_SHEET_ID')||'',verifiers,admin:p.getProperty('AUDIT_ADMIN_EMAIL')||''};
}
function requireOperator_(c) {
  // Never use getEffectiveUser(): an owner-executed app would treat visitors as its owner.
  const email=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase();
  const parts=email.split('@');
  if(parts.length!==2||!parts[0]||parts[1]!==c.domain)
    throw new Error('Access denied. Sign in with an approved school account.');
  const role=Object.prototype.hasOwnProperty.call(c.roles,email)?c.roles[email]:null;
  if(c.policy==='ALLOWLIST'&&!['staff','operator'].includes(role))
    throw new Error('Access denied. Sign in with an approved school account.');
  return {email,role:role==='staff'?'staff':'operator'};
}
function doGet() {
  try {
    const c=config_();const operator=requireOperator_(c);
    const t=HtmlService.createTemplateFromFile('Index');
    t.operatorEmail=c.mode==='TEST'?'test-operator@example.invalid':operator.email;
    t.pilotMode=c.mode==='TEST';
    return t.evaluate().setTitle('GCI Unpaid Order Invoice Generator');
  } catch(e) {
    return HtmlService.createHtmlOutput('<h1>Access unavailable</h1><p>Sign in with an approved school account or contact the print lab administrator.</p>');
  }
}
function normalizeOrder_(pair,project,quantityRow) {
  const id=String(pair[0]||'').trim().toUpperCase();
  if(!/^PF-\d{2}-\d{3,9}$/.test(id))return null;
  const status=String(pair[1]||'').trim();
  // Actual source: column C Status; ignore later duplicate "Status" header and print queue.
  const label=String(project[1]||project[0]||'').trim().slice(0,500);
  const parsed=Number((quantityRow||[])[0]);const quantity=Number.isInteger(parsed)&&parsed>=1&&parsed<=1000?parsed:null;
  return {id,status:status.slice(0,120)||'Needs follow-up',project:label,quantity,paid:['paid','cancelled'].includes(status.toLowerCase())};
}
function orderTimestamp_(row){
  const raw=String((row||[])[0]??'').trim();
  if(!raw||raw.length>100||/[\x00-\x1f\x7f]/.test(raw))return '';
  return raw;
}
function unpaidFromRows_(pairs,projects,quantities=[],timestamps=[]) {
  if(pairs.length!==projects.length)throw new Error('Order sheet changed during the read. Try again.');
  const counts=new Map(), rows=[];
  pairs.forEach((pair,i)=>{const n=normalizeOrder_(pair,projects[i],quantities[i]);if(!n)return;counts.set(n.id,(counts.get(n.id)||0)+1);rows.push({...n,orderTimestamp:orderTimestamp_(timestamps[i])});});
  const jobs=rows.filter(x=>!x.paid&&counts.get(x.id)===1).map(({id,status,project,quantity,orderTimestamp})=>({id,status,project,quantity,orderTimestamp}));
  jobs.sort((a,b)=>b.id.localeCompare(a.id,undefined,{numeric:true}));
  // Only aggregate counts for paid/cancelled orders. Their IDs and descriptions are never returned.
  const summary={unpaid:jobs.length,received:0,followUp:0,ready:0,drafted:0,sent:0,paid:0,cancelled:0};
  const keys={'order received':'received','needs follow-up':'followUp','ready to invoice':'ready','invoice draft prepared':'drafted','invoice sent':'sent','paid':'paid','cancelled':'cancelled'};
  rows.filter(x=>counts.get(x.id)===1).forEach(x=>{summary[Object.prototype.hasOwnProperty.call(keys,x.status.toLowerCase())?keys[x.status.toLowerCase()]:'followUp']++;});
  return {jobs,summary,ambiguousIds:Array.from(counts.values()).filter(n=>n>1).length};
}
// Only app-recorded sent invoice amounts are used; never include payment receipt IDs,
 // customer contact details or the operator identity in the balance response.
function invoiceCents_(value){
  const raw=String(value??'').trim();
  if(!/^\d+(?:\.\d{1,2})?$/.test(raw))return null;
  const number=Number(raw),cents=Math.round(number*100);
  return number>0&&number<=100000&&Number.isSafeInteger(cents)?cents:null;
}
const PAYMENT_FOLLOWUP_DAYS=7;
function confirmedInvoiceAge_(stamp,now=Date.now()){
  if(typeof stamp!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(stamp))return null;
  const ms=Date.parse(stamp);if(!Number.isFinite(ms)||ms>now)return null;
  return Math.floor((now-ms)/86400000);
}
function attachInvoiceBalances_(c,result){
  const sent=result.jobs.filter(x=>x.status.toLowerCase()==='invoice sent');
  const summary={knownCents:0,knownCount:0,unknownCount:sent.length,available:true,overdueCount:0,dateUnknownCount:sent.length};
  result.invoiceBalances=summary;
  if(!sent.length)return result;
  sent.forEach(x=>{x.invoiceAmountCents=null;x.invoiceRecordedAt=null;x.invoiceAgeDays=null;x.paymentFollowup=false;});
  if(c.mode==='TEST')return result;
  try{
    if(!c.auditId||c.auditId===c.id)throw Error('Audit unavailable.');
    const ranges=['Events!A1:D','Events!F1:G','Events!I1:I','Events!K1:K'];
    const response=Sheets.Spreadsheets.Values.batchGet(c.auditId,{ranges,majorDimension:'ROWS',valueRenderOption:'UNFORMATTED_VALUE'});
    const cells=response.valueRanges||[],v=i=>cells[i]?.values||[];
    if(cells.length!==4||v(0)[0]?.join('|')!=='Timestamp UTC|Event ID|Event|Ticket'||v(1)[0]?.join('|')!=='Previous status|New status'||v(2)[0]?.[0]!=='Invoice/verified amount USD'||v(3)[0]?.[0]!=='Outcome')throw Error('Audit header mismatch.');
    if(v(0).length>50001)throw Error('Audit exceeds review limit.');
    const wanted=new Set(sent.map(x=>x.id)), pending=new Map(),latest=new Map();
    for(let i=1;i<v(0).length;i++){
      const [stamp,eventId,event,ticket]=v(0)[i]||[], [previous,next]=v(1)[i]||[];
      if(!wanted.has(ticket)||next!=='Invoice sent'||previous===next)continue;
      const cents=invoiceCents_(v(2)[i]?.[0]),outcome=v(3)[i]?.[0];
      if(event==='Edit requested'){
        latest.delete(ticket);
        pending.set(ticket,{eventId,cents});
      } else if(event==='Edit applied'){
        const request=pending.get(ticket);
        if(request&&request.eventId===eventId&&request.cents===cents&&cents!==null&&outcome==='Saved')latest.set(ticket,{cents,stamp});
        else latest.delete(ticket);
        pending.delete(ticket);
      } else if(event==='Edit failed'){latest.delete(ticket);pending.delete(ticket);}
    }
    sent.forEach(job=>{const entry=latest.get(job.id);if(entry&&Number.isSafeInteger(entry.cents)){job.invoiceAmountCents=entry.cents;summary.knownCents+=entry.cents;summary.knownCount++;summary.unknownCount--;const age=confirmedInvoiceAge_(entry.stamp);if(age!==null){job.invoiceRecordedAt=entry.stamp;job.invoiceAgeDays=age;summary.dateUnknownCount--;job.paymentFollowup=age>=PAYMENT_FOLLOWUP_DAYS;if(job.paymentFollowup)summary.overdueCount++;}}});
  } catch(e){summary.available=false;}
  return result;
}
function listUnpaidOrders() {
  const c=config_();requireOperator_(c);
  if(c.mode==='TEST')return attachInvoiceBalances_(c,unpaidFromRows_(
      [['PF-99-001','Paid'],['PF-99-002','Submitted'],['PF-99-003','Complete'],['PF-99-004',''],['PF-99-005','Waiting'],['PF-99-005','Paid'],['PF-99-006','Cancelled']],
      [['Demo','Paid sample'],['Demo','Cable organizer'],['Demo','Completed print, not paid'],['Demo','Unknown status'],['Demo','Duplicate A'],['Demo','Duplicate B'],['Demo','Cancelled order']], [[1],[2],[3],[],[],[],[1]], [['2026-12-20T14:30:00Z'],['2026-12-24T15:30:00Z'],['2026-12-25T16:30:00Z'],[],[],[],[]]));
  if(!c.id)throw new Error('Order source is not configured.');
  // Read only non-contact order fields for the school dashboard.
  const ranges=['Submissions!B1:C','Submissions!I1:J','Submissions!U1:U','Submissions!A1:A'];
  const result=Sheets.Spreadsheets.Values.batchGet(c.id,{ranges,majorDimension:'ROWS',valueRenderOption:'FORMATTED_VALUE'});
  const values=result.valueRanges||[];
  if(values.length!==4)throw new Error('Order source unavailable.');
  const left=values[0].values||[], right=values[1].values||[], quantities=values[2].values||[], timestamps=values[3].values||[];
  if(left[0]?.[0]!=='Job ID'||left[0]?.[1]!=='Status'||right[0]?.[0]!=='Project Type'||right[0]?.[1]!=='Project Name'||quantities[0]?.[0]!=='Quantity'||timestamps[0]?.[0]!=='Timestamp')
    throw new Error('Unexpected order sheet headers. Ask the administrator to review.');
  const pairs=left.slice(1);
  if(pairs.length>10000)throw new Error('Order source exceeds the configured scan limit.');
  const projects=pairs.map((_,i)=>right[i+1]||[]);
  return attachInvoiceBalances_(c,unpaidFromRows_(pairs,projects,pairs.map((_,i)=>quantities[i+1]||[]),pairs.map((_,i)=>timestamps[i+1]||[])));
}

/** Retrieve a selected order's customer details only for explicit approved school operators.
 * Never include customer fields in the list/dashboard response. No writes or new OAuth scopes.
 */
function getOrderCustomer(ticket){
  const c=config_(),actor=requireOperator_(c);
  if(c.customerPolicy!=='DOMAIN'&&!c.customerOperators.includes(actor.email))return {allowed:false,message:'Enter the customer details manually.'};
  const id=String(ticket||'').trim().toUpperCase();
  if(!/^PF-\d{2}-\d{3,9}$/.test(id))return {allowed:true,name:'',email:'',message:'Enter customer details manually for this ticket.'};
  if(c.mode==='TEST'){
    if(!['PF-99-002','PF-99-003','PF-99-004'].includes(id))return {allowed:true,name:'',email:'',message:'Fictional ticket unavailable.'};
    return {allowed:true,name:'Fictional Customer',email:'test@example.invalid',quantity:3,message:'Customer details loaded. Confirm before sending.'};
  }
  if(!c.id)throw Error('Order source is not configured.');
  const lookup=Sheets.Spreadsheets.Values.batchGet(c.id,{ranges:['Submissions!B1:C','Submissions!D1:F1','Submissions!N1:N1','Submissions!S1:S1','Submissions!P1:P1','Submissions!U1:U1'],majorDimension:'ROWS',valueRenderOption:'FORMATTED_VALUE'});
  const rr=lookup.valueRanges||[];
  if(rr.length!==6||rr[0].values?.[0]?.[0]!=='Job ID'||rr[0].values?.[0]?.[1]!=='Status'||
     rr[1].values?.[0]?.join('|')!=='Request Type|First Name|Last Name'||
     String(rr[2].values?.[0]?.[0]).toLowerCase()!=='email'||String(rr[3].values?.[0]?.[0]).toLowerCase()!=='email'||rr[4].values?.[0]?.[0]!=='Notes'||rr[5].values?.[0]?.[0]!=='Quantity')throw Error('Order worksheet fields changed.');
  const rows=rr[0].values||[];
  if(rows.length>10001)throw Error('Order source exceeds scan limit.');
  const matches=[];
  for(let i=1;i<rows.length;i++)if(String(rows[i]?.[0]||'').trim().toUpperCase()===id)matches.push(i+1);
  const manual={allowed:true,name:'',email:'',message:'This ticket requires manual review. Confirm the customer details in Order Management.'};
  if(matches.length!==1||['paid','cancelled'].includes(String(rows[matches[0]-1]?.[1]||'').trim().toLowerCase()))return manual;
  const row=matches[0];
  const selected=Sheets.Spreadsheets.Values.batchGet(c.id,{ranges:['Submissions!B'+row+':F'+row,'Submissions!N'+row+':N'+row,'Submissions!S'+row+':S'+row,'Submissions!P'+row+':P'+row,'Submissions!U'+row+':U'+row],majorDimension:'ROWS',valueRenderOption:'FORMATTED_VALUE'});
  const values=selected.valueRanges||[];
  if(values.length!==5)return manual;
  const head=values[0].values?.[0]||[];
  if(String(head[0]||'').trim().toUpperCase()!==id||['paid','cancelled'].includes(String(head[1]||'').trim().toLowerCase())||
    !['staff','student'].includes(String(head[2]||'').trim().toLowerCase()))return manual;
  const name=(String(head[3]||'').trim()+' '+String(head[4]||'').trim()).trim().replace(/[\r\n\t]+/g,' ').slice(0,200);
  function emailValue(v){const e=String(v||'').trim();return e.length<=254&&!/[,;\r\n]/.test(e)&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)?e:'';}
  const first=emailValue(values[1].values?.[0]?.[0]),second=emailValue(values[2].values?.[0]?.[0]);
  const emailConflict=first&&second&&first.toLowerCase()!==second.toLowerCase();
  const email=emailConflict?'':first||second;
  function validQty(v){const raw=String(v??'').trim();const n=Number(raw);return /^\d+$/.test(raw)&&Number.isInteger(n)&&n>=1&&n<=1000?n:null;}
  const structured=validQty(values[4].values?.[0]?.[0]);
  // Legacy staff notes have a standard Quantity: N line. Return only the validated number, never internal notes.
  const quantityLines=String(values[3].values?.[0]?.[0]||'').split(/\r?\n/).map(line=>line.match(/^\s*Quantity:\s*(\d+)\s*$/i)).filter(Boolean);
  const legacy=quantityLines.length===1?validQty(quantityLines[0][1]):null;
  const quantity=structured||legacy;
  const message=name&&email?'Order details loaded. Confirm before sending.':'Some customer details are missing or ambiguous. Confirm them before sending.';
  return {allowed:true,name,email,quantity,message};
}

const EDIT_STAGES=['Order received','Needs follow-up','Ready to invoice','Invoice draft prepared','Invoice sent','Paid','Cancelled'];
const AUDIT_TAB='Events';
const AUDIT_HEADERS=['Timestamp UTC','Event ID','Event','Ticket','Operator school email','Previous status','New status','Changed fields','Invoice/verified amount USD','Payment receipt reference','Outcome'];
function authorizeEdit_(c){
 const actor=requireOperator_(c);
 if(c.editPolicy!=='DOMAIN')throw Error('Dashboard editing is not enabled.');
 return {email:actor.email,canPay:c.verifiers.includes(actor.email)};
}
// Selected-ticket reminder lookup uses a fresh order and audited confirmed-send amount.
function reminderData_(record,job){
 if(record.status!=='Invoice sent'||!job?.paymentFollowup||!Number.isSafeInteger(job.invoiceAmountCents))throw Error('This order does not have a recorded invoice eligible for the 7-day payment follow-up.');
 const email=record.emailConflict?'':String(record.email||record.legacyEmail||'').trim();
 if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||/[,;\r\n]/.test(email))throw Error('Customer email is missing or conflicting. Review the order before preparing a reminder.');
 const name=(String(record.firstName||'').trim()+' '+String(record.lastName||'').trim()).trim().replace(/[\r\n\t]+/g,' ').slice(0,200);
 return {ticket:record.id,name,email,amountCents:job.invoiceAmountCents,confirmedAt:job.invoiceRecordedAt,days:job.invoiceAgeDays};
}
function getInvoiceReminder(ticket){
 const c=config_(),actor=requireOperator_(c);
 if(c.customerPolicy!=='DOMAIN'&&!c.customerOperators.includes(actor.email))throw Error('Customer contact access is unavailable.');
 const id=checkedTicket_(ticket),record=editRead_(c,id);
 if(record.status!=='Invoice sent')throw Error('This order is not marked Invoice sent.');
 const result=attachInvoiceBalances_(c,{jobs:[{id,status:record.status}]});
 if(!result.invoiceBalances.available)throw Error('Recorded invoice details are unavailable.');
 return reminderData_(record,result.jobs[0]);
}
function checkedTicket_(value){
 const id=String(value||'').trim().toUpperCase();if(!/^PF-\d{2}-\d{3,9}$/.test(id))throw Error('Select a valid ticket.');return id;
}
function editRead_(c,id){
 if(c.mode==='TEST'){
   if(id!=='PF-99-002')throw Error('Fictional ticket not editable.');
   return {row:2,id,status:'Order received',firstName:'Sample',lastName:'Customer',email:'sample@example.invalid',legacyEmail:'',emailConflict:false,project:'Fictional job',quantity:2,legacyQuantity:null,requestType:'staff'};
 }
 if(!c.id)throw Error('Order source is not configured.');
 const lookup=Sheets.Spreadsheets.Values.batchGet(c.id,{ranges:['Submissions!B1:C','Submissions!D1:F1','Submissions!J1:J1','Submissions!N1:N1','Submissions!S1:S1','Submissions!U1:U1','Submissions!P1:P1'],majorDimension:'ROWS',valueRenderOption:'FORMATTED_VALUE'});
 const r=lookup.valueRanges||[],v=i=>r[i]?.values?.[0]||[];
 if(r.length!==7||v(0).join('|')!=='Job ID|Status'||v(1).join('|')!=='Request Type|First Name|Last Name'||v(2)[0]!=='Project Name'||String(v(3)[0]).toLowerCase()!=='email'||String(v(4)[0]).toLowerCase()!=='email'||v(5)[0]!=='Quantity'||v(6)[0]!=='Notes')throw Error('Order sheet headers changed. Contact the administrator.');
 const rows=r[0].values||[];
 if(rows.length>10001)throw Error('Order sheet scan limit exceeded.');
 const found=[];for(let i=1;i<rows.length;i++)if(String(rows[i]?.[0]||'').trim().toUpperCase()===id)found.push(i+1);
 if(found.length!==1)throw Error('Ticket missing or duplicated. Review it in Order Management.');
 const row=found[0];const short=['B','J','N','S','U','P'].map((col,i)=>'Submissions!'+col+row+':'+(i===0?'F':col)+row);
 const selected=Sheets.Spreadsheets.Values.batchGet(c.id,{ranges:short,majorDimension:'ROWS',valueRenderOption:'FORMATTED_VALUE'});
 const cells=selected.valueRanges||[],val=i=>cells[i]?.values?.[0]||[];
 const head=val(0),status=String(head[1]||'').trim();
 if(cells.length!==6||String(head[0]||'').trim().toUpperCase()!==id||!EDIT_STAGES.includes(status)||['Paid','Cancelled'].includes(status)||!['staff','student'].includes(String(head[2]||'').toLowerCase()))throw Error('This ticket is not in an editable order state. Review it in Order Management.');
 const str=x=>String(x??'').trim();
 const primary=str(val(2)[0]),legacyEmail=str(val(3)[0]);
 const emailConflict=!!(primary&&legacyEmail&&primary.toLowerCase()!==legacyEmail.toLowerCase());
 const qty=str(val(4)[0]),quantity=/^\d+$/.test(qty)&&Number(qty)>=1&&Number(qty)<=1000?Number(qty):null;
 const lines=str(val(5)[0]).split(/\r?\n/).map(z=>z.match(/^\s*Quantity:\s*(\d+)\s*$/i)).filter(Boolean);
 const legacyQuantity=lines.length===1&&Number(lines[0][1])>=1&&Number(lines[0][1])<=1000?Number(lines[0][1]):null;
 return {row,id,status,requestType:str(head[2]),firstName:str(head[3]),lastName:str(head[4]),project:str(val(1)[0]),email:primary,legacyEmail,emailConflict,quantity,legacyQuantity};
}
function revision_(record){
 return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(record)));
}
function editView_(record,actor){
 return {id:record.id,status:record.status,firstName:record.firstName,lastName:record.lastName,email:record.emailConflict?'':record.email||record.legacyEmail,project:record.project,quantity:record.quantity??record.legacyQuantity,emailConflict:record.emailConflict,canPay:actor.canPay,revision:revision_(record)};
}
function getOrderEditModel(ticket){
 const c=config_(),actor=authorizeEdit_(c),id=checkedTicket_(ticket);
 return editView_(editRead_(c,id),actor);
}
function safeTextEdit_(v,max,key){
 if(typeof v!=='string'||!v.trim()||v.trim().length>max||/[\x00-\x1f\x7f]/.test(v))throw Error('Enter a valid '+key+'.');
 return v.trim();
}
function moneyEdit_(value){
 if(typeof value!=='number'||!Number.isFinite(value)||value<=0||value>100000||Math.abs(value*100-Math.round(value*100))>1e-7)throw Error('Enter a positive amount with no more than two decimals.');
 return Math.round(value*100)/100;
}
function editPlan_(record,actor,patch){
 if(!patch||typeof patch!=='object'||Array.isArray(patch))throw Error('Invalid changes.');
 const allows=['firstName','lastName','email','project','quantity','status','amount','receipt','confirmSent','confirmPaid','confirmCancelled'];
 if(Object.keys(patch).some(x=>!allows.includes(x)))throw Error('Unknown order field.');
 const own=k=>Object.prototype.hasOwnProperty.call(patch,k),changes=[];
 const add=(col,value,label)=>changes.push({col,value,label});
 const fields=[['firstName','E',100],['lastName','F',100],['project','J',500]];
 fields.forEach(([k,col,max])=>{if(own(k)&&patch[k]!==record[k])add(col,safeTextEdit_(patch[k],max,k),k);});
 if(own('email')){
  const email=safeTextEdit_(patch.email,254,'email');
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||/[,;]/.test(email))throw Error('Enter one valid customer email address.');
  if(email!==record.email||record.emailConflict){if(email!==record.email)add('N',email,'email');if(record.legacyEmail&&record.legacyEmail!==email)add('S',email,'legacy email corrected');}
 }
 if(own('quantity')){
  if(!Number.isInteger(patch.quantity)||patch.quantity<1||patch.quantity>1000)throw Error('Quantity must be a whole number from 1 to 1000.');
  if(patch.quantity!==record.quantity)add('U',patch.quantity,'quantity');
 }
 const status=own('status')?patch.status:record.status;
 if(!EDIT_STAGES.includes(status))throw Error('Invalid order status.');
 let amount='',receipt='';
 if(status!==record.status){
   if(status==='Invoice sent'){
      if(patch.confirmSent!==true)throw Error('Confirm the invoice was actually sent.');
      amount=moneyEdit_(patch.amount);
   }
   if(status==='Paid'){
      if(!actor.canPay)throw Error('Only a designated staff payment verifier may mark Paid.');
      if(patch.confirmPaid!==true)throw Error('Confirm you matched the eFunds receipt to this ticket.');
      amount=moneyEdit_(patch.amount);receipt=safeTextEdit_(patch.receipt,120,'payment receipt reference');
   }
   if(status==='Cancelled'&&patch.confirmCancelled!==true)throw Error('Confirm cancellation.');
   add('C',status,'status');
 }
 if(!changes.length)throw Error('No changes to save.');
 return {changes,status,amount,receipt};
}
function auditHeaderCheck_(c){
 if(!c.auditId||c.auditId===c.id)throw Error('Private audit log is not configured. Changes are disabled.');
 const header=Sheets.Spreadsheets.Values.get(c.auditId,AUDIT_TAB+'!A1:K1').values?.[0]||[];
 if(JSON.stringify(header)!==JSON.stringify(AUDIT_HEADERS))throw Error('Private audit log is unavailable. Changes are disabled.');
}
function auditEvent_(c,record,actor,plan,eventId,event,outcome){
 const row=[new Date().toISOString(),eventId,event,record.id,actor.email,record.status,plan.status,plan.changes.map(x=>x.label).join(', '),plan.amount,plan.receipt,outcome];
 return Sheets.Spreadsheets.Values.append({values:[row]},c.auditId,AUDIT_TAB+'!A:K',{valueInputOption:'RAW',insertDataOption:'INSERT_ROWS'});
}
function saveOrderEdit(ticket,revision,patch){
 const c=config_(),actor=authorizeEdit_(c),id=checkedTicket_(ticket);
 const lock=LockService.getScriptLock();lock.waitLock(15000);
 try{
  const record=editRead_(c,id);
  if(typeof revision!=='string'||revision!==revision_(record))throw Error('Order changed. Reopen it and confirm the current details.');
  const plan=editPlan_(record,actor,patch);
  if(c.mode==='TEST')return {saved:true,testOnly:true,message:'Synthetic edit validated. No sheet or audit log was changed.'};
  auditHeaderCheck_(c);const eventId=Utilities.getUuid();
  // Write intent first. If logging is unavailable, do not modify the order.
  auditEvent_(c,record,actor,plan,eventId,'Edit requested','Pending');
  try{
   const data=plan.changes.map(x=>({range:'Submissions!'+x.col+record.row,values:[[x.value]]}));
   Sheets.Spreadsheets.Values.batchUpdate({valueInputOption:'RAW',data},c.id);
  }catch(e){try{auditEvent_(c,record,actor,plan,eventId,'Edit failed','Manual review');}catch(_){}throw Error('Order update did not confirm success. Refresh before retrying.');}
  try{auditEvent_(c,record,actor,plan,eventId,'Edit applied','Saved');}
  catch(e){return {saved:true,message:'Order was saved. The final audit entry needs administrator review; do not retry.'};}
  return {saved:true,message:'Order updated in the school sheet.'};
 }finally{lock.releaseLock();}
}
/** Run once from the owner editor; creates a separate private audit file, never in the shared order workbook. */
function initializeOrderAudit(){
 const c=config_(),actor=requireOperator_(c);
 if(!c.admin||actor.email!==c.admin||c.mode!=='LIVE')throw Error('Audit initialization is reserved for the school account owner.');
 if(c.auditId)throw Error('Audit log already configured.');
 const result=Sheets.Spreadsheets.create({properties:{title:'GCI Print Lab | Private Invoice History'},sheets:[{properties:{title:AUDIT_TAB,gridProperties:{rowCount:1000,columnCount:AUDIT_HEADERS.length,frozenRowCount:1}}}]});
 if(!result.spreadsheetId)throw Error('Audit file creation failed.');
 Sheets.Spreadsheets.Values.update({values:[AUDIT_HEADERS]},result.spreadsheetId,AUDIT_TAB+'!A1:K1',{valueInputOption:'RAW'});
 PropertiesService.getScriptProperties().setProperty('ORDER_AUDIT_SHEET_ID',result.spreadsheetId);
 console.log('Private audit file created. Verify Drive sharing before deploying dashboard edits.');
}
