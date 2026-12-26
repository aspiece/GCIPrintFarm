# Google Sheets invoice pilot | Fictional data only

This replaces the proposed private CRM server **for now** with a narrow invoice workflow using native Sheets and a spreadsheet-bound Apps Script. It does not change the live print farm, existing public request/queue scripts, Google Sheets permissions, or school payment link. The old invoice generator's Sheets URL is a placeholder; do not configure an anonymous write endpoint.

## Operator workflow
- The owner-only test workbook has three tabs: **Create Invoice**, **Invoice Register**, **Payment Log**.
- Fill a fictional job ID TEST-0000, hours, grams, quantity, design fee and exemption flags. The form calculates a draft with the same current rates as print-pricing.js, with rounded line totals. These are test values, not approved tax/accounting policy. Confirm policy and rounding with the school before production.
- Save a reviewed draft through the bound script menu. The unique job ID prevents duplicates; a conflict must be reviewed, not overwritten.
- Once an approved fictional invoice is issued (no mail is sent by this script), select its row and mark issued. Record each distinct verified fictional receipt. The register computes received, balance and payment state from the log; it rejects duplicate/conflicting/overpaid receipts. No automatic real payments or invoice issuance.
- Sample totals: TEST-0001 $27.86 draft; TEST-0002 $4.56 issued with $2.00 receipt, $2.56 balance. TEST-0003 form demonstrates $27.86. All examples are fictional.
- A Google Sheet is not access control at row level. Keep this workbook owner-only and do not paste names, emails, files, account information or actual student data. A future live version belongs only in the district-approved account, with authorized staff editors, verified no public access, protected formulas/ranges, roles, receipt reconciliation, ownership, and backup policy. Never move personal/school financial records across environments or connect a private ledger to the public queue.

## Install the script in the private test workbook
1. Open the owner-only fictional invoice workbook. Extensions → Apps Script. Use a new bound project for this workbook, not the management sheet or existing public Apps Script project.
2. Replace the default code in that **new sandbox only** with `Code.gs`; save. Reload the workbook, then use **Print Invoices (TEST)**. If Google requests authorization, review the limited Sheets scopes in your own account. This script deliberately has no doGet, doPost, MailApp, GmailApp, UrlFetchApp, payment API, or trigger installer; do not deploy it as a web app.
3. Try saving TEST-0003. Repeating the same order must not create a second row. Mark the test row issued, then record a unique test receipt, e.g. TEST-RECEIPT-003 for $10. Verify balance $17.86 and Partially paid. Verify exact remainder and duplicate receipt behavior. Delete only fictional rows if desired; don't use this test record to bill a customer.
4. Review the production plan before enabling real inputs or copying changes into the existing website. Keep school-approved payment method and records authoritative. If integration later becomes necessary, use an authenticated district-only page or bound menu, server-calculated pricing and durable invoice IDs; never use a public/no-cors POST to a private ledger or claim successful writes without confirmed responses.

## Evidence
- Connected Google Sheets: owner-only permission verified; form calculation $27.86; register shows $2 partial received / $2.56 remaining on fictional invoice. Currency/date fields, validations and formulas verified through Sheets API. Visually inspected the form, register (including paid balance columns), and payment log in Google Sheets.
- 19 automated checks passed on the actual Apps Script functions using synthetic in-memory sheet mocks: draft parity, tax exemption, malformed input rejection, idempotency, conflicting IDs, issued gating, partial/exact/overpayment handling, duplicate receipts and formula shape.
- 2026-12-26: Installed the bound script in the separate owner-only fictional workbook. Added @OnlyCurrentDoc, and the Google authorization screen explicitly limited access to spreadsheets in which this script is installed. No web-app deployment.
- Executed the actual menu: saved PILOT-TEST-0003 for $27.86, repeated save returned existing invoice, marked issued (no message sent), recorded two fictional receipts ($10 and $17.86), repeated the final receipt returned already recorded. Verified readback: exactly one invoice row, two matching receipt rows, $27.86 received, $0.00 balance, Paid. No production deployment or real data connection.
- Run `node apps-script/invoicing-pilot/test.cjs` from the repository root for the local mock checks.
