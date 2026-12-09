# MARMS — Manhyia Archives Records Management System

MARMS runs the Manhyia Archives at Manhyia Palace, Kumasi, managed by the Institute of African Studies, University of
Ghana, on behalf of the Asanteman and Kumasi Traditional Councils. It keeps the archive's records from the day they
arrive until a searcher reads them in the search room:

- **Accessions:** transfers, donations, deposits and purchases received from the councils and the Asantehene's offices,
  recorded by staff, approved line by line and arranged into records.
- **Arrangement and description:** record groups (MAG 1, MAG 2 …), classes and archival references such as
  `MAG 1/6/23`; access by the thirty-year rule, with restricted records released only on the Archivist's approval; the
  Class List as a Word document.
- **Digitisation:** projects, batches, quality review and page-by-page OCR review.
- **The search room:** searcher registration, Searcher's Tickets and Temporary Visitor's Passes, the visitors' book,
  production of records (three at a seat, none fetched after 15:00, condition noted at issue and return), and requests
  for visits, copies, certified copies, remote research and enquiries.
- **The Cashier:** cash and MoMo payments with numbered receipts and daily takings.
- **Safeguarding:** the missing and misplaced register, stocktaking, condition notes, the searcher history and the
  closing-time alert.
- **Audio-visual recordings:** video-recorded cases transcribed in Twi and translated into English, segment by
  segment, with review, revision history and transcripts as text or subtitles.
- **The public portal:** searching the finding aids; registered searchers with a valid ticket or pass see digitised
  open records and make requests.

MARMS began as a copy of PADARMS (the George Padmore Library's system) and keeps its security core: sign-in, sessions,
roles and permissions, the tamper-evident audit trail, malware scanning, OCR, explicit workflows and the
user-interface kit. Its accessions module was ported from UG-ARMS.

## Documents

| Document | For |
| --- | --- |
| [docs/MARMS-User-Manual.pdf](docs/MARMS-User-Manual.pdf) | Everyone: every task, role by role, with the role guide. Also linked from the portal's Help page. |
| [docs/MARMS-Quick-Reference.pdf](docs/MARMS-Quick-Reference.pdf) | The workflows, roles, rules and demonstration accounts on three pages. |
| [docs/MARMS-Infrastructure-and-Cost-Estimate.pdf](docs/MARMS-Infrastructure-and-Cost-Estimate.pdf) | Hardware, storage (including the video backlog), costs and staff time. |
| [PLAN.md](PLAN.md) | The confirmed plan and the decisions behind MARMS. |

The PDFs are printed from the HTML in `docs/source/` with `node docs/build.mjs` (it uses the frontend's Playwright and
the installed Chrome, and copies the manual to `frontend/public/docs/`). Edit the HTML, then rebuild.

## Roles

| Role | Can |
| --- | --- |
| Senior Archivist | Head of the archives: releases and withdraws records; approves accessions, searchers and restricted access; plans digitisation; sets up and assigns recordings and reviews them; voids receipts; audit trail. Everything the Archivist can do. |
| Archivist | Records accessions; registers and describes records; approves searchers and restricted access; the desk; copies and research; missing register and stocktaking; reviews batches, OCR, transcriptions and translations. |
| Search Room Attendant | Visitors' book, walk-in applications, fetching, issuing and receiving records, copies. |
| Cashier | Receives cash and MoMo payments, issues receipts, sees the takings. Nothing else. |
| Digitisation Officer | Captures batches, reviews colleagues' batches, OCR review. |
| Transcriber / Translator | Twi transcription / English translation of assigned recordings. |
| Management | Reports and the audit trail, read only. |
| Administrator | Accounts, roles, settings and fees, record groups and locations, system health, audit trail. Cannot describe, release or produce records. |
| Searcher | The public role: applies for a ticket, views digitised open records while it is valid, makes requests. |

These are the defaults in `backend/src/config/permissions.js`; an Administrator can change them under Roles &
permissions. Separation of duties is enforced: nobody releases a record they sent for review, approves an accession
they submitted, or reviews their own transcription or batch, and the Cashier cannot void receipts.

## Running it

Requirements: Docker with Compose v2, and Node.js 24 (20 also works) for development outside Docker. MARMS uses its
own ports so it can run beside PADARMS: web 8082, SQL Server 1440, Mailpit 1030/8030, ClamAV 3312, and for development
the API on 4301 and Vite on 5192.

### Everything in Docker

```bash
cd backend && DEMO_PASSWORD='ChangeMe!2026' npm run setup:dev && cd ..   # writes backend/.env (development only)
echo 'MARMS_NODE_ENV=development' > .env                            # this machine only
docker compose up -d --build
docker compose exec api node src/database/cli.js reset                # first run: create, migrate and seed
docker compose restart api                                            # processes the demonstration scans
# Open http://localhost:8082; emails arrive at http://localhost:8030
```

Without `MARMS_NODE_ENV=development` the API runs in production mode, which refuses the development password and
plain-HTTP cookies. After changing code, rerun `docker compose up -d --build`, then apply new migrations and seeders
with `docker compose exec api node src/database/cli.js up` and `... cli.js seed` (both only add what is missing).

### API and Vite outside Docker (live reload)

```bash
docker compose up -d mssql mailpit clamav
docker compose stop api web            # only one API should process scans
cd backend && npm install && DEMO_PASSWORD='ChangeMe!2026' npm run setup:dev
npm run db:reset                       # create, migrate and seed
npm run dev                            # API on http://localhost:4301, API reference at /api/v1/docs
cd ../frontend && npm install && npm run dev   # http://localhost:5192
```

The local API and the Docker API keep files in different places (`backend/storage-local` and the `files` volume), so
use one or the other for a given database.

### Demonstration accounts (development only)

Every installation has the administrator account (`SEED_ADMIN_EMAIL`). The others are created only when
`SEED_DEMO_DATA` is on, never in production; `@marms.local` addresses cannot receive email. All use the password given
to `setup:dev`, and the administrator must change it at first sign-in. If the administrator's password is lost,
`docker compose exec api node scripts/reset-admin.mjs --email admin@marms.local` prints a new temporary one.

| Email | Name | Role |
| --- | --- | --- |
| admin@marms.local | System Administrator | Administrator |
| senior.archivist@marms.local | Ama Mensah | Senior Archivist |
| archivist@marms.local | Kofi Boateng | Archivist |
| attendant@marms.local | Abena Serwaa | Search Room Attendant |
| cashier@marms.local | Kojo Antwi | Cashier |
| digitisation@marms.local | Yaw Owusu | Digitisation Officer |
| transcriber@marms.local | Afia Pokuaa | Transcriber |
| translator@marms.local | Kwabena Agyei | Translator |
| management@marms.local | Adwoa Frimpong | Management |
| searcher@marms.local | Esi Quaye | Searcher |

The demonstration records are fictional and say so.

### Record groups and class lists

The record groups (and the classes published for MAG 2, 4 and 7) are seeded from the archive's public website as a
starting structure that staff can edit. `AV` (Audio-visual recordings) is a placeholder group for recordings until the
archive assigns a code. When class lists are available as Word documents, import them; each row becomes a registered
record in its group and class, rows already imported are skipped, and `--dry-run` reports without changing anything:

```bash
cd backend && npm run classlist:import -- "<class list>.docx" --as <staff email> [--create-classes] [--dry-run]
```

## Tests

```bash
cd backend && npm test                 # integration tests against a fresh marms_test database
cd frontend && npm test                # unit and component tests
cd frontend && npm run test:e2e        # browser journeys against the running API and Vite (E2E_BASE_URL to change)
```

## How it is built

- **Backend:** Node.js (ES modules), Express 5, Sequelize on SQL Server, Zod validation, Argon2id passwords, JWT access
  tokens with rotating refresh tokens in HTTP-only cookies and double-submit CSRF protection.
- **Workflows:** every status change follows an explicit transition table in `backend/src/workflows/`: records,
  accessions, digitisation projects, batches and entries, scans and OCR pages, searchers, tickets, productions and
  payments, public requests, missing-register entries and stocktakes, recordings and their segments, accounts, sessions
  and notifications. Services check each change against the table, and the API lists the actions a screen may offer
  from the same table, so buttons and rules cannot drift apart. Change a workflow there, not in the services.
- **Files** are stored on disk under `STORAGE_LOCAL_ROOT` (the `files` volume in Docker); originals are never
  overwritten. Scans are processed inside the API (ClamAV, sharp for viewing copies, Poppler for PDF thumbnails,
  Tesseract for OCR), at most `PROCESSING_CONCURRENCY` at a time, and resumed after a restart.
- **Recordings** are streamed with byte ranges so the player can seek. Files may be up to `AV_MAX_UPLOAD_MB` (2 GB);
  those over `AV_SCAN_MAX_MB` (100 MB) are not virus-scanned, because the scanner refuses large streams, and are
  accepted only when their content is genuinely audio or video. MP4 and WebM play in the browser; other formats are
  kept for download.
- **Frontend:** React 19, Vite, Tailwind CSS 4, TanStack Query, served by Nginx in Docker.
- **Audit trail:** every change is recorded in an append-only, hash-chained table.
- **Class List:** the API writes the Word document itself (WordprocessingML zipped with Node's own zlib).

## Operations

- **Backup:** `infrastructure/scripts/backup.sh <destination>` takes a full, verified SQL Server backup and copies the
  file store incrementally: each set is a complete folder, but files unchanged since the previous set are hard links,
  so recordings already backed up cost no new space or time. With `BACKUP_ENCRYPTION_PASSPHRASE` the set is encrypted
  (and then always a full copy; use it for the off-site copy). `restore.sh <set>` restores the database and files;
  `RESTORE_AS=<name>` restores the database under another name for a drill.
- **Least privilege:** `infrastructure/scripts/db-least-privilege.sql` creates a runtime login that cannot change the
  schema or alter the audit trail and record history.
- **Monitoring:** see `infrastructure/monitoring/README.md`. Administrators are notified when disk space runs low.
- **Lost administrator password:** `docker compose exec api node scripts/reset-admin.mjs --email <address>` creates or
  resets the administrator, unlocks the account, ends its sessions and prints a temporary password once (audited).
- **Dokploy:** deploy with `docker-compose.dokploy.yml`; follow [docs/DEPLOY-DOKPLOY.md](docs/DEPLOY-DOKPLOY.md) and
  fill in the variables from `.env.dokploy.example`. Each deploy migrates the database and provisions the restricted
  `marms_app` login (`backend/scripts/provision-app-login.mjs`) before the API starts.
- **Production:**
  - Set real secrets, `COOKIE_SECURE=true`, `TRUST_PROXY=true`, `SEED_DEMO_DATA=false`, `CLAMAV_ENABLED=true` and the
    public URL in `backend/.env`; serve over HTTPS; do not set `MARMS_NODE_ENV`.
  - Set `MSSQL_PID=Express`: the Developer edition used in development is not licensed for production. Express is free
    and its 10 GB limit is far above MARMS's database, since files are kept on disk.
  - Review the settings: opening hours, fees, search-room times, the copying notice, the contact email and the privacy
    notice (replace it with wording the archive has approved).
  - Online MoMo checkout is not included: the Cashier records MoMo payments. Adding checkout needs a merchant account
    with a payment provider.
