#!/bin/bash
# While the package is made: the smallest clean copy of the database.
. /opt/fielddeal/common.sh
as() { runuser -u fielddeal -- env PATH="$PATH" LANG=C.UTF-8 "$@"; }
as pg_ctl -w -s -D data/db -o "-p $PORT_DB -k /tmp -c listen_addresses= -c min_wal_size=32MB -c max_wal_size=64MB -c max_locks_per_transaction=512 -c wal_level=logical" -l log/boot.log start
as vacuumdb -h /tmp -p $PORT_DB -U postgres -a -f -z -q
as psql -h /tmp -p $PORT_DB -U postgres -d postgres -qAt "$@"
as psql -h /tmp -p $PORT_DB -U postgres -d postgres -q -c "checkpoint" -c "select pg_switch_wal()" -c "checkpoint" >/dev/null
as pg_ctl -w -s -D data/db stop
