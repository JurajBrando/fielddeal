#!/bin/bash
# While the package is made: an empty database with field service, the ERP and B2B set up in it. The passwords used here
# are thrown away; every computer makes its own at its first start (run.sh).
. /opt/fielddeal/common.sh
set -e
chown fielddeal: data log data/files
as() { runuser -u fielddeal -- env PATH="$PATH" LANG=C.UTF-8 "$@"; }
as initdb -D data/db -U postgres --encoding=UTF8 --locale=C.UTF-8 --auth-local=trust --auth-host=scram-sha-256 >/dev/null
as pg_ctl -w -s -D data/db -o "-p $PORT_DB -k /tmp -c listen_addresses=" -l log/boot.log start
as psql -h /tmp -p $PORT_DB -U postgres -d postgres -v ON_ERROR_STOP=1 -q -1 -f boot.sql
for k in DB_PASSWORD JWT_SECRET SUITE_SECRET ERP_DB_PASSWORD B2B_DB_PASSWORD B2B_AUTH_SECRET B2B_KEYS_SECRET B2B_UNSUB_SECRET; do echo "$k=$(r)"; done >data/secrets
. data/secrets
as psql -h /tmp -p $PORT_DB -U postgres -d postgres -q -c "alter role postgres password '$DB_PASSWORD'; alter role authenticator password '$DB_PASSWORD'; alter role supabase_auth_admin password '$DB_PASSWORD'"
as pg_ctl -w -s -D data/db stop
chown fielddeal: data/secrets
rm -f /opt/fielddeal/log/status
as env SETUP=1 /opt/fielddeal/run.sh &
for i in $(seq 900); do s=$(./status.sh); case "$s" in READY) break ;; FAILED*) wait; exit 1 ;; esac; sleep 2; done
[ "$s" = READY ]
./stop.sh
rm -f /opt/fielddeal/data/secrets /opt/fielddeal/data/erp.conf /opt/fielddeal/log/*.log
echo "DATABASE MADE"
