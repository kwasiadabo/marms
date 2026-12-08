# MARMS — Manhyia Archives Records Management System

MARMS manages the archives and special collections of the Manhyia Archives: it takes items through a short archiving
workflow and publishes them on a public portal, where people search the catalogue, read open items online and request
reading-room visits, copies and answers to questions. Larger digitisation work runs as projects and batches with quality
review and page-by-page OCR review, every item belongs to one of the library's units, and staff can download the Archives
Index of each unit as a Word document.

It was extracted from UG-ARMS (the University of Ghana's archives system) and keeps its security core (sign-in,
sessions, roles and permissions, the tamper-evident audit trail, malware scanning, OCR and the user-interface kit),
with a much simpler archiving process. Items come only from the Manhyia Archives itself: there are no departmental
transfers, accessions, appraisal, retention schedules or disposal. The digitisation module (projects, batches, quality
review and OCR review) was later ported from UG-ARMS, without its accession-based planning.

## The archiving workflow

```
Registered ─▶ Cataloguing ─▶ (Digitisation) ─▶ Awaiting approval ─▶ Published ─▶ Withdrawn
```

| Step | Who | What happens |
| --- | --- | --- |
| Register | Archivist | A newly arrived item gets a reference code (PAD/2026/0001) with its unit, type, title, origin and shelf (unit and shelf chosen from lists). |
| Catalogue | Archivist | The full description is added. The first save moves the item to Cataloguing. |
| Digitise (optional) | Digitisation Officer | Scans are uploaded, one item at a time or in a digitisation batch, checked for malware, given a viewing copy and thumbnail, and read by OCR. When digitisation is finished the item goes for approval, or back to cataloguing if the description is incomplete. |
| Approve | Senior Archivist | The item is published on the portal, or returned with a note. The person who sent an item for approval cannot approve it. |
| Withdraw | Senior Archivist | A published item is taken off the portal with a reason; it can be reopened for cataloguing. |

An item needs a title, type, date or year, description, extent, language and shelf location before it can be approved,
every scan must have been processed and passed the malware scan, and no scan may have failed a digitisation quality review.

## Digitisation projects and batches

Under Staff → Digitisation, the Senior Archivist proposes a **project** (DP/2026/0001), which someone else approves, and plans
**batches** (DB/2026/0001) in it with a capture operator, capture settings from the project's capture standard, and an OCR
language. The batch moves its items through the workflow:

```
Planned ─▶ Capturing ─▶ Processing ─▶ Quality review ─▶ Passed review ─▶ Completed
                ▲                            │
                └──────── Rework needed ◀────┘                (or Failed)
```

- **Capturing** moves the items to the Digitisation stage; the operator uploads each item's scans and records it as captured
  or skipped. From **Processing** on, the scans are fixed.
- **Quality review** is done by someone other than the operator: seven checks per item, with pass, fail or rework.
- **Completing** the batch sends each captured item for approval (or back to cataloguing if its description is incomplete);
  the operator is recorded as the sender, so the Senior Archivist who completed the batch can still approve the item.
  Skipped items, and all items of a failed batch, go back to cataloguing.
- While an item is in an open batch, its own digitisation and approval actions are locked.

**OCR review** (Staff → OCR review) keeps OCR text page by page with every revision. Pages below the confidence threshold
(75% by default) are flagged; text becomes searchable only once its page is approved. OCR can be run again on a scan.

## Units and the Archives Index

The Administrator and the Senior Archivist set up the library's **units** under Staff → Units (name and short code, such as
BAA). Once a unit exists, every new item and digitisation project must name its unit; items and projects can be filtered
by unit. A unit in use is retired rather than deleted.

The **Archives Index** (the *Archives index* button on the Items and Units pages, any staff member) is a Word document laid
out like the library's handwritten index: for each unit, a table with Ref. No (the box and its range of former reference
numbers), Former Ref. No. (the identifier), Title, Year and Remarks, box by box in register order. It can be produced for
every unit or for one; withdrawn items are left out.

An existing index in the same layout can be imported into a unit; each box becomes a shelf and each row a registered item.
Run `--dry-run` first; running it again skips rows already imported:

```bash
cd backend && npm run index:import -- "<index>.docx" --unit-code BAA --unit-name "Bureau of African Affairs" --as <staff email>
```

## Shelves and access levels

**Shelves** are set up under Staff → Shelves (Administrator and Senior Archivist) and grouped by area. Staff pick an
item's shelf from a dropdown, so each shelf is always written the same way; renaming a shelf changes it on every item.
A shelf no longer used is retired (it leaves the dropdown, but items on it keep it); one never used can be deleted.

**Access levels** decide what the public sees: *Open* (description and scans), *Description only* (description; copies
or a visit on request) and *Staff only* (hidden). Acquisition details, shelf locations and internal notes are never
shown publicly.

## Roles

| Role | Can |
| --- | --- |
| Administrator | Manage accounts, roles, settings, shelves and units; system health; audit trail. Cannot catalogue, digitise or approve. |
| Archivist | Register and catalogue items, upload scans, send for digitisation or approval, review batch quality and OCR text, run the reading room (visits, copies, enquiries). |
| Digitisation Officer | Capture the batches assigned to them, upload scans, finish digitisation of single items, review colleagues' batches (never their own), correct and approve OCR text. |
| Senior Archivist | Everything the Archivist can, plus approve, return and withdraw items; propose and approve digitisation projects, plan and complete batches; manage shelves and units; audit trail. |

Every member of staff can download the Archives Index. These are the default permissions; an Administrator can change
them under Roles & permissions.
| Searcher | A member of the public with a free account: make and follow requests. Searching needs no account. |

## Requests from the public

- **Reading-room visit:** the member picks items (up to the configured number) and a day with enough notice. Staff
  book a date and time, issue each item at the desk and record its return, then complete the visit.
- **Copy or scan:** for items that allow copies. Staff accept the request, then upload the copy (PDF or image, checked
  for malware); the member downloads it from their account.
- **Enquiry:** a question, optionally about particular items, answered by staff.

Both sides can exchange messages on a request; staff can add internal notes the member never sees. Members are emailed
at each step.

## Running it

Requirements: Docker with Compose v2, and Node.js 24 (20 also works) for development outside Docker.
Ports are chosen so MARMS can run next to UG-ARMS: web 8081, SQL Server 1438, Mailpit 1029/8029, ClamAV 3311,
and for development the API on 4300 and Vite on 5191.

### Everything in Docker

```bash
cd backend && DEMO_PASSWORD='ChangeMe!2026' npm run setup:dev && cd ..   # writes backend/.env (development only)
echo 'MARMS_NODE_ENV=development' > .env                            # this machine only
docker compose up -d --build
docker compose exec api node src/database/cli.js reset                # first run: create, migrate and seed
docker compose restart api                                            # processes the demonstration scans
# Open http://localhost:8082 — emails arrive at http://localhost:8030
```

Without `MARMS_NODE_ENV=development` the API runs in production mode, which refuses the development password and
plain-HTTP cookies. After changing code, rerun `docker compose up -d --build`, then apply any new database migrations with
`docker compose exec api node src/database/cli.js up`.

### API and Vite outside Docker (live reload)

```bash
docker compose up -d mssql mailpit clamav
docker compose stop api web            # if they are running: only one API should process scans
cd backend && npm install && DEMO_PASSWORD='ChangeMe!2026' npm run setup:dev
npm run db:reset                       # create, migrate and seed
npm run dev                            # API on http://localhost:4301, API reference at /api/v1/docs
cd ../frontend && npm install && npm run dev   # http://localhost:5192
```

The API and the Docker API keep scans in different places (`backend/storage-local` and the `files` volume), so use one
or the other for a given database.

### Demonstration accounts (development only)

All start with the password given to `setup:dev`. The administrator must change it at first sign-in; if the
administrator's password is lost, `docker compose exec api node scripts/reset-admin.mjs --email admin@marms.local`
prints a new temporary one.

| Email | Role |
| --- | --- |
| admin@marms.local | Administrator |
| senior.archivist@marms.local | Senior Archivist |
| archivist@marms.local | Archivist |
| digitisation@marms.local | Digitisation Officer |
| member@marms.local | Searcher |

The demonstration items are fictional and say so; their page images are generated shapes, not real documents.

## Tests

```bash
cd backend && npm test                 # integration tests against a fresh marms_test database
cd frontend && npm test                # unit and component tests
cd frontend && npm run test:e2e        # browser journeys against the running API and Vite (E2E_BASE_URL to change)
```

## How it is built

- **Backend:** Node.js (ES modules), Express 5, Sequelize on SQL Server, Zod validation, Argon2id passwords, JWT
  access tokens with rotating refresh tokens in HTTP-only cookies and double-submit CSRF protection.
- **Scan processing** runs inside the API (no Redis or separate worker): at most `PROCESSING_CONCURRENCY` scans at a
  time, ClamAV first, then sharp for viewing copies and thumbnails, Poppler for PDF thumbnails and Tesseract for OCR.
  Scans interrupted by a restart are picked up again when the API starts.
- **Files** are stored on disk under `STORAGE_LOCAL_ROOT` (the `files` volume in Docker); originals are never
  overwritten.
- **Frontend:** React 19, Vite, Tailwind CSS 4, TanStack Query, served by Nginx in Docker.
- **Audit trail:** every change is recorded in an append-only, hash-chained table.
- **Workflows:** every status change follows an explicit transition table in `backend/src/workflows/`: items;
  digitisation projects, batches and batch entries; scans (processing, malware scan, OCR, quality review) and OCR page
  review; public requests and the items issued on a visit; user accounts, sign-in sessions and email links; and
  notification emails. States kept in timestamps (sessions, links, visit items) come with a function that reads the
  state from the row. The tables are built with the small helper in
  `backend/src/utils/stateMachine.js`. Services check a change against the table, and the API lists the actions a
  screen may offer from the same table, so buttons and rules cannot drift apart. Change a workflow there, not in the
  services.
- **Archives Index:** the API writes the Word document itself (WordprocessingML zipped with Node's own zlib), so it needs
  no document library.

## Operations

- **Backup:** `infrastructure/scripts/backup.sh` backs up the database and the file store together (optionally
  encrypted); `restore.sh` restores them, or restores the database under another name for a drill.
- **Least privilege:** `infrastructure/scripts/db-least-privilege.sql` creates a runtime login that cannot change the
  schema or alter the audit trail and item history.
- **Monitoring:** see `infrastructure/monitoring/README.md`.
- **Lost administrator password:** `docker compose exec api node scripts/reset-admin.mjs --email <address>` creates or
  resets the administrator, unlocks the account, ends its sessions and prints a temporary password once (audited).
- **Documentation:** the user manual is `docs/MARMS-User-Manual.pdf` (also linked from the portal's Help page), and
  `docs/MARMS-Workflow-Roles-Credentials.pdf` is a short quick reference to the workflow, roles and demonstration
  accounts.
- **Production:** set real secrets, `COOKIE_SECURE=true`, `TRUST_PROXY=true`, `SEED_DEMO_DATA=false`,
  `CLAMAV_ENABLED=true` and the public URL in `backend/.env`; serve over HTTPS; do not set `MARMS_NODE_ENV`. Review
  the library settings (opening hours, notice, copying conditions, privacy notice) under Settings.
