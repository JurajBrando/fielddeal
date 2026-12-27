# Checks that the books have a chart of accounts, then marks the ERP ready.
import json, os

install = json.load(open(os.environ.get("SUITE_INSTALL", "/opt/suite/install.json")))
company = env["res.company"].browse(1)
if not company.chart_template:
    env["account.chart.template"].try_loading((install.get("country") or "").lower() or "generic_coa", company, install_demo=False)
# Nothing sent to Odoo's makers by the clock.
for cron in ("base_vat.vies_iap_check_update", "digest.ir_cron_digest_scheduler_action"):
    cron = env.ref(cron, raise_if_not_found=False)
    if cron:
        cron.active = False
env.ref("base.partner_root").name = env["ir.config_parameter"].get_param("web.web_app_name")
env["ir.config_parameter"].set_param("digest.default_digest_emails", False)
# Accounts come from an administrator or the field-service app, never from the sign-in page.
env["ir.config_parameter"].set_param("auth_signup.invitation_scope", "b2b")
if company.uses_default_logo:
    from odoo.tools import file_open
    import base64
    with file_open("suite/static/img/icon.png", "rb") as icon:
        company.logo = base64.b64encode(icon.read())

missing = [m for m in install["modules"] if env["ir.module.module"].search([("name", "=", m)]).state != "installed"]
if missing or not company.chart_template:
    print("Not installed:", missing, "chart:", company.chart_template)
else:
    env["ir.config_parameter"].set_param("suite.ready", "1")
    env.cr.commit()
