#!/bin/sh
# Restores the newest dump of every database in $DATABASES into a throwaway
# PostgreSQL (unix socket only) and checks tables and rows. It has no
# credentials and never connects to the real cluster.
set -eu

BACKUP_DIR="${BACKUP_DIR:-/backup}"
WORK_DIR="${WORK_DIR:-/work}"
MAX_AGE_HOURS="${MAX_AGE_HOURS:-48}"
export PGDATA="$WORK_DIR/pgdata"
export PGHOST="$WORK_DIR"
export PGUSER=postgres

notify_failure() {
  [ -n "${NTFY_TOKEN:-}" ] || return 0
  wget -q -T 10 -O /dev/null \
    --header "Authorization: Bearer $NTFY_TOKEN" \
    --header "Title: DB restore test failed" \
    --header "Priority: high" \
    --post-data "$1" "$NTFY_URL" || echo "WARN: ntfy notification failed"
}

on_exit() {
  rc=$?
  pg_ctl stop -m immediate >/dev/null 2>&1 || true
  [ "$rc" -eq 0 ] || notify_failure "n8n-db restore test failed (exit $rc). Check the Job logs in namespace n8n."
}
trap on_exit EXIT
trap 'exit 143' TERM INT

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

initdb --username=postgres --auth=trust --encoding=UTF8 \
  --locale-provider=builtin --builtin-locale=C.UTF-8 --locale=C >/dev/null
pg_ctl start -w -l "$WORK_DIR/postgres.log" -o "-k $WORK_DIR \
  -c listen_addresses='' -c shared_buffers=32MB -c maintenance_work_mem=32MB \
  -c max_connections=10 -c fsync=off -c full_page_writes=off -c max_wal_size=256MB" >/dev/null

for db in $DATABASES; do
  dump=$(ls -1 "$BACKUP_DIR/$db/daily"/*.dump | sort -r | head -n 1)
  [ -n "$dump" ] || fail "$db: no dump found"
  age_hours=$((($(date +%s) - $(stat -c %Y "$dump")) / 3600))
  [ "$age_hours" -le "$MAX_AGE_HOURS" ] || fail "$db: newest dump $dump is ${age_hours}h old"
  echo "Restoring $dump"

  createdb "$db"
  pg_restore --exit-on-error --no-owner --no-privileges --dbname="$db" "$dump"

  # Every table with data in the archive must exist after the restore
  expected=$(pg_restore --list "$dump" | grep -c ' TABLE DATA ') || fail "$db: dump has no table data"
  tables=$(psql -d "$db" -v ON_ERROR_STOP=1 -At -c "
    SELECT format('%I.%I', n.nspname, c.relname)
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'r' AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    ORDER BY 1")
  [ -n "$tables" ] || fail "$db: no tables restored"

  count=0
  rows=0
  while IFS= read -r table; do
    n=$(psql -d "$db" -v ON_ERROR_STOP=1 -At -c "SELECT count(*) FROM $table") || fail "$db: cannot count $table"
    echo "  $table: $n"
    count=$((count + 1))
    rows=$((rows + n))
  done <<TABLES
$tables
TABLES

  [ "$count" -ge "$expected" ] || fail "$db: $count tables restored, $expected expected"
  [ "$rows" -gt 0 ] || fail "$db: every table is empty"
  echo "OK $db: $count tables, $rows rows"
done
