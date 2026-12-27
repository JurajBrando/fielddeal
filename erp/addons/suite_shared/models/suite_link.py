from odoo import api, fields, models


class SuiteLink(models.Model):
    """Which record here is which one in the field-service app."""

    _name = "suite.link"
    _description = "Shared record"

    table_name = fields.Char(required=True, readonly=True)
    key = fields.Char(required=True, readonly=True)
    model = fields.Char(required=True, readonly=True)
    res_id = fields.Many2oneReference(model_field="model", required=True, readonly=True)
    _key_once = models.Constraint("UNIQUE(table_name, key)", "This record is shared already.")
    _record_once = models.UniqueIndex("(model, res_id, table_name)")

    @api.model
    def _record(self, table, key, model):
        """The record here for one there, or an empty one."""
        link = self.search([("table_name", "=", table), ("key", "=", str(key))], limit=1) if key else self
        return self.env[model].with_context(active_test=False).browse(link.res_id if link and link.model == model else []).exists()

    @api.model
    def _key(self, table, record):
        return self.search([("table_name", "=", table), ("model", "=", record._name), ("res_id", "=", record.id)], limit=1).key if record else False

    @api.model
    def _join(self, table, key, record):
        old = self.search([("table_name", "=", table), "|", ("key", "=", str(key)), "&", ("model", "=", record._name), ("res_id", "=", record.id)])
        if len(old) == 1 and old.key == str(key) and old.model == record._name and old.res_id == record.id:
            return record
        old.unlink()
        self.create({"table_name": table, "key": str(key), "model": record._name, "res_id": record.id})
        self.flush_model()
        return record

    @api.model
    def _part(self, table, key):
        self.search([("table_name", "=", table), ("key", "=", str(key))]).unlink()
