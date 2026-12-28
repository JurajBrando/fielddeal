# Shared by FieldDeal's scripts. Everything listens on this computer only.
H=/opt/fielddeal
cd /opt/fielddeal || exit 1
export LANG=C.UTF-8 LC_ALL=C.UTF-8 PATH=$H/pg/bin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
L=$H/log
PORT_APP=28080 PORT_ERP=28090 PORT_B2B=28030 PORT_DB=28544 PORT_AUTH=28999 PORT_REST=28300 PORT_FILES=28500 PORT_FINDER=28070
SQL="psql -h /tmp -p $PORT_DB -U postgres -d postgres -v ON_ERROR_STOP=1 -qAt"
r() { head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'; }
say() { echo "$*" >$L/status; echo "$*"; }
code() { curl -s -m 10 -o /dev/null -w '%{http_code}' "$1"; }
is_ready() { curl -s -m 10 localhost:$PORT_APP/api/health | grep -q '"ok":true' && [ "$(code localhost:$PORT_ERP/web/login)$(code localhost:$PORT_FINDER/health)$(code localhost:$PORT_B2B/sign-in)" = 200200200 ]; }
start_db() {
  rm -f /opt/fielddeal/data/db/postmaster.pid /tmp/.s.PGSQL.28544 /tmp/.s.PGSQL.28544.lock
  pg/bin/postgres -D data/db -p $PORT_DB -k /tmp -c listen_addresses=127.0.0.1 -c wal_level=logical -c max_locks_per_transaction=512 -c dynamic_shared_memory_type=mmap >$L/db.log 2>&1 &
  DB_PID=$!
  for i in $(seq 300); do
    pg_isready -q -h /tmp -p $PORT_DB && return 0
    kill -0 $DB_PID 2>/dev/null || return 1
    sleep 1
  done
  return 1
}
stop_db() { kill -INT $DB_PID 2>/dev/null; wait $DB_PID 2>/dev/null; }
# Ends a copy that still runs, and gives its database time to close.
stop_all() {
  [ "$(id -u)" = 0 ] || return
  pgrep -u fielddeal >/dev/null || return
  pkill -TERM -u fielddeal -f '/opt/fielddeal/run.sh'
  for i in $(seq 40); do
    pgrep -u fielddeal >/dev/null || return
    [ $i = 12 ] && { pkill -TERM -u fielddeal -x node; pkill -TERM -u fielddeal -f odoo-bin; }
    [ $i = 16 ] && pkill -INT -u fielddeal -x postgres
    sleep 1
  done
  pkill -KILL -u fielddeal; sleep 1
}
