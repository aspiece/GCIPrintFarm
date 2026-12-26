/**
 * Private order picker for the GCI invoice generator.
 * Deploy separately from anonymous public submissions/queue.
 * No writing orders, sending email, or processing payments.
 * Script properties (set privately): APP_MODE=TEST|LIVE,
 * SCHOOL_DOMAIN=<the verified approved school account domain>,
 * ACCESS_POLICY=DOMAIN|ALLOWLIST (explicit setting),
 * OPERATOR_ROLES_JSON={"approved-school-email":"staff"|"operator"} (optional only for ALLOWLIST),
 * ORDER_SHEET_ID=<school-owned spreadsheet ID> (LIVE only).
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
  return {mode,roles,domain,policy,id:p.getProperty('ORDER_SHEET_ID')||''};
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
