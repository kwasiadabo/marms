#!/usr/bin/env bash
# Restore a backup set made by backup.sh: the database and the file store. Run from the repository root.
#   MSSQL_SA_PASSWORD=... infrastructure/scripts/restore.sh /path/to/backup-root/20261118T020000Z
# Optional:
#   RESTORE_AS=<database>   restore the database under another name (for a restore drill) and skip the files.
# An encrypted set must first be decrypted:
#   openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_ENCRYPTION_PASSPHRASE -in SET.tar.enc | tar -x
set -euo pipefail
SET="${1:?backup set folder required}"
: "${MSSQL_SA_PASSWORD:?set MSSQL_SA_PASSWORD}"
DB="${RESTORE_AS:-${DB_NAME:-marms}}"

echo "1/3 Checking the manifest"
( cd "$SET" && shasum -a 256 -c MANIFEST.sha256 --quiet )
if [ -f "$SET/FILES.txt" ]; then
  # Sets from incremental backups list every file with its size.
  ( cd "$SET" && while read -r size path; do
      [ -f "$path" ] && [ "$(wc -c < "$path" | tr -d ' ')" = "$size" ] || { echo "Missing or changed: $path" >&2; exit 1; }
    done < FILES.txt )
fi

BAK="$(ls "$SET"/*.bak | head -1)"
NAME="$(basename "$BAK")"
echo "2/3 Restoring $NAME as database $DB"
docker compose exec -T mssql mkdir -p /var/opt/mssql/backup
docker compose cp "$BAK" "mssql:/var/opt/mssql/backup/$NAME"
# docker compose cp keeps the host's owner and mode, which SQL Server (running as mssql) cannot read.
docker compose exec -T -u 0 mssql chown mssql:mssql "/var/opt/mssql/backup/$NAME"
LOGICAL=$(docker compose exec -T mssql /opt/mssql-tools18/bin/sqlcmd -C -b -h -1 -W -S localhost -U sa -P "$MSSQL_SA_PASSWORD" \
  -Q "SET NOCOUNT ON; RESTORE FILELISTONLY FROM DISK = N'/var/opt/mssql/backup/$NAME'" | awk '{print $1}' | head -2 | tr '\n' ' ') \
  || { echo "SQL Server cannot read $NAME" >&2; exit 1; }
DATA_NAME=$(echo "$LOGICAL" | awk '{print $1}')
LOG_NAME=$(echo "$LOGICAL" | awk '{print $2}')
docker compose exec -T mssql /opt/mssql-tools18/bin/sqlcmd -C -b -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -Q "
  IF DB_ID(N'$DB') IS NOT NULL ALTER DATABASE [$DB] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
  RESTORE DATABASE [$DB] FROM DISK = N'/var/opt/mssql/backup/$NAME' WITH REPLACE, CHECKSUM,
    MOVE N'$DATA_NAME' TO N'/var/opt/mssql/data/$DB.mdf', MOVE N'$LOG_NAME' TO N'/var/opt/mssql/data/${DB}_log.ldf';
  ALTER DATABASE [$DB] SET MULTI_USER;"
docker compose exec -T mssql rm -f "/var/opt/mssql/backup/$NAME"

if [ -n "${RESTORE_AS:-}" ]; then
  echo "3/3 Restore drill: files not restored (the live file store is left as it is)"
else
  echo "3/3 Restoring the file store"
  docker compose cp "$SET/files/." api:/app/storage
  docker compose restart api
fi
echo "Restore complete."
