# The business and its administrator, before the modules: the chart of accounts goes by the company's country.
import json, os

install = json.load(open(os.environ.get("SUITE_INSTALL", "/opt/suite/install.json")))
company = env["res.company"].browse(1)
country = env["res.country"].search([("code", "=", install.get("country") or "")], limit=1)
currency = env["res.currency"].with_context(active_test=False).search([("name", "=", install.get("currency") or "")], limit=1)
if currency:
    currency.active = True
company.write({"name": os.environ.get("COMPANY_NAME") or install["name"], **({"country_id": country.id} if country else {}), **({"currency_id": currency.id} if currency else {})})
lang = next((code for code in install["languages"] if code != "en_US"), "en_US")
admin = env.ref("base.user_admin")
email = (os.environ.get("ADMIN_EMAIL") or "admin@erp.local").strip().lower()
admin.write({"login": email, "email": email, "password": os.environ["ADMIN_PASSWORD"], "lang": lang, "tz": install.get("timezone") or "UTC"})
company.partner_id.lang = lang
env.cr.commit()
