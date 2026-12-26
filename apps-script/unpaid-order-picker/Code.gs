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
  return {mode,roles,domain,policy,customerOperators,customerPolicy,id:p.getProperty('ORDER_SHEET_ID')||''};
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
function unpaidFromRows_(pairs,projects,quantities=[]) {
  if(pairs.length!==projects.length)throw new Error('Order sheet changed during the read. Try again.');
  const counts=new Map(), rows=[];
  pairs.forEach((pair,i)=>{const n=normalizeOrder_(pair,projects[i],quantities[i]);if(!n)return;counts.set(n.id,(counts.get(n.id)||0)+1);rows.push(n);});
  const jobs=rows.filter(x=>!x.paid&&counts.get(x.id)===1).map(({id,status,project,quantity})=>({id,status,project,quantity}));
  jobs.sort((a,b)=>b.id.localeCompare(a.id,undefined,{numeric:true}));
  // Only aggregate counts for paid/cancelled orders. Their IDs and descriptions are never returned.
  const summary={unpaid:jobs.length,received:0,followUp:0,ready:0,drafted:0,sent:0,paid:0,cancelled:0};
  const keys={'order received':'received','needs follow-up':'followUp','ready to invoice':'ready','invoice draft prepared':'drafted','invoice sent':'sent','paid':'paid','cancelled':'cancelled'};
  rows.filter(x=>counts.get(x.id)===1).forEach(x=>{summary[Object.prototype.hasOwnProperty.call(keys,x.status.toLowerCase())?keys[x.status.toLowerCase()]:'followUp']++;});
  return {jobs,summary,ambiguousIds:Array.from(counts.values()).filter(n=>n>1).length};
}
function listUnpaidOrders() {
  const c=config_();requireOperator_(c);
  if(c.mode==='TEST')return unpaidFromRows_(
      [['PF-99-001','Paid'],['PF-99-002','Submitted'],['PF-99-003','Complete'],['PF-99-004',''],['PF-99-005','Waiting'],['PF-99-005','Paid'],['PF-99-006','Cancelled']],
      [['Demo','Paid sample'],['Demo','Cable organizer'],['Demo','Completed print, not paid'],['Demo','Unknown status'],['Demo','Duplicate A'],['Demo','Duplicate B'],['Demo','Cancelled order']], [[1],[2],[3],[],[],[],[1]]);
  if(!c.id)throw new Error('Order source is not configured.');
  // One read-only Sheets API call, restricted to the five fields required for the invoice selector.
  const ranges=['Submissions!B1:C','Submissions!I1:J','Submissions!U1:U'];
  const result=Sheets.Spreadsheets.Values.batchGet(c.id,{ranges,majorDimension:'ROWS',valueRenderOption:'FORMATTED_VALUE'});
  const values=result.valueRanges||[];
  if(values.length!==3)throw new Error('Order source unavailable.');
  const left=values[0].values||[], right=values[1].values||[], quantities=values[2].values||[];
  if(left[0]?.[0]!=='Job ID'||left[0]?.[1]!=='Status'||right[0]?.[0]!=='Project Type'||right[0]?.[1]!=='Project Name'||quantities[0]?.[0]!=='Quantity')
    throw new Error('Unexpected order sheet headers. Ask the administrator to review.');
  const pairs=left.slice(1);
  if(pairs.length>10000)throw new Error('Order source exceeds the configured scan limit.');
  const projects=pairs.map((_,i)=>right[i+1]||[]);
  return unpaidFromRows_(pairs,projects,pairs.map((_,i)=>quantities[i+1]||[]));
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
