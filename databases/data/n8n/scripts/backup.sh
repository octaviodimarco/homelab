#!/bin/sh
# Daily logical backup (pg_dump -Fc) of every database in $DATABASES.
# Layout: $BACKUP_DIR/<db>/{daily,monthly}/<db>-<date>.dump
set -eu

BACKUP_DIR="${BACKUP_DIR:-/backup}"
KEEP_DAILY="${KEEP_DAILY:-30}"
KEEP_MONTHLY="${KEEP_MONTHLY:-12}"
tmp=""

notify_failure() {
  [ -n "${NTFY_TOKEN:-}" ] || return 0
  wget -q -T 10 -O /dev/null \
    --header "Authorization: Bearer $NTFY_TOKEN" \
    --header "Title: DB backup failed" \
    --header "Priority: high" \
    --post-data "$1" "$NTFY_URL" || echo "WARN: ntfy notification failed"
}

on_exit() {
  rc=$?
  [ -z "$tmp" ] || rm -f "$tmp"
  [ "$rc" -eq 0 ] || notify_failure "n8n-db backup failed (exit $rc). Check the Job logs in namespace n8n."
}
trap on_exit EXIT
trap 'exit 143' TERM INT

# Newest first by name (ISO dates sort chronologically); remove beyond $2.
prune() {
  ls -1 "$1"/*.dump | sort -r | tail -n +"$(($2 + 1))" | while read -r f; do
    echo "Removing $f"
    rm -f "$f"
  done
}

day=$(date +%Y-%m-%d)
month=$(date +%Y-%m)

for db in $DATABASES; do
  daily="$BACKUP_DIR/$db/daily"
  monthly="$BACKUP_DIR/$db/monthly"
  mkdir -p "$daily" "$monthly"
  # Leftovers of runs that were killed before their trap could run
  find "$daily" "$monthly" -name '*.tmp.*' -mtime +1 -exec rm -f {} +

  tmp=$(mktemp "$daily/.$db.tmp.XXXXXX")
  pg_dump -Fc --dbname="$db" --file="$tmp"
  # Read the whole archive back before publishing it
  pg_restore --file=/dev/null "$tmp"
  mv "$tmp" "$daily/$db-$day.dump"
  echo "OK $daily/$db-$day.dump ($(wc -c <"$daily/$db-$day.dump") bytes)"

  # First successful dump of the month becomes the monthly copy
  if [ ! -e "$monthly/$db-$month.dump" ]; then
    tmp=$(mktemp "$monthly/.$db.tmp.XXXXXX")
    cp "$daily/$db-$day.dump" "$tmp"
    mv "$tmp" "$monthly/$db-$month.dump"
    echo "OK $monthly/$db-$month.dump"
  fi
  tmp=""
done

# Only reached when every dump succeeded: a failed run never deletes backups
for db in $DATABASES; do
  prune "$BACKUP_DIR/$db/daily" "$KEEP_DAILY"
  prune "$BACKUP_DIR/$db/monthly" "$KEEP_MONTHLY"
done
