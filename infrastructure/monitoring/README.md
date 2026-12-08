# Monitoring

- **Liveness:** `GET /api/v1/health` (no dependencies). **Readiness:** `GET /api/v1/health/ready` (database).
- **Detail:** `GET /api/v1/health/details` (requires `system.health`): database, file storage, malware scanner, the scan-processing queue (running, waiting, failed, quarantined) and disk space. The same information is on the **System health** page.
- **Logs:** structured JSON (Pino) on stdout with `requestId` correlation.
- **Alert on:** readiness failures; scans that failed processing or were quarantined; low disk space (the API also notifies administrators hourly); `auth.refresh_token_reuse` and repeated `authz.denied` audit events; `audit.verify_chain` returning `valid: false`.
- **Audit evidence:** export audit events regularly (Audit trail → Export CSV) to an independently controlled store.
