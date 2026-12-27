from odoo import api, models
from odoo.exceptions import AccessDenied

from ..brand import BRAND, secret


class ResUsers(models.Model):
    _inherit = "res.users"

    def _check_credentials(self, credential, env):
        if credential.get("type") != "suite_ticket":
            return super()._check_credentials(credential, env)
        Ticket = self.env["suite.ticket"]
        data = Ticket._read_ticket(credential.get("ticket"), secret())
        if not data or data["email"] != self.env.user.login.lower() or not self.env.user.active or not Ticket._use(data["jti"]):
            raise AccessDenied()
        # Someone who set up a second step here is still asked for it.
        return {"uid": self.env.user.id, "auth_method": "suite_ticket", "mfa": "default"}

    @api.model
    def _suite_user(self, data):
        """The account for an owner or admin of the field-service app, made the first time they come over."""
        user = self.sudo().with_context(active_test=False).search([("login", "=ilike", data["email"].replace("%", r"\%").replace("_", r"\_"))], limit=1)
        if user:
            return user
        admin = self.env.ref("base.user_admin").sudo()
        langs = dict(self.env["res.lang"].sudo().get_installed())
        lang = {"sk": "sk_SK", "es": "es_ES"}.get(BRAND.get("language"))
        return self.sudo().with_context(no_reset_password=True).create({
            "name": data["name"],
            "login": data["email"],
            "email": data["email"],
            "company_id": admin.company_id.id,
            "company_ids": [(6, 0, admin.company_ids.ids)],
            "group_ids": [(6, 0, admin.group_ids.ids)],
            "lang": lang if lang in langs else admin.lang,
            "tz": "Europe/Bratislava" if BRAND.get("language") == "sk" else admin.tz,
        })
