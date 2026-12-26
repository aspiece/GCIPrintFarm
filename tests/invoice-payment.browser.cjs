'use strict';
const { chromium }=require('playwright');
const { PNG }=require('pngjs'); const jsQR=require('jsqr');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const server=http.createServer((req,res)=>{const p=path.resolve(root,req.url==='/'?'Invoice_Generator.html':req.url.slice(1));if(!p.startsWith(root+path.sep)||!fs.existsSync(p)){res.writeHead(404);return res.end()}let ext=path.extname(p);res.writeHead(200,{'Content-Type':ext==='.html'?'text/html':ext==='.js'?'text/javascript':ext==='.css'?'text/css':'application/octet-stream'});res.end(fs.readFileSync(p))});

(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
  let browser;try{
    browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
    for(const [label,viewport] of [['desktop',{width:1280,height:900}],['mobile',{width:390,height:844}]]){
      const context=await browser.newContext({viewport});
      const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
      await page.goto(origin);
      const schoolLink=page.getByRole('link',{name:'Sign in with school Google account'});
      assert.equal(await schoolLink.isVisible(),true);
      assert.equal(await schoolLink.getAttribute('href'),"https://script.google.com/a/macros/geneseeisd.org/s/AKfycbxPb_Mo0StudWm-64q64IKzbMAtY2NnYJtXbflyR2_1UW2ycaSu6Dsoo8s2oZUSNZJ_/exec");
      assert.equal(await page.getByText('@geneseeisd.org',{exact:true}).isVisible(),true);
      for(const selector of ['form','input','textarea','#generateBtn','#emailCompose','a[href^="mailto:"]','script[src="print-pricing.js"]'])assert.equal(await page.locator(selector).count(),0,selector+' cannot be present publicly');
      const raw=fs.readFileSync(path.join(root,'Invoice_Generator.html'),'utf8');
      assert.ok(!/generateInvoice|invoiceMailto|INVOICE_CC|clientName/.test(raw));
      await schoolLink.focus();assert.equal(await schoolLink.evaluate(e=>document.activeElement===e),true);
      if(label==='mobile'){await page.getByRole('button',{name:'Open navigation menu'}).click();assert.equal(await page.locator('#nav-menu').isVisible(),true);await page.keyboard.press('Escape');assert.equal(await page.locator('#nav-menu').isVisible(),false)}
      else assert.equal(await page.locator('#nav-menu').isVisible(),true);
      const qr=page.locator('#paymentQR');assert.equal(await qr.isVisible(),true);
      const png=PNG.sync.read(await qr.screenshot());const decoded=jsQR(new Uint8ClampedArray(png.data),png.width,png.height,{inversionAttempts:'dontInvert'});
      assert.ok(decoded,'QR decodes');assert.equal(decoded.data,"https://payments.efundsforschools.com/v3/districts/56317/add-to-cart/3B3KtRq8LrG2%7c78zzRKCjcG78%7cgeneral-item");
      assert.equal(decoded.data,await page.locator('#paymentLink').getAttribute('href'));
      assert.equal(await page.getByRole('link',{name:'Save QR code'}).getAttribute('href'),await qr.getAttribute('src'));
      const dims=await page.evaluate(()=>({w:document.documentElement.scrollWidth,c:document.documentElement.clientWidth}));assert.ok(dims.w<=dims.c+1,'horizontal overflow');
      assert.equal(errors.length,0);
      if(process.env.SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,label+'-entry.png'),fullPage:true});
      console.log(label+' passed: school-only entry, no anonymous form or draft path, QR and payment link, navigation, focus, no overflow or errors.');
      await context.close();
    }
  }finally{if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
