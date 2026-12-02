#!/bin/sh
# Daily backup on the live server: database + uploaded pictures and videos.
#
#   crontab -e
#   30 2 * * * /opt/browbeautyhub/deploy/backup.sh >> /var/log/bbh-backup.log 2>&1
#
# Keeps BACKUP_KEEP_DAYS days (default 14) in BACKUP_DIR (default ./backups).
# Copy the backups off the server too (see DEPLOYMENT.md, "Off-site copies").
set -eu

cd "$(dirname "$0")/.."
BACKUP_DIR="${BACKUP_DIR:-$(pwd)/backups}"
KEEP="${BACKUP_KEEP_DAYS:-14}"
STAMP="$(date +%Y-%m-%d_%H%M)"
TARGET="$BACKUP_DIR/$STAMP"
COMPOSE="docker compose -f docker-compose.yml -f docker-compose.prod.yml"

mkdir -p "$TARGET"

# Database: custom-format dump, restorable with deploy/restore.sh.
$COMPOSE exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner' > "$TARGET/database.dump"

# Uploaded media from the named volume.
$COMPOSE exec -T backend tar -czf - -C /app/media . > "$TARGET/media.tar.gz"

# Integrity check: the dump must list its contents.
$COMPOSE exec -T db pg_restore --list < "$TARGET/database.dump" > /dev/null

echo "$(date) backup written to $TARGET"
find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -mtime +"$KEEP" -exec rm -rf {} +
