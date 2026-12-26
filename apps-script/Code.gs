/** School-owned GCI order intake. Ordering and invoicing only; no print-status tracking. */
var SPREADSHEET_ID=SpreadsheetApp.getActiveSpreadsheet().getId();
var SHEET_SUBMISSIONS='Submissions',SHEET_QUEUE='Queue',SHEET_DROPDOWN_OPTIONS='Dropdown Options';
var ORDER_STAGES=['Order received','Needs follow-up','Ready to invoice','Invoice draft prepared','Invoice sent','Paid','Cancelled'];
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
 return {quantity:names.indexOf('quantity')};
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
 r[0]=timestamp;r[1]=id;r[2]='Order received';r[3]=body.requestType;r[4]=literal_(n.first);r[5]=literal_(n.last);
 r[6]=literal_(body.requestType==='staff'?body.department:'');r[8]=n.projectType;r[9]=literal_(n.title);r[10]=literal_(n.link);
 r[12]=literal_(body.filamentColor);r[13]=literal_(n.email);r[15]=literal_(n.notes);
 if(cols.quantity>=0)r[cols.quantity]=n.quantity;
 return r;
}
function json_(value){return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);}
function context_(){
 var ss=SpreadsheetApp.openById(SPREADSHEET_ID),sheet=ss.getSheetByName(SHEET_SUBMISSIONS);
 if(!sheet)throw Error('Order worksheet is unavailable.');
 var values=sheet.getDataRange().getValues(),cols=schema_(values[0]);
 return {ss,sheet,values,cols,rows:values.slice(1)};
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
// Preserve the obsolete URL for old bookmarks without publishing order records.
function doGet(){return json_([]);}
// Legacy installed edit triggers do not track production or send pickup notifications.
function onEditInstallable(e){}
function syncQueueSheet(){}
function applySubmissionsDropdowns(){
 var c=context_();
 c.sheet.getRange(2,3,Math.max(c.sheet.getMaxRows()-1,1),1).setDataValidation(
  SpreadsheetApp.newDataValidation().requireValueInList(ORDER_STAGES,true).setAllowInvalid(false).build());
}
function sendSubmissionConfirmation(jobId,firstName,email,requestType){
 try{
  GmailApp.sendEmail(email,'GCI print order received | '+jobId,
  'Hi '+(firstName||'there')+',\n\nWe received your order. Your ticket number is '+jobId+'. Please use that number if you contact the lab. We will review your order and follow up by email with any questions or invoice information.\n\nGCI Student Helpdesk\nhttps://print.geneseelearninglab.com');
 }catch(err){console.error('Order confirmation failed.');}
}
function sendNewOrderNotification(jobId,requestType,spreadsheet){
 try{
 var recipients=(PropertiesService.getScriptProperties().getProperty('NEW_ORDER_NOTIFICATION_EMAIL')||'').split(',').map(s=>s.trim().toLowerCase()).filter((s,i,a)=>s&&a.indexOf(s)===i);
 recipients.forEach(recipient=>{try{GmailApp.sendEmail(recipient,'New Print Lab order | '+jobId,'A new '+requestType+' print order was saved.\n\nJob ID: '+jobId+'\n\nReview it in Order Management: '+spreadsheet.getUrl());}catch(err){console.error('New order notification failed.');}});
 }catch(err){console.error('New order notification failed.');}
}
