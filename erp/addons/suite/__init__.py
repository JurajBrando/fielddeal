from . import controllers, models
from .brand import BRAND


def post_init(env):
    env["ir.config_parameter"].set_param("web.web_app_name", BRAND["name"])
    # Odoo's weekly report to its makers: address, users, apps, and the company's name, email and phone.
    # It's also blocked in models/publisher_warranty.py, so turning this on again sends nothing.
    cron = env.ref("mail.ir_cron_module_update_notification", raise_if_not_found=False)
    if cron:
        cron.active = False
    # Quantities have three places in the field-service app (12.345 m2); with two the totals would differ.
    unit = env["decimal.precision"].search([("name", "=", "Product Unit")])
    if unit and unit.digits < 3:
        unit.digits = 3
