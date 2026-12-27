#!/bin/bash
# Sets the ERP up the first time (about ten minutes), then runs it. An interrupted set-up goes on where it can.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# Railway mounts a volume as root (RAILWAY_RUN_UID=0 there): the files go to Odoo's own user, and so does the rest of this.
if [ "$(id -u)" = 0 ]; then
  user=${ERP_USER:-odoo}
  files=${ERP_FILES:-/var/lib/odoo}
  mkdir -p "$files"
  [ "$(stat -c %U "$files")" = "$user" ] || chown -R "$user" "$files"
  export HOME="$files"
  exec setpriv --reuid "$user" --regid "$(id -g "$user")" --init-groups "$0" "$@"
fi
ODOO=${ODOO:-/entrypoint.sh odoo}
DB=${ERP_DB:-erp}
ADMIN_PASSWORD=${ADMIN_PASSWORD:-}
MODULES=$(python3 -c "import json;print(','.join(json.load(open('$here/install.json'))['modules']))")
# In the app's own database (ERP_SHARED_DB=1) both have the same records: whitelabel/README.md there, "One database".
SHARED=${ERP_SHARED_DB:-}
[ "$SHARED" != 1 ] || { DB=${ERP_DB:-postgres}; MODULES="$MODULES,suite_shared"; set -- "--db_maxconn=${DB_MAXCONN:-24}" "$@"; }
LANGS=$(python3 -c "import json;print(','.join(json.load(open('$here/install.json'))['languages']) or 'en_US')")

# The database can be minutes behind on a first deploy, when everything starts at once.
python3 - <<'PY'
import os, socket, sys, time
host, port = os.environ.get("HOST", "db"), int(os.environ.get("DB_PORT", "5432"))
for _ in range(150):
    try:
        socket.create_connection((host, port), 3).close()
        sys.exit(0)
    except OSError:
        time.sleep(2)
sys.exit(f"No database at {host}:{port}.")
PY

if [ "$SHARED" = 1 ]; then
  # The app makes the ERP's place in the database once its own tables are there, a few minutes on a first deploy.
  python3 - "$DB" <<'PY'
import os, sys, time
import psycopg2
said = False
for _ in range(360):
    try:
        with psycopg2.connect(host=os.environ.get("HOST", "db"), port=os.environ.get("DB_PORT", "5432"), user=os.environ["USER"], password=os.environ["PASSWORD"], dbname=sys.argv[1], connect_timeout=5) as c:
            cur = c.cursor()
            cur.execute("SELECT current_schema(), to_regclass('suite.changes')")
            if cur.fetchone() == ("erp", "suite.changes"):
                sys.exit(0)
            why = "its schema isn't there yet"
    except psycopg2.Error as e:
        why = str(e).strip().splitlines()[-1]
    if not said:
        print("Waiting for the app to make the ERP's place in its database.", flush=True)
        said = True
    time.sleep(5)
sys.exit(f"The app's database isn't ready for the ERP: {why}. Is ERP_DB_PASSWORD set on the app, and has it started?")
PY
fi

ready() { echo "print('SUITE', env['ir.config_parameter'].sudo().get_param('suite.ready'))" | $ODOO shell -d "$DB" --no-http --log-level=error 2>/dev/null | grep -q 'SUITE 1'; }

if ! ready; then
  if [ "${#ADMIN_PASSWORD}" -lt 12 ]; then echo "Set ADMIN_EMAIL, and ADMIN_PASSWORD with 12 characters or more, for the first start."; exit 1; fi
  echo "Setting up the ERP. This happens once."
  $ODOO -d "$DB" -i base --load-language="$LANGS" --without-demo=True --stop-after-init --no-http
  $ODOO shell -d "$DB" --no-http < "$here/company.py"
  $ODOO -d "$DB" -i "$MODULES" --without-demo=True --stop-after-init --no-http
  $ODOO shell -d "$DB" --no-http < "$here/tidy.py"
  $ODOO shell -d "$DB" --no-http < "$here/finish.py"
  ready || { echo "The set-up didn't finish: see above."; exit 1; }
fi
if [ "$SHARED" = 1 ] && ! echo "print('SHARED', env['ir.module.module'].search_count([('name', '=', 'suite_shared'), ('state', '=', 'installed')]))" | $ODOO shell -d "$DB" --no-http --log-level=error 2>/dev/null | grep -q 'SHARED 1'; then
  $ODOO -d "$DB" -i suite_shared --stop-after-init --no-http
fi
# With a filter Odoo looks among the databases it lists, and it never lists one called postgres: -d alone names it.
[ "$SHARED" = 1 ] || set -- "--db-filter=^$DB\$" "$@"
exec $ODOO -d "$DB" --no-database-list --proxy-mode "$@"
