#!/bin/bash
# Runs every part as the ordinary user "fielddeal".
. /opt/fielddeal/common.sh
fail() { say "FAILED $*"; for f in $L/*.log; do echo "== $f"; tail -n 6 $f; done; kill $APPS 2>/dev/null; stop_db; exit 1; }
APPS=
stop() { trap - EXIT INT TERM HUP; kill $APPS 2>/dev/null; for i in $(seq 10); do kill -0 $APPS 2>/dev/null || break; sleep 1; done; stop_db; exit; }
trap stop INT TERM HUP
[ "$(df --output=avail -m $H | tail -1)" -gt 500 ] || fail "The disk is full: FieldDeal needs some free room to start."
say "Starting the database..."
start_db || fail "The database didn't start."

if [ ! -f data/secrets ]; then
  # The first start on this computer: every password and key is made here, and is nobody else's.
  say "Making this computer's own passwords..."
  umask 077
  for k in DB_PASSWORD JWT_SECRET SUITE_SECRET ERP_DB_PASSWORD B2B_DB_PASSWORD B2B_AUTH_SECRET B2B_KEYS_SECRET B2B_UNSUB_SECRET; do echo "$k=$(r)"; done >data/secrets.new
  . data/secrets.new
  $SQL -1 <<S || fail "The passwords couldn't be set."
alter role postgres password '$DB_PASSWORD'; alter role authenticator password '$DB_PASSWORD'; alter role supabase_auth_admin password '$DB_PASSWORD';
alter role erp password '$ERP_DB_PASSWORD'; alter role agentsdr password '$B2B_DB_PASSWORD';
update erp.ir_config_parameter set value = '$(r)' where key = 'database.secret';
update erp.ir_config_parameter set value = gen_random_uuid()::text where key = 'database.uuid';
update erp.ir_config_parameter set value = now()::timestamp(0)::text where key = 'database.create_date';
S
  mv data/secrets.new data/secrets
  umask 022
fi
. data/secrets
DB=127.0.0.1:$PORT_DB/postgres
APP=http://localhost:$PORT_APP
[ ! -f data/settings ] || { set -a; . data/settings; set +a; }

say "Starting field service..."
env FILES_DIR=$H/data/files DB_URL=postgres://postgres:$DB_PASSWORD@$DB JWT_SECRET=$JWT_SECRET PORT=$PORT_FILES node storage.mjs >$L/files.log 2>&1 & APPS="$APPS $!"
env GOTRUE_API_HOST=127.0.0.1 GOTRUE_API_PORT=$PORT_AUTH PORT=$PORT_AUTH API_EXTERNAL_URL=$APP/auth/v1 GOTRUE_DB_DRIVER=postgres GOTRUE_DB_DATABASE_URL="postgres://supabase_auth_admin:$DB_PASSWORD@$DB?sslmode=disable" GOTRUE_DB_MIGRATIONS_PATH=$H/migrations GOTRUE_SITE_URL=$APP GOTRUE_URI_ALLOW_LIST="$APP/**" GOTRUE_DISABLE_SIGNUP=true GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_MAILER_AUTOCONFIRM=true GOTRUE_MAILER_OTP_EXP=86400 GOTRUE_MAILER_OTP_LENGTH=10 GOTRUE_EXTERNAL_PHONE_ENABLED=false GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED=false GOTRUE_PASSWORD_MIN_LENGTH=8 GOTRUE_JWT_SECRET=$JWT_SECRET GOTRUE_JWT_EXP=3600 GOTRUE_JWT_AUD=authenticated GOTRUE_JWT_ADMIN_ROLES=service_role GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated GOTRUE_OAUTH_SERVER_ENABLED=true GOTRUE_OAUTH_SERVER_AUTHORIZATION_PATH=/oauth/consent GOTRUE_OAUTH_SERVER_ALLOW_DYNAMIC_REGISTRATION=true bin/gotrue >$L/auth.log 2>&1 & APPS="$APPS $!"
env PGRST_DB_URI=postgres://authenticator:$DB_PASSWORD@$DB PGRST_DB_SCHEMAS=public PGRST_DB_EXTRA_SEARCH_PATH=public,extensions PGRST_DB_MAX_ROWS=1000 PGRST_DB_ANON_ROLE=anon PGRST_DB_USE_LEGACY_GUCS=false PGRST_JWT_SECRET=$JWT_SECRET PGRST_APP_SETTINGS_JWT_EXP=3600 PGRST_SERVER_PORT=$PORT_REST PGRST_SERVER_HOST=127.0.0.1 GHCRTS=-N2 bin/postgrest >$L/rest.log 2>&1 & APPS="$APPS $!"
for i in $(seq 60); do [ "$(code localhost:$PORT_AUTH/health)" = 200 ] && break; sleep 1; done
(cd fsm && exec env NODE_ENV=production JWT_SECRET=$JWT_SECRET ERP_URL=http://localhost:$PORT_ERP ERP_SHARED_DB=1 ERP_DB_PASSWORD=$ERP_DB_PASSWORD B2B_URL=http://localhost:$PORT_B2B B2B_DB_PASSWORD=$B2B_DB_PASSWORD SUITE_SECRET=$SUITE_SECRET PORT=$PORT_APP APP_URL=$APP SUPABASE_DB_URL=postgres://postgres:$DB_PASSWORD@$DB SUPABASE_AUTH_URL=http://127.0.0.1:$PORT_AUTH SUPABASE_REST_URL=http://127.0.0.1:$PORT_REST SUPABASE_STORAGE_URL=http://127.0.0.1:$PORT_FILES CREWTAVO_PLATFORM=compose node server.mjs) >$L/app.log 2>&1 & APPS="$APPS $!"
for i in $(seq 200); do curl -s -m 5 localhost:$PORT_APP/api/health | grep -q '"ok":true' && break; sleep 2; done

# The ERP's settings, with this computer's password in them.
(umask 077; cat >data/erp.conf <<C
[options]
addons_path = $H/erp/odoo/addons,$H/erp/addons
db_host = 127.0.0.1
db_port = $PORT_DB
db_user = erp
db_password = $ERP_DB_PASSWORD
db_name = postgres
db_maxconn = 24
list_db = False
http_interface = 127.0.0.1
http_port = $PORT_ERP
data_dir = $H/data/erp-files
max_cron_threads = 1
C
)
if [ -n "$SETUP" ]; then . /opt/fielddeal/setup.sh; fi
odoo() { env ERP_SHARED_DB=1 FSM_URL=$APP SUITE_SECRET=$SUITE_SECRET venv/bin/python -s erp/odoo/odoo-bin "$@"; }
if [ "$(cat data/version 2>/dev/null)" != "$(cat version)" ]; then
  say "Bringing the ERP up to this version..."
  odoo -c data/erp.conf -u suite,suite_shared --stop-after-init --no-http >$L/erp-update.log 2>&1 || fail "The ERP couldn't be updated."
  cp version data/version
fi
say "Starting the ERP and B2B..."
env ERP_SHARED_DB=1 FSM_URL=$APP SUITE_SECRET=$SUITE_SECRET venv/bin/python -s erp/odoo/odoo-bin -c data/erp.conf --no-database-list >$L/erp.log 2>&1 & APPS="$APPS $!"
mkdir -p data/finder
env FINDER_DATA=$H/data/finder BIND=127.0.0.1 PORT=$PORT_FINDER SUITE_SECRET=$SUITE_SECRET TZ_NAME=Europe/Bratislava FILES_DIR=/mnt/c/Users FILES_MEMORY=2GB PYTHONPATH=$H/b2b/lib LD_LIBRARY_PATH=$H/b2b/browser-libs BROWSER_PATH=$H/b2b/browser/chromium PLAYWRIGHT_NODEJS_PATH=/usr/local/bin/node python3 b2b/finder/finder.py >$L/finder.log 2>&1 & APPS="$APPS $!"
B=http://localhost:$PORT_B2B
(cd sdr && exec env NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=127.0.0.1 PORT=$PORT_B2B APP_URL=$B BETTER_AUTH_URL=$B NEXT_PUBLIC_APP_URL=$B OPENROUTER_SITE_URL=$B DATABASE_URL=postgres://agentsdr:$B2B_DB_PASSWORD@$DB DATABASE_SSL=disable SUITE_SHARED_DB=1 BETTER_AUTH_SECRET=$B2B_AUTH_SECRET INTEGRATION_CREDENTIALS_KEY=$B2B_KEYS_SECRET UNSUBSCRIBE_SECRET=$B2B_UNSUB_SECRET TZ_NAME=Europe/Bratislava FSM_URL=$APP SUITE_SECRET=$SUITE_SECRET FINDER_URL=http://127.0.0.1:$PORT_FINDER EXPLEE_URL="$(cat $H/b2b/explee.txt)" PARTNER_NAME=HeroFactory DEFAULT_PHONE_COUNTRY=SK node server.js) >$L/b2b.log 2>&1 & APPS="$APPS $!"
for i in $(seq 150); do is_ready && break; sleep 2; done
is_ready || fail "Part of FieldDeal didn't start."
say READY
wait $DB_PID
fail "The database stopped."
