# Only while the package is made (SETUP=1, read by run.sh): the empty ERP and B2B, set up once so that nobody waits for it.
say "Setting up the ERP..."
cat >/tmp/odoo-cmd <<'C'
#!/bin/bash
a=(); [ "$1" = shell ] && { a=(shell); shift; }
exec /opt/fielddeal/venv/bin/python -s /opt/fielddeal/erp/odoo/odoo-bin "${a[@]}" -c /opt/fielddeal/data/erp.conf "$@"
C
chmod +x /tmp/odoo-cmd
env PATH=/opt/fielddeal/venv/bin:$PATH ODOO=/tmp/odoo-cmd HOST=127.0.0.1 DB_PORT=$PORT_DB USER=erp PASSWORD=$ERP_DB_PASSWORD ERP_DB=postgres ERP_SHARED_DB=1 ADMIN_EMAIL=admin@erp.local ADMIN_PASSWORD=$(r) FSM_URL=$APP SUITE_SECRET=$SUITE_SECRET SUITE_INSTALL=$H/erp/server/install.json timeout 3000 bash erp/server/start.sh --stop-after-init --no-http >$L/erp-setup.log 2>&1 || fail "The ERP's setup failed."
cp version data/version
say "Setting up B2B..."
(cd b2b-setup && env DATABASE_URL=postgres://agentsdr:$B2B_DB_PASSWORD@$DB DATABASE_SSL=disable bun scripts/db/setup.ts --if-empty) >$L/b2b-setup.log 2>&1 || fail "B2B's setup failed."
