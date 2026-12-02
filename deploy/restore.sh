#!/bin/sh
# Restores a backup made by backup.sh (or BACKUP.bat):
#
#   deploy/restore.sh backups/2026-12-01_0230
#
# Replaces the current database and media with the backup's. Asks first.
set -eu

cd "$(dirname "$0")/.."
SOURCE="${1:?Give the backup folder, e.g. backups/2026-12-01_0230}"
COMPOSE="docker compose -f docker-compose.yml -f docker-compose.prod.yml"

[ -f "$SOURCE/database.dump" ] || { echo "No database.dump in $SOURCE"; exit 1; }
printf "This replaces ALL current data with the backup in %s. Type RESTORE to continue: " "$SOURCE"
read -r answer
[ "$answer" = "RESTORE" ] || { echo "Cancelled."; exit 1; }

$COMPOSE stop backend frontend
# Load into a new, empty database and swap it in only when that fully worked.
# An empty start also lets the API's migrations upgrade a backup taken by an
# older version.
$COMPOSE exec -T db sh -c 'dropdb -U "$POSTGRES_USER" --if-exists bbh_incoming && createdb -U "$POSTGRES_USER" -O "$POSTGRES_USER" bbh_incoming'
if ! $COMPOSE exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d bbh_incoming --no-owner --exit-on-error --single-transaction' < "$SOURCE/database.dump"; then
  $COMPOSE exec -T db sh -c 'dropdb -U "$POSTGRES_USER" --if-exists bbh_incoming'
  $COMPOSE up -d
  echo "The backup could not be restored. Nothing was changed."
  exit 1
fi
$COMPOSE exec -T db sh -c 'dropdb -U "$POSTGRES_USER" --force "$POSTGRES_DB" && psql -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 -c "ALTER DATABASE bbh_incoming RENAME TO \"$POSTGRES_DB\""'
if [ -f "$SOURCE/media.tar.gz" ]; then
  $COMPOSE run --rm --no-deps -T --entrypoint sh backend -c 'find /app/media -mindepth 1 -delete; tar -xzf - -C /app/media' < "$SOURCE/media.tar.gz"
fi
$COMPOSE up -d
echo "Restored from $SOURCE. The API applies any newer migrations as it starts."
