/** @OnlyCurrentDoc */
/**
 * GCI Print Invoice pilot, fictional data only.
 * Bind to a private copy of the invoice pilot workbook. No public web app, no
 * outbound email, no payment API, no access to the live print queue.
 */
const PILOT_REGISTER_HEADERS = ['Invoice ID','Job ID','Created UTC','Hours / item','Grams / item','Quantity','Design fee?','Tax exempt?','Machine + setup','Material','Design charge','Subtotal','Tax','Total','Issue state','Received','Balance','Payment status'];
const PILOT_PAYMENT_HEADERS = ['Receipt reference','Invoice ID','Amount received','Recorded UTC'];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Print Invoices (TEST)')
    .addItem('Save draft from form','savePilotDraft')
    .addItem('Mark selected invoice issued','markPilotIssued')
    .addItem('Record verified test receipt','recordPilotReceipt')
    .addToUi();
}
function assertPilot_(ss) {
  const form=ss.getSheetByName('Create Invoice'), register=ss.getSheetByName('Invoice Register'), payments=ss.getSheetByName('Payment Log');
  if (!form || !register || !payments || form.getRange('A1').getValue() !== 'GCI Print Invoice | TEST ONLY') throw new Error('Not the fictional invoice pilot workbook.');
  if (register.getRange(1,1,1,PILOT_REGISTER_HEADERS.length).getValues()[0].join('|') !== PILOT_REGISTER_HEADERS.join('|') ||
      payments.getRange(1,1,1,PILOT_PAYMENT_HEADERS.length).getValues()[0].join('|') !== PILOT_PAYMENT_HEADERS.join('|')) throw new Error('Pilot sheet structure changed. Stop and review.');
  return {form,register,payments};
}
function withPilotLock_(fn) {
  const lock=LockService.getDocumentLock();
  if (!lock || !lock.tryLock(10000)) throw new Error('Another invoice operation is running. Retry shortly.');
  try { const result=fn(assertPilot_(SpreadsheetApp.getActiveSpreadsheet())); SpreadsheetApp.flush(); return result; }
  finally {lock.releaseLock();}
}
function pilotRows_(sheet,width) {
  const n=sheet.getLastRow();
  return n < 2 ? [] : sheet.getRange(2,1,n-1,width).getValues();
}
function pilotNumber_(n,max) {
  return typeof n==='number' && Number.isFinite(n) && n>=0 && n<=max && Math.abs(n*100-Math.round(n*100))<1e-7;
}
function pilotCents_(n) { return Math.round(n*100+1e-8); }
function pilotDraft_(values) {
  const [job,hours,grams,quantity,design,exempt]=values;
  if (typeof job!=='string'||!/^TEST-[0-9]{4}$/.test(job)) throw new Error('Use a fictional TEST-0000 job ID.');
  if (!pilotNumber_(hours,500)||!pilotNumber_(grams,100000)) throw new Error('Enter valid nonnegative hours and grams (max two decimal places).');
  if (!Number.isInteger(quantity)||quantity<1||quantity>1000) throw new Error('Enter a whole quantity from 1 to 1000.');
  if (!['Yes','No'].includes(design)||!['Yes','No'].includes(exempt)) throw new Error('Select Yes or No for each option.');
  // Match the existing print-pricing.js rates in this TEST ONLY version.
  const machine=Math.round((Math.round(hours*100)*150/100+200)*quantity+1e-8);
  const material=Math.round(Math.round(grams*100)*2/100*quantity+1e-8);
  const designFee=design==='Yes'?500*quantity:0, subtotal=machine+material+designFee;
  const tax=exempt==='Yes'?0:Math.round(material*6/100+1e-8);
  return {invoiceId:'PILOT-'+job,job,hours,grams,quantity,design,exempt,
    machine:machine/100,material:material/100,designFee:designFee/100,subtotal:subtotal/100,tax:tax/100,total:(subtotal+tax)/100};
}
function pilotFormulas_(r) {
  return [
    '=IF(A'+r+'="","",ROUND(SUMIF(\'Payment Log\'!B:B,A'+r+',\'Payment Log\'!C:C),2))',
    '=IF(A'+r+'="","",IF(O'+r+'="Voided",0,ROUND(N'+r+'-P'+r+',2)))',
    '=IF(A'+r+'="","",IF(O'+r+'="Draft","Draft",IF(O'+r+'="Voided","Voided",IF(Q'+r+'<0,"Review overpayment",IF(Q'+r+'=0,"Paid",IF(P'+r+'>0,"Partially paid","Unpaid"))))))'
  ];
}
function savePilotDraftCore_(s,values) {
  const d=pilotDraft_(values);
  const existing=pilotRows_(s.register,18).filter(r=>r[0]===d.invoiceId||r[1]===d.job);
  if (existing.length>1) throw new Error('Duplicate job or invoice records already exist. Review manually.');
  if (existing.length===1) {
    const old=existing[0], expected=[d.hours,d.grams,d.quantity,d.design,d.exempt,d.machine,d.material,d.designFee,d.subtotal,d.tax,d.total];
    if (old[0]===d.invoiceId&&old[1]===d.job&&expected.every((v,i)=>old[i+3]===v)) return 'Draft already saved: '+d.invoiceId;
    throw new Error('This job already has an invoice with different values. Review it instead of creating a duplicate.');
  }
  const next=s.register.getLastRow()+1;
  s.register.appendRow([d.invoiceId,d.job,new Date().toISOString(),d.hours,d.grams,d.quantity,d.design,d.exempt,d.machine,d.material,d.designFee,d.subtotal,d.tax,d.total,'Draft',...pilotFormulas_(next)]);
  return 'Draft saved: '+d.invoiceId+' | $'+d.total.toFixed(2);
}
function pilotInvoiceRecord_(s,invoiceId) {
  if (typeof invoiceId!=='string'||!/^PILOT-TEST-[0-9]{4}$/.test(invoiceId)) throw new Error('Select a valid fictional invoice.');
  const found=pilotRows_(s.register,18).map((r,i)=>({row:r,index:i+2})).filter(x=>x.row[0]===invoiceId);
  if (found.length!==1) throw new Error('Invoice must match exactly one saved record.');
  return found[0];
}
function markPilotIssuedCore_(s,invoiceId) {
  const found=pilotInvoiceRecord_(s,invoiceId);
  if(found.row[14]==='Issued') return 'Already marked issued: '+invoiceId;
  if(found.row[14]!=='Draft') throw new Error('Only a draft may be marked issued.');
  s.register.getRange(found.index,15).setValue('Issued');
  return 'Marked issued for testing: '+invoiceId+' (no email was sent).';
}
function recordPilotReceiptCore_(s,invoiceId,receipt,amount) {
  if(typeof receipt!=='string'||!/^TEST-RECEIPT-[0-9]{3,6}$/.test(receipt)) throw new Error('Use a fictional TEST-RECEIPT-000 reference.');
  if(!pilotNumber_(amount,1000000)||amount<=0) throw new Error('Enter a positive receipt amount, up to two decimal places.');
  const f=pilotInvoiceRecord_(s,invoiceId), all=pilotRows_(s.payments,4);
  const existing=all.filter(r=>r[0]===receipt);
  if(existing.length>1) throw new Error('Duplicate receipt records require review.');
  if(existing.length===1) {
    if(existing[0][1]===invoiceId&&pilotCents_(existing[0][2])===pilotCents_(amount)) return 'Receipt already recorded: '+receipt;
    throw new Error('Receipt reference already belongs to a different invoice or amount.');
  }
  if(f.row[14]!=='Issued') throw new Error('Only a marked-issued invoice can receive a payment.');
  if(!pilotNumber_(f.row[13],1000000)) throw new Error('Invalid invoice total. Review manually.');
  const received=all.filter(r=>r[1]===invoiceId).reduce((sum,r)=>{if(!pilotNumber_(r[2],1000000)||r[2]<=0)throw new Error('Invalid prior receipt. Review manually.');return sum+pilotCents_(r[2]);},0);
  if(received+pilotCents_(amount)>pilotCents_(f.row[13])) throw new Error('Receipt exceeds amount outstanding. Review manually.');
  s.payments.appendRow([receipt,invoiceId,amount,new Date().toISOString()]);
  return 'Test receipt recorded: '+receipt+' | $'+amount.toFixed(2);
}
function pilotAlert_(operation) {
  const ui=SpreadsheetApp.getUi();
  try {ui.alert(operation());} catch(e) {ui.alert('Not saved: '+e.message);}
}
function savePilotDraft() {
  pilotAlert_(()=>withPilotLock_(s=>savePilotDraftCore_(s,s.form.getRange('B4:B9').getValues().map(r=>r[0]))));
}
function markPilotIssued() {
  const ui=SpreadsheetApp.getUi(),ss=SpreadsheetApp.getActiveSpreadsheet(),sheet=ss.getActiveSheet(),row=sheet.getActiveRange().getRow();
  if(sheet.getName()!=='Invoice Register'||row<2){ui.alert('Select an invoice row in Invoice Register.');return;}
  const id=sheet.getRange(row,1).getValue();
  if(ui.alert('TEST ONLY: mark '+id+' issued? This sends no email.',ui.ButtonSet.YES_NO)!==ui.Button.YES)return;
  pilotAlert_(()=>withPilotLock_(s=>markPilotIssuedCore_(s,id)));
}
function recordPilotReceipt() {
  const ui=SpreadsheetApp.getUi();
  const ask=(label)=>{const result=ui.prompt(label,ui.ButtonSet.OK_CANCEL);return result.getSelectedButton()===ui.Button.OK?result.getResponseText().trim():null;};
  const id=ask('Fictional invoice ID (PILOT-TEST-0001)');if(id===null)return;
  const receipt=ask('Unique test receipt reference (TEST-RECEIPT-001)');if(receipt===null)return;
  const amountText=ask('Amount confirmed in fictional district receipt (USD)');if(amountText===null)return;
  if(!/^\d+(?:\.\d{1,2})?$/.test(amountText)){ui.alert('Use a positive number with up to two decimal places.');return;}
  if(ui.alert('Record $'+amountText+' against '+id+' using '+receipt+'? Test only.',ui.ButtonSet.YES_NO)!==ui.Button.YES)return;
  pilotAlert_(()=>withPilotLock_(s=>recordPilotReceiptCore_(s,id,receipt,Number(amountText))));
}
