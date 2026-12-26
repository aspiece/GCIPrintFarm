'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.resolve(__dirname,'../Invoice_Generator.html'),'utf8');
// Public entry must not contain even hidden form fields, draft logic, or private data.
assert.doesNotMatch(html,/<(?:form|input|textarea)\b|mailto:|generateInvoice|invoiceMailto|clientName|INVOICE_CC|print-pricing\.js/i);
assert.match(html,/School account sign-in is required/);
assert.equal(html.match(/id="schoolInvoiceLink" href="([^"]+)"/)[1],"https://script.google.com/a/macros/geneseeisd.org/s/AKfycbxPb_Mo0StudWm-64q64IKzbMAtY2NnYJtXbflyR2_1UW2ycaSu6Dsoo8s2oZUSNZJ_/exec");
assert.equal(html.match(/id="paymentLink" href="([^"]+)"/)[1],"https://payments.efundsforschools.com/v3/districts/56317/add-to-cart/3B3KtRq8LrG2%7c78zzRKCjcG78%7cgeneral-item");
const qr=html.match(/id="paymentQR" src="(data:image\/png;base64,[A-Za-z0-9+/=]+)"/)[1];
assert.ok(html.includes('href="'+qr+'" download="GCI-Computer-Helpdesk-eFunds-QR.png"'));
assert.doesNotMatch(html,/<script\s*>/);
console.log('PASS: public school sign-in only, no public invoice form or draft path, unchanged public payment URL and QR.');
