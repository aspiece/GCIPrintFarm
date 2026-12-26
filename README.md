# GCI Print Lab
Student-operated 3D printing lab at [print.geneseelearninglab.com](https://print.geneseelearninglab.com).

## Ordering and invoicing only

The order management workflow deliberately does not track printer assignment, print progress, or pickup status. Printer operation and training remain separate educational resources.

1. The requester uses [Request a Print](https://print.geneseelearninglab.com/requests.html) and receives a ticket by email.
2. An operator reviews the request in the school-owned Google Sheet.
3. When actual charges are ready, the operator signs into the [Invoice Generator](https://print.geneseelearninglab.com/Invoice_Generator.html) using an @geneseeisd.org account and selects an unpaid order.
4. The operator reviews the itemized total and opens an email draft with all five required CC recipients. The draft includes the signed-in preparer and preparation time. Opening a draft does not prove it was sent.
5. Customers pay through the official eFunds payment page using the invoice amount and ticket. The QR code opens eFunds only. Mark Paid after an authorized person verifies the receipt and amount.

Order status choices: Order received, Needs follow-up, Ready to invoice, Invoice draft prepared, Invoice sent, Paid, Cancelled. Paid and cancelled orders are excluded from the private invoice selector; duplicate IDs require manual review. The former public queue URL is an informational page and no longer displays order records.

## Google Sheets

The existing school-owned Order Management workbook is the source. Keep the current Submissions column layout stable:
- B: Job ID; C: Status; D: Request Type; E:F: customer name; G: department.
- I:J: project type and name; K: file link; M: color; N: email; O: revision link; P: notes.
- U: Quantity. Older records may lack a structured quantity; confirm before invoicing.
- L, Q:R and T are hidden legacy columns; the former Queue tab is hidden. **Do not delete legacy records or move columns without coordinating both deployed Apps Script projects.** T retains the previous column-C statuses. Historical printing status is not proof an invoice was sent.

The public order intake's Apps Script uses the actual sheet mapping, a lock and existing job IDs when issuing new tickets, required-field validation, and literal text. Use [apps-script/Code.gs](apps-script/Code.gs) as the maintained source, and update the existing web-app deployment rather than changing the URL. It sends confirmation and configured new-order alerts after a successful save. It publishes no order details through GET. Old printing-status and pickup notifications are inactive.

The private invoice picker is deployed from the dedicated school Apps Script project. Its maintained source and tests are in [the order-only-invoice-picker branch](https://github.com/aspiece/GCIPrintFarm/tree/order-only-invoice-picker/apps-script/unpaid-order-picker). It requires the school domain, uses read-only Sheets access, and reads only the ticket, order status, project fields and quantity. It does not write to Sheets, send mail, or process payment.

### Security and follow-up
- Keep credentials and real student/customer records out of the repository. The web app URLs are not credentials.
- School sign-in protects the invoice interface; it does not change Drive file permissions. The current broader sharing of Order Management and the upload folder should be restricted after confirming the authorized staff and student operators and testing uploads.
- A separate private invoice history and payment reconciliation workflow are future work. An email draft and a payment-page visit are not recorded payments.

## Training and print lab
The site includes [training](https://print.geneseelearninglab.com/training/), [print lab information](https://print.geneseelearninglab.com/print-farm.html), [resources](https://print.geneseelearninglab.com/resources.html), [projects](https://print.geneseelearninglab.com/projects.html), and the [instructor guide](https://print.geneseelearninglab.com/instructor.html). These teach printer operation, file review, and safety without tracking production status in the order system.

## Testing
Use synthetic records only. Run `node tests/order-intake.test.cjs` and the ordering-only site browser checks. The protected invoice picker has separate school-domain and browser tests in its branch. Never send a real invoice or charge a real payment during testing.
