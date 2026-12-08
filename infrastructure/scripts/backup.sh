#!/usr/bin/env bash
# Back up the SQL Server database and the file store (scans and delivered copies) together, so they can be restored
# consistently. Run from the repository root while the stack is running.
#   MSSQL_SA_PASSWORD=... [BACKUP_ENCRYPTION_PASSPHRASE=...] infrastructure/scripts/backup.sh /path/to/backup-root
# With BACKUP_ENCRYPTION_PASSPHRASE set, the backup set is packed and encrypted (AES-256, PBKDF2) and the
# plaintext copy is removed. Store the passphrase separately from the backups.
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

echo "2/4 File store copy (scans and delivered copies)"
docker compose cp api:/app/storage "$OUT/files"

echo "3/4 Manifest with checksums"
( cd "$OUT" && find . -type f ! -name MANIFEST.sha256 -print0 | sort -z | xargs -0 shasum -a 256 > MANIFEST.sha256 )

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
