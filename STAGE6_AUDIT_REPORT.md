# Stage 6 Audit Report

## Baseline

This report records the audit findings before Stage 6 fixes. The existing project contains the React/Vite student and admin UI, Express/Mongoose backend, PhonePe SDK adapter, MongoDB models, and Windows Python agent.

At audit time, the local backend and frontend were not running. The environment check found no configured admin bootstrap password/JWT secret, PhonePe merchant credentials, or agent token. No deployment URL or physical printer was provided.

## Findings

| Severity | Finding | Evidence / impact |
|---|---|---|
| Critical | Replayed successful payment status can requeue completed jobs. | The payment status updater sets every verified job to `QUEUED` even when an already-verified payment is processed again. A repeated webhook/status check can therefore create a second physical print. |
| High | Payment order creation is not atomic. | Concurrent requests can both pass the “existing payment” check and create separate provider orders before the unique pending-payment index rejects one database insert. Payment/job updates are also not transactional. |
| High | Single-printer execution has no global lease. | Claims are atomic per job, but there is no cross-agent lock. Two agent processes can claim different jobs concurrently and submit both to the same physical printer. |
| High | Agent API does not enforce HTTPS. | The Python client accepts plain HTTP URLs and sends its agent token in a request header. Plain HTTP is unsafe outside a trusted local development setup. |
| High | Agent status API does not enforce the job state machine. | An authenticated agent may submit allowed status names out of sequence. This weakens recovery and the audit trail around printer handoff. |
| Medium | Page orientation may vary across copies. | PDF processing mutates the same source page for each copy; orientation changes are applied repeatedly to that page object. |
| Medium | Student homepage reports static operational data. | Printer-online, price, upload-size, and page-count claims are hardcoded and can disagree with backend settings or actual printer health. |
| Medium | Student tracking depends on browser session state. | Job/payment access tokens live in `sessionStorage`; tracking is unavailable in a new browser session or after the session data is cleared. |
| Medium | Local document storage is not deployment-portable. | Files live in the backend `uploads` directory. Ephemeral hosting or replacement of the backend instance can lose documents unless persistent storage is configured. |
| Medium | Health endpoint is not a readiness check. | It returns HTTP 200 and `status: ok` even when MongoDB is disconnected; monitoring may treat an unusable backend as healthy. |
| Low | Operational documentation is inconsistent. | Agent setup instructions disagree on Python versions; copy-submission wording does not match the current single-submission implementation. |
| Low | Automated coverage is insufficient for release confidence. | Existing tests cover basic API responses and a few auth/cleanup cases, but do not cover payment idempotency, job transitions, multi-agent serialization, printer processing, or cleanup against Atlas records. |

## Existing protections observed

- Uploads use server-generated filenames, extension/MIME checks, PDF parsing, and a private backend directory.
- Job detail and payment status routes use per-job access tokens; admin endpoints use an admin-role JWT.
- PhonePe calls are routed through the official Node SDK adapter, and webhook validation delegates to the SDK.
- Agent downloads require agent authentication, a verified payment, an assigned job, and an unexpired lease.
- The agent distinguishes spooler submission from physical completion and sends uncertain outcomes to admin review.
- CSV output neutralizes spreadsheet formula prefixes.

## External blockers

- PhonePe Sandbox/production testing requires merchant credentials and a reachable registered webhook.
- Admin functional testing requires configured bootstrap credentials and JWT secret.
- Agent integration testing requires a dedicated token, a reachable backend URL, and the library Windows host.
- Physical output and printer-health behavior require the actual Wi-Fi printer and driver.
- Production QR generation and mobile scanning require the confirmed deployed student-site URL and Android/iPhone devices.

## Stage 6 remediation and current disposition

The code-level findings for payment replay handling, atomic payment-order reservation, single-printer serialization, HTTPS enforcement for remote agents, state-transition validation, copy rotation, dynamic student-facing settings, readiness checks, and configurable persistent upload storage have been addressed. Focused unit tests and temporary Atlas integration checks passed; see [STAGE6_TEST_REPORT.md](STAGE6_TEST_REPORT.md).

Atlas connectivity and transaction support were verified during this work. The payment provider, administrator login, production deployment, final QR/mobile scan, and physical print workflow remain blocked or untested because their required credentials, public URL, or hardware were not available. Do not treat those integrations as release-ready based only on the code changes or automated tests.
