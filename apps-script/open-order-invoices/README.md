# Open order invoice integration pilot

Status: **fictional prototype only**. Never deploy this branch as the live operator portal or connect the synthetic page to live records. No private data, payment transactions or production email are used.

## Intended workflow
1. Sign in with an approved school account.
2. Select an open order by unique Job ID. Display print status and separate billing status. Paid orders leave the open list; existing drafts can be revisited without duplicates.
3. Retrieve only that order's client name, email and project description; do not expose file links, other notes or the full sheet. Confirm actual print hours, whole grams and quantity. The current Submissions sheet has only estimated time (student requests) and staff quantities sometimes in notes, so do not estimate or silently parse as final actuals.
4. Calculate the same approved pricing, save an immutable invoice draft keyed by Job ID, and compose the invoice in the operator's own school email account with approved CCs. Mark issued only after the operator confirms they actually sent it.
5. Staff verify eFunds receipt against district report. Record unique confirmed receipts in a private ledger; partial receipts reduce outstanding balance; Paid means zero balance, not a link click or email draft.

## Data model
Existing Submissions: B Job ID, D/E name, H project title, P print status, S email; R pickup status. Validate exact headers and unique IDs. Order selection returns Job ID, label, print/billing status. A second authorized lookup returns only the chosen record's necessary customer data. Keep print status independent of the billing ledger.

The school-owned fictional invoice register pilot already demonstrates locking, one invoice per Job ID, cents-based calculations, duplicate receipt protection and balance tracking. Reuse that contract, not a second ledger.

## Authorization and deployment requirements (not satisfied by this prototype)
- Current order Sheet allows anyone with its link to edit. Restrict it to identified staff after explicit approval, check actual ownership and confirm submit/queue service continues to operate. Keep public queue endpoint unchanged. Do not share that sheet with student operators.
- Separate privately deployed Google Apps Script web app, owned by school-approved account, with school sign-in and explicit allowlist of staff + student operators. Validate actual student identity domain and school admin policies before deployment. Apps Script execution as owner requires reliable active-user identity; if unavailable or blank, deny (not fallback to owner). If Workspace cannot reliably identify authorized operators, stop and choose a district-approved authenticated backend. No anonymous read or write endpoints.
- The server rechecks current signed-in identity, matching explicit allowlist role, every time it lists orders, reads a selected order, saves, marks issued or records receipts. Never accept client-supplied role or session identity. Students may create/issue invoices only for authorized jobs; staff-only receipt recording. Staff approve actual student access and scope, and can revoke it. Keep credentials and access list out of GitHub and public JavaScript.
- Restricted data returned only to authorized operators. No personal data in URLs, public queue JSON, localStorage or source control. No actual send/payment in tests. Verify anonymous, unlisted, authorized student, authorized staff, revoked user and direct server calls before any production change.
- Use lock, unique Job ID, server-side validation, audit identity/timestamps and exact confirmed receipts. Marking issued must not claim a mailto handoff was sent.
- Verify school-owned target Sheet, allowlist, pilot auth and production access separately; no sharing changes or live deployment without confirmation.

## How to test the prototype
Open `Invoice_Order_Pilot.html` from a local checkout of this branch. The page uses only fictional TEST IDs and synthetic people. Test roles are simulated in the browser (not real security). State is in-memory only and clears after refresh. This UI is not an authenticated production app.

Tests: `npm install --no-save --ignore-scripts playwright@1.62.1 && npx playwright install chromium && node tests/open-order-pilot.browser.cjs`. Run on desktop and mobile; CI captures screenshots. No live data access and no real emails/payments.
