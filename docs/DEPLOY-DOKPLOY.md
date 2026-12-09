# Deploying MARMS on Dokploy

MARMS runs on Dokploy as one **Docker Compose** service built from this repository, using
[`docker-compose.dokploy.yml`](../docker-compose.dokploy.yml). The development file `docker-compose.yml` is not
used on the server.

| Container | What it does |
|---|---|
| `web` | Nginx: serves the app and passes `/api` to the API. The only container Traefik reaches. |
| `api` | The Express API and scan processing (malware scan, viewing copies, OCR). Connects as `marms_app`. |
| `migrate` | Runs once per deploy: creates the database, applies new migrations and seeders, provisions `marms_app`, then exits. |
| `mssql` | SQL Server 2022, Express edition. |
| `clamav` | Malware scanner. |

Data lives in three named volumes: `mssql-data` (database), `files` (scans, recordings, delivered copies) and
`clamav-db` (virus signatures).

## Server

- Ubuntu 22.04/24.04 with Dokploy installed, **8 GB RAM minimum** (SQL Server ~2 GB, ClamAV ~1.5 GB, OCR is CPU
  and memory hungry), 4 vCPU, and disk sized for the scans (see the infrastructure estimate).
- A DNS **A record** for the chosen name (e.g. `archives.example.org`) pointing at the server.

## 1. Create the service

1. In Dokploy: **Project → Create Service → Compose**, type **Docker Compose**.
2. **Provider:** this Git repository, branch `main`.
3. **Compose Path:** `./docker-compose.dokploy.yml`.
4. **Advanced → Isolated Deployments: on.** The services are called `api` and `mssql`; isolation stops them clashing
   with other apps on the same server.

## 2. Environment

Copy [`.env.dokploy.example`](../.env.dokploy.example) into the **Environment** tab and fill it in. Generate every
secret separately:

```sh
openssl rand -base64 48 | tr -d '/+=' | cut -c1-64
```

If a required value is missing, the deploy stops with a message naming it. The API also refuses to start with weak
settings (short or equal JWT secrets, development passwords, demo data on, malware scanning off).

## 3. Domain

**Domains → Add Domain:** host `archives.example.org`, **Service `web`, Container Port `8080`**, HTTPS on,
certificate **Let's Encrypt**. `PUBLIC_APP_URL` must be the same address with `https://`.

## 4. Allow large uploads through Traefik

Traefik stops reading a request after **60 seconds** by default, which cuts off large scans and recordings on a slow
connection (MARMS accepts up to 2 GB). In Dokploy open **Traefik File System** (side menu) → `traefik.yml` (on the
server: `/etc/dokploy/traefik/traefik.yml`), and under the `websecure` entry point add:

```yaml
entryPoints:
  websecure:
    address: :443
    transport:
      respondingTimeouts:
        readTimeout: 30m
```

Keep the lines already there (for example `http.tls`); only add `transport`. Save, then **Web Server → Traefik →
Reload** (entry point settings take effect only after a restart).

## 5. Deploy and first sign-in

1. Press **Deploy**. The first build takes several minutes; after that `migrate` runs, then `api`, then `web`.
2. If `SEED_ADMIN_PASSWORD` was left empty, open the **migrate** container's logs and copy the line
   `Initial administrator … temporary password (shown once): …`.
3. Sign in at `https://archives.example.org/login`. MARMS asks for a new password straight away.
4. ClamAV needs a few minutes after its first start to download signatures. Scans uploaded before then fail
   processing and can be re-processed from the digitisation screen.

Later deploys reuse the volumes: `migrate` applies only what is new and exits.

## Backups

Back up the database and the file store **together**, using the repository's scripts on the server. Find the
service's folder and app name in Dokploy (the app name is shown under the service's title, e.g. `marms-abc123`):

```sh
cd /etc/dokploy/compose/<app-name>/code
export COMPOSE_PROJECT_NAME=<app-name> COMPOSE_FILE=docker-compose.dokploy.yml
MSSQL_SA_PASSWORD='…' infrastructure/scripts/backup.sh /srv/marms-backups
```

Schedule it nightly (cron on the server or a Dokploy **Schedule**), and copy the backup folder off the server. Use
`BACKUP_ENCRYPTION_PASSPHRASE` for the off-site copy. `infrastructure/scripts/restore.sh` restores a set the same way.

Dokploy's own **Volume Backups** can also copy the `files` volume to S3, but a database backup must come from
`backup.sh` (copying `mssql-data` while SQL Server is running is not a safe backup).

## Rotating passwords

- **`APP_DB_PASSWORD`:** change it in Environment and redeploy; `migrate` updates the login before the API starts.
- **`MSSQL_SA_PASSWORD`:** SQL Server reads it only when the database is first created. Change it inside SQL
  Server first (`ALTER LOGIN sa WITH PASSWORD = '…'`), then in Environment, then redeploy.
- **JWT secrets:** changing either signs everyone out.

## Troubleshooting

| Symptom | Look at |
|---|---|
| Deploy fails at `migrate` | The migrate container's log. Error 701 means SQL Server is short of memory. |
| `api` restarts in a loop | Its log starts with "Invalid environment configuration" or "Refusing to start in production" and names the setting. |
| 502/404 from the domain | The domain must point to service `web`, port `8080`. |
| Large uploads fail after a minute | Step 4 (Traefik `readTimeout`). |
| Sign-in works but cookies are lost | `PUBLIC_APP_URL` must be the `https://` address actually used. |
