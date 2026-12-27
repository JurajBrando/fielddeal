from odoo import fields, models

NAMES = {
    "clients": "Customer", "properties": "Address", "client_contacts": "Contact", "services": "Price list", "suppliers": "Supplier", "requests": "Request", "quotes": "Quote",
    "jobs": "Job", "visits": "Visit", "invoices": "Invoice", "payments": "Payment", "expenses": "Expense", "purchase_orders": "Purchase order", "stock_locations": "Stock location",
    "stock_moves": "Stock", "time_entries": "Hours", "memberships": "Person",
}


class SuiteProblem(models.Model):
    """What one app saved and the other couldn't take."""

    _name = "suite.problem"
    _description = "Not shared yet"
    _auto = False
    _order = "id desc"

    direction = fields.Selection([("to_erp", "From field service to here"), ("from_erp", "From here to field service")], readonly=True)
    table_name = fields.Char("Record", readonly=True)
    what = fields.Char(compute="_compute_what")
    key = fields.Char(readonly=True)
    error = fields.Char("Why", readonly=True)
    tries = fields.Integer(readonly=True)
    next_at = fields.Datetime("Tried again", readonly=True)

    @property
    def _table_query(self):
        if not self.env["suite.sync"]._company():
            return "SELECT 0 AS id, NULL::text AS direction, NULL::text AS table_name, NULL::text AS key, NULL::text AS error, 0 AS tries, NULL::timestamp AS next_at WHERE false"
        return "SELECT id::int AS id, direction, table_name, key, error, tries, next_at AT TIME ZONE 'UTC' AS next_at FROM suite.changes WHERE error IS NOT NULL"

    def _compute_what(self):
        for p in self:
            if p.direction == "from_erp" and p.table_name in self.env:
                record = self.env[p.table_name].browse(int(p.key)).exists()
                p.what = record.display_name or p.table_name
            else:
                p.what = self.env._(NAMES.get(p.table_name, p.table_name))  # pylint: disable=gettext-variable

    def action_again(self):
        self.env.cr.execute("UPDATE suite.changes SET next_at = now(), tries = 0 WHERE id = ANY(%s)", [self.ids])
        self.env.cr.execute("SELECT pg_notify('suite_changes', '')")
        return {"type": "ir.actions.client", "tag": "reload"}

    def action_open(self):
        self.ensure_one()
        if self.direction == "from_erp":
            return {"type": "ir.actions.act_window", "res_model": self.table_name, "res_id": int(self.key), "views": [(False, "form")]}
        return False
