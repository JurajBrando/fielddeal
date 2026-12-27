# Extras Odoo adds by itself that send what people type to its makers' services, or speak in Odoo's name. Apps can turn them on.
# One that something wanted here is built on stays.
import json, os

wanted = set(json.load(open(os.environ.get("SUITE_INSTALL", "/opt/suite/install.json")))["modules"])
extras = ["partner_autocomplete", "snailmail", "web_unsplash", "mail_bot", "crm_iap_enrich", "crm_iap_mine", "website_crm_iap_reveal", "iap_crm"]
found = env["ir.module.module"].search([("name", "in", extras), ("state", "=", "installed")])
found = found.filtered(lambda m: not wanted & set(m.downstream_dependencies().mapped("name")))
if found:
    found.button_immediate_uninstall()
