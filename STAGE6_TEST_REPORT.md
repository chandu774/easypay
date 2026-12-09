# Stage 6 Test Report

## Summary

The Stage 6 code changes are implemented and the focused automated tests pass. Atlas connectivity and safe integration tests against temporary records were verified. This is **not a production sign-off**: PhonePe merchant credentials, administrator bootstrap credentials, a confirmed deployment URL, and the library printer/Windows host are unavailable for end-to-end verification.

Temporary Atlas test jobs, payments, agents, leases, and uploaded files were removed after their checks. No PhonePe order was created and no physical print was attempted.

## Results

| Feature | Status | Result / limits |
|---|---|---|
| Backend regression tests | PASS | `npm test`: 17 tests passed, including demo-payment production gating and multi-format conversion behavior. |
| Production dependency audit | PASS | `npm audit --omit=dev`: 0 vulnerabilities reported. |
| MongoDB Atlas connectivity | PASS | Connected successfully; Atlas reports replica-set support. |
| Health and readiness | PASS | Liveness returns 200; readiness returns 200 when Atlas is connected and 503 while disconnected. |
| PDF upload and persistence | PASS | Valid generated PDF was uploaded, saved as a temporary Atlas job, retrieved with its job token, then removed. |
| Common image upload and preview | PASS | PNG was converted to a private A4 PDF, retrieved through the job-token-protected preview endpoint, and removed after testing. |
| Office file conversion | BLOCKED BY EXTERNAL REQUIREMENT | DOCX/XLSX/PPTX conversion uses LibreOffice on the backend host. LibreOffice is not installed on this workspace; the API correctly returned `DOCUMENT_CONVERSION_UNAVAILABLE`. |
| Queue position display API | PASS | After demo payment, job status returned `QUEUED` with a positive queue position; temporary records were removed. |
| Print settings and backend pricing | PASS | Page/copy/orientation update persisted; returned total matched the configured rate. |
| Corrupt PDF rejection | PASS | Invalid PDF content was rejected with `INVALID_PDF`. |
| Oversized PDF rejection | PASS | A file larger than the configured upload limit was rejected with `UPLOAD_ERROR`. |
| Payment configuration failure safety | PASS | With PhonePe credentials absent, payment creation returned `PHONEPE_NOT_CONFIGURED`; the test job stayed out of the queue and temporary records were removed. |
| Demo successful payment flow and revenue exclusion | PASS | Re-tested through the running API against Atlas: a PDF upload created a payment record with `status: simulated` and `verificationStatus: simulated`; the job entered `QUEUED` at position 4. The record did not match the verified-revenue selector. Temporary job/payment/document records were removed. No provider order or physical print occurred. |
| Payment replay state guard | PASS | Unit tests confirm a repeated verified result does not move completed, cancelled, failed, submitted, or review jobs back to the queue. This is not a real provider/webhook test. |
| Single-printer lease | PASS | Two temporary agents competed for separate verified-state test fixtures; only one acquired the lease. The second fixture remained queued until release. Temporary records were removed. No real payment was made. |
| Agent state transitions and lease renewal | PASS | Invalid transition was rejected; legal pre-spool transitions and lease renewal succeeded; a pre-spool error released the lock. |
| Registered agent token hash validation | PASS | A temporary agent with a mismatched stored token hash was rejected; the test agent was removed. |
| Python Print Agent tests | PASS | 6 unit tests passed for copied-page rotation, selected-page order/copies, HTTPS/redirect enforcement, and duplex gating/print settings. |
| Frontend lint | PASS | No lint errors; 7 existing `react(set-state-in-effect)` warnings remain in `AdminSection.jsx`. |
| Frontend production build | PASS | Vite build succeeded. It reports a large JavaScript/PDF worker bundle (about 1.28 MB each before gzip); consider code splitting before high-traffic deployment. |
| Frontend/API browser workflow | NOT TESTED | The page opened locally and returned HTTP 200, but browser automation was declined. No browser-driven upload/payment/status journey was run. |
| Responsive desktop/tablet/mobile browser check | NOT TESTED | The frontend loaded in a desktop browser view; automated viewport measurements were declined, and no Android/iPhone hardware was used. |
| CORS and reverse-proxy production setup | NOT TESTED | No deployed domain or production reverse proxy was available. |
| Load/performance testing | NOT TESTED | No simultaneous-user or sustained-upload load test was run. |
| Document cleanup against expired Atlas records | NOT TESTED | Cleanup code was not run against existing student records to avoid deleting real documents. |
| Dashboard, payments page, analytics, CSV, settings audit, queue controls | BLOCKED BY EXTERNAL REQUIREMENT | Admin credentials were not configured for authenticated UI/API validation. |
| Admin login success | BLOCKED BY EXTERNAL REQUIREMENT | Requires a configured bootstrap account and JWT secret. Unauthorized and non-admin access rejection tests passed. |
| PhonePe Sandbox order creation and provider status | BLOCKED BY EXTERNAL REQUIREMENT | Requires PhonePe Sandbox client credentials. No provider order was created. |
| PhonePe success/failure/pending callbacks and webhook replay | BLOCKED BY EXTERNAL REQUIREMENT | Requires merchant callback credentials and a reachable registered webhook. Only local payment-state guard tests ran. |
| Actual Print Agent on library Windows host | BLOCKED BY EXTERNAL REQUIREMENT | Requires the configured library computer, printer driver, agent token, and network access. |
| Printer discovery, A4/black-and-white output, actual duplex capability and spooler behavior | BLOCKED BY EXTERNAL REQUIREMENT | Requires the actual printer and a supervised physical test. Duplex commands are covered with mocked driver capability only; the agent reports real driver capability before the UI can enable duplex. |
| Physical print completion and no-duplicate recovery | BLOCKED BY EXTERNAL REQUIREMENT | Spooler acceptance is not physical confirmation; the librarian must test and confirm outcomes. |
| Production deployment | BLOCKED BY EXTERNAL REQUIREMENT | No hosting account, DNS/domain, TLS certificate, production Atlas tier, or production secrets were supplied. |
| Final student QR/mobile scan | BLOCKED BY EXTERNAL REQUIREMENT | Do not create the production QR until the public student URL is confirmed; Android/iPhone devices were unavailable. |

## Bugs found and fixed

1. Repeated authoritative payment success could reset an already completed job to `QUEUED`. Payment/job updates are now transactional and only pre-queue payment states can transition to the queue; verified payment state is not downgraded by later non-success responses.
2. Payment-order creation was vulnerable to concurrent duplicate requests. A pending order and job reservation are now created atomically before contacting PhonePe. Ambiguous provider results remain reserved for librarian reconciliation rather than silently creating another order.
3. Agents could claim separate jobs for the same printer. A MongoDB-backed single-printer lease now serializes claims across agents and is renewed during longer processing.
4. Agent status updates could skip state transitions. The API now validates legal transitions and only accepts agent credentials whose stored hash matches the supplied token.
5. A repeated page rotation could affect copies inconsistently. Each output copy now uses its own page object.
6. Agent HTTP URLs could transmit credentials without TLS. Remote backends now require HTTPS; HTTP is allowed only for loopback development.
7. Student homepage service, price, and upload-limit claims were hardcoded. It now loads public backend settings and reports printer status as unknown when no fresh agent report exists.
8. Readiness reported healthy while MongoDB was disconnected. `/api/health` now returns 503 when the database is not connected; `/api/health/live` remains a process-only check.
9. Upload storage was fixed to the source directory. `UPLOAD_DIRECTORY` now supports a private persistent mount for a deployment.
10. The first live agent-lease integration run found that lease renewal did not accept the initial `CLAIMED` state. The renewal state filter was corrected and the integration test then passed.
11. Demo payments previously risked appearing indistinguishable from provider-verified transactions. They are now persisted as `simulated`, excluded from verified-revenue selectors, and explicitly filterable in the admin payments page.
12. The student workflow now accepts PDF, JPG/JPEG, PNG, DOCX, XLSX, and PPTX uploads, converts supported non-PDF files to private PDFs for preview/printing, and shows queue position. Office conversion still requires LibreOffice on the backend host.
13. Duplex is only made available when both the administrator setting and a recent online agent heartbeat confirm the installed printer driver's duplex capability; the Windows agent independently enforces that capability.

## Remaining release requirements

- Configure and verify administrator bootstrap credentials and `ADMIN_JWT_SECRET`.
- Obtain PhonePe Sandbox credentials, register the public webhook, and run verified success/failure/pending and replay tests. Do not mark test payments successful manually.
- Select the production domain/hosting URL, set HTTPS/CORS/proxy values, and verify persistent private storage plus backups.
- Run the Python agent on the library Windows computer, verify agent registration and printer discovery, and perform supervised physical tests for page ranges, orientation, paper size, monochrome output, and copies.
- Confirm each uncertain spooler outcome manually. Do not automatically retry any job whose physical outcome is unknown.
- Configure the final student URL, generate the student-only QR, then scan it from Android and iPhone.
- Perform admin dashboard, CSV, cleanup, responsive-browser, and load tests against the configured deployment.

