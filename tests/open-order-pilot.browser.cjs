'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const server=http.createServer((req,res)=>{const f=path.resolve(root,req.url==='/'?'Invoice_Order_Pilot.html':req.url.slice(1));if(!f.startsWith(root+path.sep)||!fs.existsSync(f)){res.writeHead(404);return res.end()}const ext=path.extname(f);res.writeHead(200,{'Content-Type':ext==='.html'?'text/html':ext==='.js'?'text/javascript':ext==='.css'?'text/css':'application/octet-stream'});res.end(fs.readFileSync(f))});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;let browser;try{
 browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 for(const [label,viewport] of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}]]){
  const context=await browser.newContext({viewport});const p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));await p.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());await p.goto(origin);
  const id=n=>p.locator('#'+n),value=n=>id(n).inputValue(),txt=n=>id(n).innerText();assert.equal(await id('generateBtn').isEnabled(),false);
  assert.equal(await p.locator('#openOrder option[value="TEST-0104"]').count(),0);
  await id('openOrder').selectOption('TEST-0103');assert.equal(await id('generateBtn').isEnabled(),false);
  await id('openOrder').selectOption('TEST-0101');assert.equal(await value('clientName'),'Sample Staff A');assert.equal(await value('clientEmail'),'staff-a@example.invalid');assert.equal(await value('ticketNumber'),'TEST-0101');assert.equal(await value('printDescription'),'Cable organizer');assert.equal(await value('printTime'),'');assert.equal(await value('filamentGrams'),'');assert.equal(await value('quantity'),'');
  assert.equal(await txt('estimateTotal'),'Not available');
  await id('printTime').fill('2.5');await id('filamentGrams').fill('150');await id('quantity').fill('2');await id('designFee').check();assert.equal(await txt('estimateTotal'),'$27.86');
  if(process.env.SCREENSHOT_DIR)await p.screenshot({path:path.join(process.env.SCREENSHOT_DIR,label+'-order.png'),fullPage:true});
  await id('generateBtn').click();assert.equal(await id('emailSection').isVisible(),true);assert.equal(await value('paymentAmount'),'27.86');assert.equal(await id('emailCompose').getAttribute('href'),null);assert.equal(await id('paymentLink').getAttribute('href'),null);
  await id('saveTestInvoice').click();assert.equal(await id('saveTestInvoice').isEnabled(),false);assert.equal(await id('generateBtn').isEnabled(),false);assert.ok((await txt('testBalance')).includes('Draft | Remaining balance: $27.86'));
  await id('openOrder').selectOption('TEST-0102');assert.equal(await value('printTime'),'');assert.equal(await id('emailSection').isVisible(),false);
  await id('openOrder').selectOption('TEST-0101');assert.equal(await id('emailSection').isVisible(),true);assert.equal(await value('paymentAmount'),'27.86');
  await id('pilotRole').selectOption('operator');await id('markTestIssued').click();assert.equal(await id('recordTestReceipt').isEnabled(),false);
  await id('pilotRole').selectOption('staff');await id('receiptRef').fill('TEST-RECEIPT-001');await id('receiptAmount').fill('10');await id('recordTestReceipt').click();assert.ok((await txt('testBalance')).includes('Partially paid | Remaining balance: $17.86'));
  await id('receiptRef').fill('TEST-RECEIPT-001');await id('receiptAmount').fill('10');await id('recordTestReceipt').click();assert.ok((await txt('payment-status')).includes('Not recorded'));assert.ok((await txt('testBalance')).includes('$17.86'));
  await id('receiptRef').fill('TEST-RECEIPT-002');await id('receiptAmount').fill('17.87');await id('recordTestReceipt').click();assert.ok((await txt('payment-status')).includes('Not recorded'));
  await id('receiptAmount').fill('17.86');await id('recordTestReceipt').click();assert.ok((await txt('testBalance')).includes('Paid | Remaining balance: $0.00'));
  if(process.env.SCREENSHOT_DIR)await id('emailSection').screenshot({path:path.join(process.env.SCREENSHOT_DIR,label+'-review.png')});
  await id('openOrder').selectOption('TEST-0102');assert.equal(await p.locator('#openOrder option[value="TEST-0101"]').count(),0);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),true);assert.deepEqual(errors,[]);console.log(label+' passed order selection, billing isolation, role checks, receipt balance, paid filter, no external mail/payment actions.');await context.close();
 }
}finally{if(browser)await browser.close();server.close()}})().catch(e=>{console.error(e);process.exitCode=1});
