'use strict';
const {chromium}=require('playwright');const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const root=path.join(__dirname,'..');
let html=fs.readFileSync(path.join(root,'apps-script/unpaid-order-picker/Index.html'),'utf8');
html=html.replace(/<\? if \(!pilotMode\) \{ \?>[\s\S]*?<\? \} \?>/g,'')
 .replace(/<\? if\(pilotMode\) \{ \?>hidden<\? \} else \{ \?>[\s\S]*?<\? \} \?>/g,'hidden')
 .replace(/<\? if\(pilotMode\) \{ \?>hidden<\? \} \?>/g,'hidden')
 .replace("<?!= pilotMode ? 'true' : 'false' ?>",'true').replaceAll('<?= operatorEmail ?>','test-operator@example.invalid');
assert.equal(html.includes('<?'),false);
html=html.replace(/https:\/\/print\.geneseelearninglab\.com\/(theme\.css|site\.js|print-pricing\.js)/g,'/$1');
const fixture={jobs:[{id:'PF-99-004',status:'Not marked paid',project:'Unknown status'},{id:'PF-99-003',status:'Complete',project:'Completed print, not paid'},{id:'PF-99-002',status:'Submitted',project:'Cable organizer'}],ambiguousIds:1};
html=html.replace('</head>', '<script>window.google={script:{run:{withSuccessHandler(fn){this.ok=fn;return this},withFailureHandler(fn){this.fail=fn;return this},listUnpaidOrders(){this.ok('+JSON.stringify(fixture)+')}}}};<\/script></head>');
const server=http.createServer((q,r)=>{if(q.url==='/'){r.writeHead(200,{'Content-Type':'text/html'});return r.end(html)}const p=path.join(root,q.url.slice(1));if(!['/theme.css','/site.js','/print-pricing.js'].includes(q.url)){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':q.url.endsWith('.css')?'text/css':'text/javascript'});r.end(fs.readFileSync(p))});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;let browser;try{browser=await chromium.launch({headless:true,args:['--no-sandbox']});
for(const [label,viewport] of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}]]){
 const ctx=await browser.newContext({viewport}),p=await ctx.newPage();let errors=[];p.on('pageerror',e=>errors.push(e.message));await p.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());await p.goto(origin);
 const id=x=>p.locator('#'+x);assert.equal(await id('queueOrder').isEnabled(),true);assert.equal(await p.locator('#queueOrder option').count(),4);assert.ok((await id('queueOrderStatus').innerText()).includes('Duplicate'));await id('queueOrder').selectOption('PF-99-003');await id('loadQueueOrder').click();
 assert.equal(await id('ticketNumber').inputValue(),'PF-99-003');assert.equal(await id('printDescription').inputValue(),'Completed print, not paid');assert.equal(await id('clientName').inputValue(),'');assert.equal(await id('printTime').inputValue(),'');assert.equal(await id('filamentGrams').inputValue(),'');
 await id('clientName').fill('Fictional customer');await id('clientEmail').fill('test@example.invalid');await id('printTime').fill('2.5');await id('filamentGrams').fill('150');await id('quantity').fill('2');await id('designFee').check();assert.equal(await id('estimateTotal').innerText(),'$27.86');await id('generateBtn').click();assert.equal(await id('paymentAmount').inputValue(),'27.86');assert.ok((await id('invoiceBoxPlain').inputValue()).includes('Prepared by: test-operator@example.invalid'));assert.ok((await id('invoiceBoxPlain').inputValue()).includes('Prepared at:'));assert.equal(await id('operator-email').innerText(),'test-operator@example.invalid');assert.equal(await p.getByRole('button',{name:'Copy Email',exact:true}).count(),0);assert.equal(await p.getByRole('button',{name:'Copy Subject',exact:true}).count(),0);assert.equal(await id('emailCompose').isVisible(),false);assert.equal(await id('paymentLink').isVisible(),false);assert.equal(await p.locator('#paymentQR').count(),0);assert.equal(await id('emailCompose').getAttribute('href'),null);assert.equal(await id('paymentLink').getAttribute('href'),null);assert.deepEqual(errors,[]);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),true);
 console.log(label+' mocked protected picker: unpaid selection, autofill, live pricing, test-only outbound disabled, no UI errors.');await ctx.close();
}
}finally{if(browser)await browser.close();server.close()}})().catch(e=>{console.error(e);process.exitCode=1});
