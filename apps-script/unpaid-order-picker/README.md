# Signed-in unpaid order picker

Purpose: replace public print-queue based selection with actual order billing status. Existing spreadsheet sharing and public queue are unchanged. No writes, email API, payment API or anonymous lookup.

Source schema checked Dec 26, 2026: Submissions B=Job ID, C=Status (contains Paid), I=Project Type, J=Project Name. The sheet also has another Status header; do not use it or pickup state to decide billing eligibility. Include valid unique order IDs with any status except Paid (case-insensitive), including blank status labeled Not marked paid. Exclude ambiguous duplicate IDs from selection and warn staff. No names, emails, notes or file links read.

## Prepare privately
Create a new school-owned Apps Script project, not the existing public submission script. Add Code.gs, Index.html and manifest. Enable the advanced Sheets service and read-only Sheets scope. Configure Script Properties APP_MODE=TEST, SCHOOL_DOMAIN=geneseeisd.org, ACCESS_POLICY=DOMAIN, ORDER_SHEET_ID only after LIVE approval. The owner approved school-domain sign-in initially; later switch to ACCESS_POLICY=ALLOWLIST with OPERATOR_ROLES_JSON. No real identities or sheet ID in public source. Deployment requires district domain sign-in, executes as deploying school owner, and rechecks the active user's actual identity on both page access and every lookup. Reject blank identities, exact-domain mismatches, and unauthorized users in ALLOWLIST mode. Verify the school domain is the user's approved scope; fail closed. Verify availability for students' actual school accounts; if different domain or unavailable, do not weaken access or deploy anonymously.

TEST: all data fictional, no live spreadsheet lookup, email/payment links and payment QR disabled. TEST does not prove actual Workspace sign-in; separately test owner, Dominic, signed-in school user, outside-domain user, signed-out identity, and optional allowlist denial. Confirm correct school ownership and scopes. Verify the actual TEST deployment and get confirmation before setting LIVE.

LIVE: read-only batchGet of B:C and I:J only; no permissions changes, no paid marking, no invoice or order writes. Operator manually enters customer and actual print details. The existing eFunds/QR/email handoff works as in the public standalone generator. Marking an order Paid remains a separate staff-verified workflow. Because the existing sheet allows link-based editing, its billing statuses must be staff reviewed; the app doesn't resolve the existing link-sharing risk.

Tests: node tests/unpaid-orders.test.cjs; Playwright tests/unpaid-order-picker.browser.cjs uses mocked authorized TEST results with no actual spreadsheet/network access. This package remains staged until real Google school authentication is verified.

## Operator attribution
The signed-in user's verified email is injected server-side (fictional identity in TEST). Each invoice preview and email draft includes Prepared by and the Eastern Time preparation timestamp. This is not evidence of sending. The actual sender and CC are verified in the delivered email; a future separate private audit log should track draft opened and staff-confirmed sent separately. No additional OAuth scopes are required for attribution.
