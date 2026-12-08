#!/usr/bin/env bash
# Back up the SQL Server database and the file store (scans and delivered copies) together, so they can be restored
# consistently. Run from the repository root while the stack is running.
#   MSSQL_SA_PASSWORD=... [BACKUP_ENCRYPTION_PASSPHRASE=...] infrastructure/scripts/backup.sh /path/to/backup-root
#
# The file store is copied incrementally: each set is a complete folder, but files unchanged since the previous set
# in the same destination are hard links to it, so recordings and scans already backed up take no new space or time.
# Deleting an old set never affects the others. The copy runs rsync in a small container
# (BACKUP_RSYNC_IMAGE, default alpine, which installs rsync on first use and so needs internet access then).
# MANIFEST.sha256 holds the checksum of the database backup; FILES.txt lists every file with its size. The checksum
# of each scan and recording is also kept in the database itself.
#
# With BACKUP_ENCRYPTION_PASSPHRASE set, the backup set is packed and encrypted (AES-256, PBKDF2) and the
# plaintext copy is removed; such sets are always full copies, so use them for the off-site copy rather than nightly.
# Store the passphrase separately from the backups.
set -euo pipefail
DEST="${1:?backup destination required}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$DEST/$STAMP"
mkdir -p "$OUT"
chmod 700 "$OUT"
: "${MSSQL_SA_PASSWORD:?set MSSQL_SA_PASSWORD}"
DB="${DB_NAME:-marms}"

echo "1/4 SQL Server full backup of $DB"
docker compose exec -T mssql mkdir -p /var/opt/mssql/backup
docker compose exec -T mssql /opt/mssql-tools18/bin/sqlcmd -C -b -S localhost -U sa -P "$MSSQL_SA_PASSWORD" \
  -Q "BACKUP DATABASE [$DB] TO DISK = N'/var/opt/mssql/backup/$DB-$STAMP.bak' WITH CHECKSUM, COMPRESSION, INIT; RESTORE VERIFYONLY FROM DISK = N'/var/opt/mssql/backup/$DB-$STAMP.bak' WITH CHECKSUM;"
docker compose cp "mssql:/var/opt/mssql/backup/$DB-$STAMP.bak" "$OUT/"
docker compose exec -T mssql rm -f "/var/opt/mssql/backup/$DB-$STAMP.bak"

echo "2/4 File store copy (scans, recordings and delivered copies), incremental"
PREV="$(cd "$DEST" && ls -1d 2*/files 2>/dev/null | grep -v "^$STAMP/" | sort | tail -1 || true)"
[ -n "$PREV" ] && echo "    unchanged files are linked to ${PREV%/files}"
docker run --rm --volumes-from "$(docker compose ps -q api)":ro -v "$DEST":/backup \
  -e STAMP="$STAMP" -e PREV="$PREV" -e OWNER="$(id -u):$(id -g)" "${BACKUP_RSYNC_IMAGE:-alpine:3.22}" sh -euc '
    command -v rsync >/dev/null || apk add --no-cache -q rsync
    rsync -a --delete --chown="$OWNER" ${PREV:+--link-dest="/backup/$PREV"} /app/storage/ "/backup/$STAMP/files/"
    cd "/backup/$STAMP" && find files -type f -exec stat -c "%s %n" {} + | sort -k2 > FILES.txt
    chown "$OWNER" FILES.txt "/backup/$STAMP/files"'

echo "3/4 Manifest: checksum of the database backup"
( cd "$OUT" && shasum -a 256 ./*.bak > MANIFEST.sha256 )

if [ -n "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ]; then
  echo "4/4 Encrypting backup set"
  tar -C "$DEST" -cf - "$STAMP" | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_ENCRYPTION_PASSPHRASE -out "$DEST/$STAMP.tar.enc"
  shasum -a 256 "$DEST/$STAMP.tar.enc" > "$DEST/$STAMP.tar.enc.sha256"
  rm -rf "$OUT"
  chmod 600 "$DEST/$STAMP.tar.enc"
  echo "Encrypted backup written to $DEST/$STAMP.tar.enc"
else
  echo "4/4 Not encrypted (set BACKUP_ENCRYPTION_PASSPHRASE to encrypt)"
  echo "Backup written to $OUT"
fi
