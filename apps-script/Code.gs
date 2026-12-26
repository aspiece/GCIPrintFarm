/**
 * GCI Print Lab request/queue endpoint. Maintain the current sheet layout without moving cells.
 * Compatible with the existing C/L legacy status columns and optional new V2 status columns.
 * The public queue returns only fixed categories, validated job IDs, and status fields.
 */
var SPREADSHEET_ID=SpreadsheetApp.getActiveSpreadsheet().getId();
var SHEET_SUBMISSIONS='Submissions',SHEET_QUEUE='Queue',SHEET_DROPDOWN_OPTIONS='Dropdown Options';
var PRODUCTION=['Submitted','Needs Revision','Waiting','Printing','Complete','Ready for Pickup','Cancelled','Review needed'];
var ACTIVE=['Waiting','Printing','Complete','Ready for Pickup'];
function clean_(v){return String(v==null?'':v).trim();}
function sanitize(v){return clean_(v).replace(/<[^>]*>/g,'').slice(0,500);}
function literal_(v){var t=sanitize(v);return /^[=+\-@]/.test(t)?"'"+t:t;}
function validId_(v){return /^PF-\d{2}-\d{3,9}$/.test(v);}
function normalize_(v,choices){return choices.find(x=>x.toLowerCase()===clean_(v).toLowerCase())||'';}
function schema_(header){
 var names=header.map(x=>clean_(x).toLowerCase().replace(/\s+/g,' '));
 var expected=['timestamp','job id','status','request type','first name','last name','department/program (staff)','retired class period','project type','project name','file link','status','color','email','revision link','notes'];
 if(!expected.every((x,i)=>names[i]===x)||names[17]!=='picked up status'||names[18]!=='email')
  throw Error('Order worksheet headers changed; contact the administrator.');
 var columns={prod:names.indexOf('production status'),pay:names.indexOf('payment status'),review:names.indexOf('workflow review'),invoice:names.indexOf('invoice status')};
 if((columns.prod>=0)!==(columns.pay>=0))throw Error('Incomplete V2 order schema.');
 return columns;
}
function state_(row,cols){
 var current=clean_(row[2]),legacy=clean_(row[11]);
 var a=normalize_(current,PRODUCTION), b=normalize_(legacy,PRODUCTION);
 var conflict=!!(a&&b&&a!==b);
 var production=cols.prod>=0?normalize_(row[cols.prod],PRODUCTION):'';
 if(!production)production=conflict?'Review needed':a||b||'Review needed';
 var payment=cols.pay>=0?normalize_(row[cols.pay],['Not recorded','Awaiting payment','Paid','Waived']):'';
 if(!payment)payment=[current,legacy].some(x=>x.toLowerCase()==='paid')?'Paid':'Not recorded';
 // Never infer payment, production, or pickup from another field.
 var pickup=normalize_(row[17],['Yes','No'])||'Unknown';
 return {production,payment,pickup,conflict};
}
function counts_(rows){var counts=new Map();rows.forEach(row=>{var id=clean_(row[1]).toUpperCase();if(validId_(id))counts.set(id,(counts.get(id)||0)+1);});return counts;}
function publicQueue_(rows,cols,printers){
 var counts=counts_(rows);
 return rows.flatMap(row=>{
  var jobId=clean_(row[1]).toUpperCase(),s=state_(row,cols);
  if(!validId_(jobId)||counts.get(jobId)!==1||!ACTIVE.includes(s.production)||s.pickup==='Yes')return [];
  var kind=normalize_(row[8],['Class project','Personal Project','Training Keychain','Idea / design help','Other','Staff print'])|| (clean_(row[3])==='staff'?'Staff print':'Print request');
  var printer=normalize_(row[16],printers)||'';
  return [{jobId,projectType:kind,status:s.production,printerAssigned:printer,pickupStatus:s.pickup==='No'?'No':''}];
 });
}
function nextId_(rows,year){
 var max=0,prefix='PF-'+year+'-';
 rows.forEach(r=>{var id=clean_(r[1]).toUpperCase();if(validId_(id)&&id.startsWith(prefix))max=Math.max(max,Number(id.slice(prefix.length)));});
 return prefix+String(max+1).padStart(3,'0');
}
function normalizedRequest_(body){
 if(!body||!['student','staff'].includes(body.requestType))throw Error('Invalid request type.');
 var first=sanitize(body.firstName),last=sanitize(body.lastName),email=clean_(body.email),title=sanitize(body.requestType==='staff'?body.projectName:body.fileName),link=clean_(body.fileLink);
 if(!first||!last||!title||!email||email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)||/[,;\r\n]/.test(email))throw Error('Complete the required name, project and email.');
 if(!/^https:\/\/[^\s]+$/i.test(link)||link.length>500)throw Error('Enter a valid HTTPS file link.');
 var projectType=body.requestType==='staff'?'Staff print':normalize_(body.projectType,['Class project','Personal Project','Training Keychain','Idea / design help','Other']);
 if(!projectType)throw Error('Select a project type.');
 var quantity=body.requestType==='staff'?Number(body.quantity):1;
 if(!Number.isInteger(quantity)||quantity<1||quantity>50)throw Error('Enter a valid quantity.');
 var notes=typeof body.notes==='string'?body.notes:'';
 return {first,last,email,title,link,projectType,quantity,notes};
}
function requestRow_(body,cols,headerLength,id,timestamp){
 var n=normalizedRequest_(body),r=Array(headerLength).fill('');
 r[0]=timestamp;r[1]=id;r[2]='Submitted';r[3]=body.requestType;r[4]=literal_(n.first);r[5]=literal_(n.last);
 r[6]=literal_(body.requestType==='staff'?body.department:'');r[8]=n.projectType;r[9]=literal_(n.title);r[10]=literal_(n.link);
 r[12]=literal_(body.filamentColor);r[13]=literal_(n.email);r[15]=literal_(n.notes);r[17]='No';
 if(cols.prod>=0){r[cols.prod]='Submitted';r[cols.pay]='Not recorded';}
 if(cols.invoice>=0)r[cols.invoice]='Not recorded';
 return r;
}
function json_(value){return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);}
function context_(){
 var ss=SpreadsheetApp.openById(SPREADSHEET_ID),sheet=ss.getSheetByName(SHEET_SUBMISSIONS);
 if(!sheet)throw Error('Order worksheet is unavailable.');
 var values=sheet.getDataRange().getValues(),cols=schema_(values[0]);
 return {ss,sheet,values,cols,rows:values.slice(1)};
}
function printerOptions_(ss){
 var sh=ss.getSheetByName(SHEET_DROPDOWN_OPTIONS);
 if(!sh||sh.getLastRow()<2)return [];
 return sh.getRange(2,2,sh.getLastRow()-1,1).getValues().map(r=>clean_(r[0])).filter(x=>/^(?:[A-Za-z0-9][A-Za-z0-9 -]{0,30})$/.test(x));
}
function doPost(e){
 var lock=LockService.getScriptLock(),saved=false,id,body,ctx,n;
 try{
  var raw=e&&e.postData&&e.postData.contents;if(typeof raw!=='string'||raw.length>16000) return json_({success:false,error:'Invalid request.'});
  body=JSON.parse(raw);n=normalizedRequest_(body);
  lock.waitLock(15000);
  try{
   ctx=context_();id=nextId_(ctx.rows,new Date().getFullYear().toString().slice(-2));
   ctx.sheet.appendRow(requestRow_(body,ctx.cols,ctx.values[0].length,id,new Date().toISOString()));
   SpreadsheetApp.flush();saved=true;
  }finally{lock.releaseLock();}
  // Notifications are after commit. A mail failure never reports the saved request as failed.
  sendSubmissionConfirmation(id,n.first,n.email,body.requestType);
  sendNewOrderNotification(id,body.requestType,ctx.ss);
  return json_({success:true,jobId:id});
 }catch(err){console.error('Print request error (no record details logged).');return saved?json_({success:true,jobId:id}):json_({success:false,error:'Request could not be saved. Check the required fields or contact the print lab.'});}
}
function doGet(){
 try{var c=context_();return json_(publicQueue_(c.rows,c.cols,printerOptions_(c.ss)));}
 catch(err){console.error('Queue data unavailable.');return json_({error:'Queue unavailable. Contact the print lab.'});}
}
function syncQueueSheet(){
 var c=context_(),q=c.ss.getSheetByName(SHEET_QUEUE);if(!q)return;
 var rows=[['Job ID','Project Type','Status','Printer Assigned','Pickup Status']].concat(publicQueue_(c.rows,c.cols,printerOptions_(c.ss)).map(x=>[x.jobId,x.projectType,x.status,x.printerAssigned,x.pickupStatus]));
 q.clearContents();q.getRange(1,1,rows.length,5).setValues(rows);
}
function applySubmissionsDropdowns(){
 var c=context_(),s=c.sheet,p=c.cols.prod>=0?c.cols.prod+1:3,n=Math.max(s.getMaxRows()-1,1);
 var statuses=c.cols.prod>=0?PRODUCTION:PRODUCTION.concat(['Paid']);
 function apply(col,choices){s.getRange(2,col,n,1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(choices,true).setAllowInvalid(false).build());}
 apply(p,statuses);apply(18,['No','Yes','Unknown']);var printers=printerOptions_(c.ss);if(printers.length)apply(17,printers);
 if(c.cols.pay>=0)apply(c.cols.pay+1,['Not recorded','Awaiting payment','Paid','Waived']);
 if(c.cols.invoice>=0)apply(c.cols.invoice+1,['Not recorded','Draft prepared','Sent confirmed']);
 // Do not overwrite existing notes or their validation here; migrate separately with explicit checks.
}
function onEditInstallable(e){
 if(!e||!e.range)return;
 var sheet=e.range.getSheet();if(sheet.getName()===SHEET_DROPDOWN_OPTIONS){applySubmissionsDropdowns();return;}
 if(sheet.getName()!==SHEET_SUBMISSIONS||e.range.getRow()===1)return;
 var c=context_(),col=e.range.getColumn(),end=col+e.range.getNumColumns()-1,activeCol=c.cols.prod>=0?c.cols.prod+1:3;
 if(![activeCol,12,17,18].some(x=>col<=x&&end>=x))return;
 syncQueueSheet();
 if(e.range.getNumRows()!==1||e.range.getNumColumns()!==1||col!==activeCol||e.value===e.oldValue)return;
 var status=clean_(e.value);if(!['Ready for Pickup','Needs Revision'].includes(status))return;
 var row=c.values[e.range.getRow()-1];if(!row)return;
 var jobId=clean_(row[1]).toUpperCase();if(!validId_(jobId)||counts_(c.rows).get(jobId)!==1)return;
 var email=clean_(row[13])||clean_(row[18]),first=sanitize(row[4]);
 if(!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)||/[,;\r\n]/.test(email))return;
 var subject=status==='Ready for Pickup'?'Your GCI print is ready for pickup (Job '+jobId+')':'Your GCI print needs revision (Job '+jobId+')';
 var body='Hi '+(first||'there')+',\n\n'+(status==='Ready for Pickup'?'Your print has passed inspection. Please check your invoice and payment instructions before pickup.':'Please contact the lab operator for revision instructions for this ticket.')+'\n\nJob ID: '+jobId+'\nhttps://print.geneseelearninglab.com\n\nGCI Print Lab';
 try{GmailApp.sendEmail(email,subject,body);}catch(err){console.error('Status notification failed.');}
}
function installStatusTrigger(){
 var c=context_();applySubmissionsDropdowns();
 ScriptApp.getProjectTriggers().forEach(t=>{if(t.getHandlerFunction()==='onEditInstallable')ScriptApp.deleteTrigger(t);});
 ScriptApp.newTrigger('onEditInstallable').forSpreadsheet(c.ss).onEdit().create();
}
function sendSubmissionConfirmation(jobId, firstName, email, requestType) {
  try {
    var greeting = firstName ? 'Hi ' + firstName + ',' : 'Hello,';
    var typeLabel = requestType === 'staff' ? 'staff' : 'print';
    var subject = 'Print request received — Job ' + jobId;
    var body =
      greeting + '\n\n' +
      'We received your 3D ' + typeLabel + ' request and it has been logged.\n\n' +
      'Your Job ID is: ' + jobId + '\n\n' +
      'A lab operator will review your submission and begin printing when a printer is ' +
      'available. You will receive another email when your print is ready for pickup or ' +
      'if any revisions are needed.\n\n' +
      'You can check the live status of your job at:\n' +
      'https://print.geneseelearninglab.com/queue.html\n\n' +
      '— GCI Print Lab\n' +
      'https://print.geneseelearninglab.com';
    GmailApp.sendEmail(email, subject, body);
  } catch (err) {
    console.error('Confirmation email failed for job ' + jobId + ': ' + err.message);
  }
}


function sendNewOrderNotification(jobId,requestType,spreadsheet){
 try{
 var recipients=(PropertiesService.getScriptProperties().getProperty('NEW_ORDER_NOTIFICATION_EMAIL')||'').split(',').map(s=>s.trim().toLowerCase()).filter((s,i,a)=>s&&a.indexOf(s)===i);
 recipients.forEach(recipient=>{try{GmailApp.sendEmail(recipient,'New Print Lab order | '+jobId,'A new '+requestType+' print order was saved.\n\nJob ID: '+jobId+'\n\nReview it in Order Management: '+spreadsheet.getUrl());}catch(err){console.error('New order notification failed.');}});
 }catch(err){console.error('New order notification failed.');}
}
