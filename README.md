# E-Way to Print

Mobile-first library printing system. The React app preserves student upload and PDF preview, with an Express/MongoDB backend, PhonePe checkout integration, a Windows print agent, and a role-protected administrator console.

## Project structure

```text
frontend/
backend/
  config/
  controllers/
  middleware/
  models/
  routes/
  services/
  uploads/
  utils/
deployment/
print-agent/
```

## Prerequisites

- Node.js 20 or newer
- npm
- MongoDB Atlas cluster

## MongoDB Atlas setup

1. Create a MongoDB Atlas project and cluster.
2. Create a database user with read/write access.
3. Add the backend computer's current IP address to Atlas Network Access.
4. Copy `backend/.env.example` to `backend/.env`.
5. Replace `MONGODB_URI` with your Atlas connection string.
6. Configure `ADMIN_BOOTSTRAP_PASSWORD` and `ADMIN_JWT_SECRET` as described below.

Never commit `backend/.env`. The repository `.gitignore` excludes environment files.

## Backend setup

```powershell
cd C:\Users\nikhi\OneDrive\Desktop\lib\backend
npm install
npm run dev
```

The backend runs at `http://localhost:5000`.

## Frontend setup

```powershell
cd C:\Users\nikhi\OneDrive\Desktop\lib\frontend
npm install
npm run dev
```

The frontend runs at `http://localhost:5173` and proxies `/api` requests to port 5000.

Run both processes in separate terminals.

## Stage 2 environment variables

| Variable | Purpose |
|---|---|
| `PORT` | Backend port |
| `MONGODB_URI` | MongoDB Atlas connection URI |
| `FRONTEND_URL` | Allowed frontend origin |
| `TRUST_PROXY` | Set to `true` only when exactly one trusted reverse proxy is in front of Express |
| `UPLOAD_DIRECTORY` | Private persistent document directory; blank uses `backend/uploads` |
| `LIBREOFFICE_PATH` | Optional path to LibreOffice `soffice` executable for DOC/DOCX/XLSX/PPTX conversion |
| `MAX_UPLOAD_SIZE_MB` | Maximum PDF size |
| `MAX_PAGE_COUNT` | Maximum PDF page count |
| `MAX_COPIES` | Maximum copies |
| `PRICE_PER_PAGE` | Initial backend-calculated price |
| `DUPLEX_AVAILABLE` | Whether duplex is currently supported |
| `FILE_RETENTION_DAYS` | Default document retention period |
| `PHONEPE_CLIENT_ID` | PhonePe merchant client ID |
| `PHONEPE_CLIENT_SECRET` | PhonePe merchant client secret |
| `PHONEPE_CLIENT_VERSION` | PhonePe client version, normally `1` |
| `PHONEPE_ENV` | `SANDBOX` or `PRODUCTION` |
| `PHONEPE_REDIRECT_URL` | Frontend payment result URL |
| `PHONEPE_CALLBACK_USERNAME` | Username configured for PhonePe callbacks |
| `PHONEPE_CALLBACK_PASSWORD` | Password configured for PhonePe callbacks |
| `DEMO_PAYMENT_ENABLED` | In non-production only: set `true` to simulate successful payment and queue the job; set `false` to require PhonePe |
| `ADMIN_BOOTSTRAP_USERNAME` | Username used to create the first administrator |
| `ADMIN_BOOTSTRAP_PASSWORD` | Initial administrator password (at least 12 characters) |
| `ADMIN_JWT_SECRET` | Private signing secret (at least 32 characters) |
| `AGENT_TOKEN` | Shared agent credential (at least 32 random characters) |
| `AGENT_LEASE_SECONDS` | Single-printer job lease duration, 30–3600 seconds |

## PhonePe Stage 3 setup

1. Obtain Sandbox client credentials from the PhonePe merchant portal.
2. Set the variables in `backend/.env`.
3. Configure `PHONEPE_REDIRECT_URL` as a publicly reachable frontend URL in deployed environments.
4. Configure a callback username and password in the PhonePe merchant dashboard and set matching values in `backend/.env`.
5. Register the public webhook URL as:

```text
https://<backend-host>/api/payments/webhook
```

The backend uses `@phonepe-pg/pg-sdk-node` 2.0.6 and the official `StandardCheckoutClient` methods.

### Payment APIs

- `POST /api/payments/create`
- `GET /api/payments/status/:merchantOrderId`
- `POST /api/payments/webhook`

Payment creation and status requests require `X-Job-Token`.

Example payment creation:

```powershell
curl.exe -X POST http://localhost:5000/api/payments/create `
  -H "Content-Type: application/json" `
  -H "X-Job-Token=REPLACE_WITH_ACCESS_TOKEN" `
  -d '{\"jobId\":\"EWP-REPLACE\"}'
```

The backend recalculates the amount in paise, creates one pending order per job, and never trusts a frontend amount. Status and webhook processing only update MongoDB after SDK verification and amount validation.

For local demonstrations, `DEMO_PAYMENT_ENABLED=true` simulates success and queues the job without contacting PhonePe. Demo records have `simulated` payment/verification statuses and are excluded from revenue totals. The mode is forcibly disabled whenever `NODE_ENV=production`; set `DEMO_PAYMENT_ENABLED=false` in deployments.

Without PhonePe credentials, the backend safely returns `PHONEPE_NOT_CONFIGURED`. It never marks a job paid or moves it into a print queue.

## API

- `GET /api/health/live` — process liveness, independent of MongoDB
- `GET /api/health` — readiness; returns HTTP 503 unless MongoDB is connected
- `POST /api/jobs/upload`
- `GET /api/jobs/:jobId`
- `PUT /api/jobs/:jobId/settings`
- `GET /api/jobs/settings/public` — safe student-facing upload/pricing limits
- `GET /api/jobs` — requires an administrator Bearer JWT

Upload form field: `document` for one supported document. To merge multiple PDFs in selection order into one preview, print job, payment, and queue position, send up to 10 PDF files using repeated `documents` fields. The combined upload must fit the configured file-size and page-count limits. Multiple-file batches accept PDFs only; images and Office documents remain supported one at a time.

Job detail and settings requests require `X-Job-Token`, which is returned only when the job is uploaded.
After a verified payment, the student is redirected to `/queue`, which shows the private job status, queue position, and an estimated completion time when recent confirmed print-duration history is available. The estimate uses the median duration of up to 20 jobs completed in the previous 30 days, includes jobs ahead and the active print job, and is withheld while the queue is paused or there is not enough history. The queue page refreshes automatically and does not expose other students' documents or job details.

Example upload:

```powershell
curl.exe -F "document=@C:\path\to\document.pdf" http://localhost:5000/api/jobs/upload
```

Example health check:

```powershell
curl.exe http://localhost:5000/api/health
```

Example protected job list (sign in at `/admin/login` first and use the returned JWT):

```powershell
curl.exe -H "Authorization: Bearer REPLACE_WITH_ADMIN_JWT" http://localhost:5000/api/jobs
```

Example settings update:

```powershell
curl.exe -X PUT http://localhost:5000/api/jobs/EWP-REPLACE/settings `
  -H "Content-Type: application/json" `
  -H "X-Job-Token=REPLACE_WITH_ACCESS_TOKEN" `
  -d '{\"pageSelection\":\"1-3,5\",\"copies\":2,\"orientation\":\"portrait\",\"duplex\":false}'
```

## Testing

```powershell
cd C:\Users\nikhi\OneDrive\Desktop\lib\backend
npm test
npm run start
```

Without `MONGODB_URI`, the server can start for process diagnostics: `/api/health/live` returns HTTP 200 and `/api/health` returns HTTP 503. Database-backed APIs return `DATABASE_UNAVAILABLE`.

PhonePe and physical printer integration are not included in Stage 2. New jobs remain `unpaid` and `Awaiting Payment`; they are never added to a print queue.

## Stage 4 Print Agent

Backend agent endpoints:

- `POST /api/agent/register`
- `POST /api/agent/heartbeat`
- `GET /api/agent/jobs/next`
- `POST /api/agent/jobs/:jobId/claim`
- `GET /api/agent/jobs/:jobId/download`
- `POST /api/agent/jobs/:jobId/lease`
- `POST /api/agent/jobs/:jobId/status`
- `POST /api/agent/jobs/:jobId/error`

Set `AGENT_TOKEN` and `AGENT_LEASE_SECONDS` in `backend/.env`. Agent requests require:

```text
X-Agent-Id
X-Agent-Token
```

Only jobs with `paymentStatus=verified` can be claimed.

Windows setup is documented in [print-agent/README.md](print-agent/README.md).

Spooler submission is not physical-print confirmation. The backend uses `NEEDS_ADMIN_REVIEW`, and an administrator must confirm physical completion or approve retry.

The backend now takes a MongoDB-backed single-printer lease before processing a job. Agent status changes are constrained to the expected state sequence, and the agent renews its lease during long PDF processing or spooler calls. If the lease expires after printer submission begins, the job is moved to manual review rather than automatically retried.

## Stage 5 administrator setup

1. In `backend/.env`, set `ADMIN_BOOTSTRAP_USERNAME` and a unique `ADMIN_BOOTSTRAP_PASSWORD` of at least 12 characters. Set `ADMIN_JWT_SECRET` to a cryptographically random value of at least 32 characters. To generate a suitable JWT secret with Node.js:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

2. Restart the backend while connected to MongoDB Atlas. If no administrator with that username exists, the backend creates one with a bcrypt-hashed password. Changing the bootstrap password later does not reset an existing account.
3. Open `http://localhost:5173/admin/login` and sign in. The short-lived JWT is kept in the current browser session and removed on logout.
4. Use the dashboard sections for jobs, payments, printer/queue, settings, reports/CSV, the public student QR code, and operational notifications.

All `/api/admin/*` endpoints require an admin-role JWT. Login is rate limited. Payment revenue includes only records with both verified payment and verification statuses. Uncertain printer submissions cannot be retried from the failed-job action; an administrator must inspect the physical printer and record a reason in the review workflow.

Settings are validated and saved in MongoDB. Maximum upload size and page count are enforced by the backend. DOC, DOCX, XLSX, and PPTX uploads are converted to PDF by LibreOffice on the backend; the converted PDF is previewed before print settings. JPG and PNG are fit onto one A4 PDF page. Arbitrary formats are not accepted. Duplex is available only after the online Windows agent reports driver-confirmed support and an administrator enables it. QR destinations must be public student-facing HTTP(S) URLs and cannot include admin routes or credentials.

For local Windows Office conversion, install LibreOffice and set `LIBREOFFICE_PATH=C:\Program Files\LibreOffice\program\soffice.exe` in `backend/.env`, then restart the backend. If the executable is not present, Office uploads return an explicit conversion-unavailable error; PDF/image uploads remain available.

Completed documents are eligible for scheduled cleanup after the configured retention period. Unpaid abandoned uploads are eligible for cleanup as well. Jobs still processing or awaiting uncertain-print review are excluded. Job and payment records are retained after document deletion.

### Stage 5 checks

```powershell
cd C:\Users\nikhi\OneDrive\Desktop\lib\backend
npm test

cd C:\Users\nikhi\OneDrive\Desktop\lib\frontend
npm run lint
npm run build
```

For an authenticated functional check, sign in through the admin page and inspect dashboard metrics, settings, job/payment lists, CSV downloads, and QR output. MongoDB-backed dashboard values require a live Atlas connection. PhonePe Sandbox checkout still requires merchant credentials and webhook configuration. Printer availability and physical completion require testing on the library Windows computer with its actual printer.

## Stage 6 verification and deployment

### Run the checks

From PowerShell:

```powershell
cd C:\Users\nikhi\OneDrive\Desktop\lib\backend
npm ci
npm test
npm audit --omit=dev

cd C:\Users\nikhi\OneDrive\Desktop\lib\frontend
npm ci
npm run lint
npm run build

cd C:\Users\nikhi\OneDrive\Desktop\lib\print-agent
setup-agent.bat
.\.venv\Scripts\python.exe -m unittest -v
```

The backend tests do not require live credentials. Agent tests cover page/copy handling and reject remote HTTP URLs. The Atlas integration checks in [STAGE6_TEST_REPORT.md](STAGE6_TEST_REPORT.md) used temporary records and removed them afterward. They do not simulate a successful payment or physical printing.

### Production topology

For a small single-library pilot, use one Linux VM for the Express API and built static React site, Nginx as the HTTPS reverse proxy, MongoDB Atlas for records, and keep the Print Agent on the library's Windows computer. The agent initiates outbound HTTPS requests; do not expose the library computer or printer to the public internet.

An Amazon Lightsail Linux VM is a straightforward starting point. The provider currently lists a $12 USD/month general-purpose plan with 2 GB RAM, 2 vCPUs, a 60 GB SSD, and 3 TB transfer. Smaller plans are listed from $5/month, but have less memory and storage. Confirm regional prices, taxes, and current terms before purchase. This single-VM setup is not highly available; instance failure interrupts uploads, payment callbacks, and queue coordination. Configure encrypted backups and monitoring.

Atlas currently lists Flex at $0.011/hour, capped at $30/month, with 5 GB storage for development/prototyping. Dedicated clusters start at $56.94/month and are the safer production choice when the project needs dedicated resources and stronger operational guarantees. Actual cost depends on region, cluster size, storage, backup, and data transfer. The domain, optional extra VM storage/backups, and PhonePe merchant fees are additional. See [Lightsail pricing](https://aws.amazon.com/lightsail/pricing/) and [Atlas pricing](https://www.mongodb.com/pricing) before selecting a tier.

Avoid ephemeral serverless/container filesystems for uploaded documents. Mount a private persistent volume for `UPLOAD_DIRECTORY`, restrict it to the backend service account, and ensure the Print Agent can read documents only through its authenticated download endpoint. The document volume must be backed up and monitored for capacity; deleting a VM or volume without a backup can permanently remove PDFs. Atlas stores job/payment history, not uploaded PDF bytes.

### Production setup outline

1. Register a domain and point DNS to the VM's static IP. Permit inbound ports 80/443 and restricted administrative SSH only. Add the VM's outbound IP to Atlas Network Access, and create an Atlas database user with only the required database permissions.
2. Install Node.js, Nginx, LibreOffice (required for DOC/DOCX/XLSX/PPTX uploads), and a TLS certificate (for example, through Let's Encrypt). Build the frontend with `npm ci` and `npm run build`; publish `frontend/dist` to `/var/www/ewp/frontend/dist`. Use [deployment/nginx-site.conf.example](deployment/nginx-site.conf.example) for SPA routing, HTTPS redirection, and `/api` proxying. Set `client_max_body_size` to at least the configured upload limit plus multipart overhead.
3. Configure the backend environment outside the web root with a private persistent upload directory. [deployment/ewp-backend.service.example](deployment/ewp-backend.service.example) is a systemd starting point. Keep Express bound to localhost behind Nginx. Set `TRUST_PROXY=true` only when the single trusted Nginx proxy is the only proxy hop; never expose the Express port publicly.
4. Configure `FRONTEND_URL` to the exact HTTPS student-site origin, `UPLOAD_DIRECTORY` to the private mounted disk, and `PHONEPE_REDIRECT_URL` to `https://<student-domain>/payment-result`. Set `PHONEPE_ENV=PRODUCTION` only after obtaining production merchant credentials and configuring the matching callback username/password and public webhook URL `https://<api-domain>/api/payments/webhook`. Production redirects are rejected unless HTTPS is configured.
5. On the library Windows computer, set `BACKEND_URL=https://<api-domain>`, a random `AGENT_TOKEN` of at least 32 characters (the same value in the backend and agent environment files), the exact Windows printer name, and the installed SumatraPDF path. Run the agent under the Windows account that can access the printer. Use Task Scheduler to start it at logon and restart it on failure; verify connectivity after machine restarts.
6. Configure Atlas backups, VM/volume backups, disk-capacity alerts, log retention, and a response procedure for `NEEDS_ADMIN_REVIEW`. Never treat Windows spooler acceptance as proof that pages physically printed.

Generate secret values locally; for example, generate a JWT signing secret with:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Use an independently generated agent token and a unique administrator password. Do not copy real values into `.env.example`, README files, deployment templates, screenshots, or source control. The root `.gitignore` excludes `.env` files; because this workspace is not a Git repository, tracked-file history could not be independently verified.

### Release status

See [STAGE6_TEST_REPORT.md](STAGE6_TEST_REPORT.md) for per-feature PASS, FAIL, NOT TESTED, and BLOCKED BY EXTERNAL REQUIREMENT results. Atlas connectivity, test upload/read/settings/pricing, corrupt/oversize rejection, safe payment-configuration failure, and temporary two-agent lease checks were exercised. No PhonePe order, verified payment, physical print, production deployment, or mobile QR scan was performed. Do not distribute a production QR until the public student URL is confirmed and scanned on both Android and iPhone.
