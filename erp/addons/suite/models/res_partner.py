import logging

from odoo import api, fields, models
from odoo.exceptions import UserError, ValidationError

_logger = logging.getLogger(__name__)


class ResPartner(models.Model):
    _inherit = "res.partner"

    suite_client_id = fields.Char("Field-service client", index="btree_not_null", copy=False, readonly=True, help="This customer's id in the field-service app, which keeps their name and address.")
    _suite_client_once = models.UniqueIndex("(suite_client_id) WHERE suite_client_id IS NOT NULL")

    @api.model
    def _suite_take_clients(self, clients):
        """Adds or changes the field-service app's clients. One archived here stays archived."""
        known = {p.suite_client_id: p for p in self.with_context(active_test=False).search([("suite_client_id", "in", [c["id"] for c in clients])])}
        countries = {c.code: c.id for c in self.env["res.country"].search([("code", "in", [c.get("country") for c in clients if c.get("country")])])}
        for c in clients:
            values = {
                "name": c["name"],
                "email": c.get("email") or False,
                "phone": c.get("phone") or False,
                "street": c.get("street1") or False,
                "city": c.get("city") or False,
                "zip": c.get("zip") or False,
                "country_id": countries.get(c.get("country"), False),
                "is_company": bool(c.get("company")),
            }
            partner = known.get(c["id"])
            if partner:
                partner.write({k: v for k, v in values.items() if (partner[k].id if k == "country_id" else partner[k]) != v})
            else:
                partner = self.create({**values, "suite_client_id": c["id"], "customer_rank": 1})
            # Numbers one at a time: a mistyped one is left out rather than holding up the client.
            numbers = {"company_registry": c.get("registry"), "vat": c.get("vat"), "l10n_sk_dic": c.get("dic")}
            for field, number in numbers.items():
                if not number or field not in self._fields or partner[field] == number:
                    continue
                try:
                    with self.env.cr.savepoint():
                        partner.write({field: number})
                except (UserError, ValidationError):
                    _logger.info("Left out a number that isn't right: %s of %s", field, partner.id)
        return True
