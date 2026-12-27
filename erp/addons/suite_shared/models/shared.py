"""Notices what's saved here, on every shared model."""

from odoo import api, fields, models
from odoo.exceptions import UserError


class SuiteShared(models.AbstractModel):
    _name = "suite.shared"
    _description = "Shared with field service"

    def _suite_owner(self):
        """The records that are shared: these, or what they belong to."""
        return self

    def _suite_note(self):
        Sync = self.env["suite.sync"].sudo()
        if self and Sync._on():
            owner = self._suite_owner()
            if owner:
                Sync._later(owner._name, owner.ids)

    @api.model_create_multi
    def create(self, vals_list):
        records = super().create(vals_list)
        records._suite_note()
        return records

    def write(self, vals):
        done = super().write(vals)
        self._suite_note()
        return done

    def unlink(self):
        Sync = self.env["suite.sync"].sudo()
        gone, owner = [], None
        if self and Sync._on():
            gone = [(l.table_name, l.key) for l in self.env["suite.link"].sudo().search([("model", "=", self._name), ("res_id", "in", self.ids)])]
            owner = self._suite_owner() if self._suite_owner()._name != self._name else None
        done = super().unlink()
        if owner:
            Sync._later(owner._name, owner.ids)
        elif gone:
            Sync._later(None, removed=gone)
        return done


class Partner(models.Model):
    _name = "res.partner"
    _inherit = ["res.partner", "suite.shared"]

    def _suite_owner(self):
        # Tax offices and the like that come with the ERP, and the ERP's own people, aren't customers.
        Link = self.env["suite.link"].sudo()
        known = set(Link.search([("model", "=", "res.partner"), ("res_id", "in", self.ids)]).mapped("res_id"))
        return self.filtered(lambda p: p.id in known or p.customer_rank or p.supplier_rank or p.parent_id or (self.env.uid != 1 and not p.user_ids and not p.employee_ids))


class ProductTemplate(models.Model):
    _name = "product.template"
    _inherit = ["product.template", "suite.shared"]


class Product(models.Model):
    _name = "product.product"
    _inherit = ["product.product", "suite.shared"]

    def _suite_owner(self):
        return self.product_tmpl_id


class Lead(models.Model):
    _name = "crm.lead"
    _inherit = ["crm.lead", "suite.shared"]

    suite_number = fields.Char("Field service no.", readonly=True, copy=False)


class SaleOrder(models.Model):
    _name = "sale.order"
    _inherit = ["sale.order", "suite.shared"]

    suite_number = fields.Char("Field service no.", readonly=True, copy=False)


class SaleOrderLine(models.Model):
    _name = "sale.order.line"
    _inherit = ["sale.order.line", "suite.shared"]

    def _suite_owner(self):
        return self.order_id


class Project(models.Model):
    _name = "project.project"
    _inherit = ["project.project", "suite.shared"]

    suite_number = fields.Char("Field service no.", readonly=True, copy=False)


class Task(models.Model):
    _name = "project.task"
    _inherit = ["project.task", "suite.shared"]

    suite_crew = fields.Char("Crew", readonly=True, copy=False, help="Who goes, as planned in field service.")


class PurchaseOrder(models.Model):
    _name = "purchase.order"
    _inherit = ["purchase.order", "suite.shared"]

    suite_number = fields.Char("Field service no.", readonly=True, copy=False)


class PurchaseOrderLine(models.Model):
    _name = "purchase.order.line"
    _inherit = ["purchase.order.line", "suite.shared"]

    def _suite_owner(self):
        return self.order_id


class Location(models.Model):
    _name = "stock.location"
    _inherit = ["stock.location", "suite.shared"]


class StockMove(models.Model):
    _inherit = "stock.move"

    def _action_done(self, cancel_backorder=False):
        moves = super()._action_done(cancel_backorder=cancel_backorder)
        Sync = self.env["suite.sync"].sudo()
        done = moves.filtered(lambda m: m.state == "done")
        if done and Sync._on():
            Sync._later("stock.move", done.ids)
        return moves


class Employee(models.Model):
    _name = "hr.employee"
    _inherit = ["hr.employee", "suite.shared"]


class Attendance(models.Model):
    _name = "hr.attendance"
    _inherit = ["hr.attendance", "suite.shared"]


class Partial(models.Model):
    _name = "account.partial.reconcile"
    _inherit = ["account.partial.reconcile", "suite.shared"]


class AccountMove(models.Model):
    _inherit = "account.move"

    suite_origin = fields.Selection([("fsm", "Field service"), ("erp", "Here")], "Made in", readonly=True, copy=False)
    suite_number = fields.Char("Field service no.", readonly=True, copy=False)

    def _post(self, soft=True):
        Sync = self.env["suite.sync"].sudo()
        company = Sync._company()
        if company:
            for move in self:
                if move.move_type == "out_invoice" and move.state == "draft" and not move.suite_origin and not self.env.context.get("suite_taking"):
                    move._suite_one_series()
        posted = super()._post(soft)
        if company:
            if Sync._on():
                shared = posted.filtered(lambda m: m.move_type in ("out_invoice", "in_invoice", "in_refund") and not (m.suite_origin == "fsm" and m.move_type == "out_invoice"))
                if shared:
                    Sync._later("account.move", shared.ids)
            for move in posted.filtered(lambda m: m.suite_origin == "fsm" and m.move_type == "out_invoice"):
                # Paid there before it was posted here.
                Sync._fsm(
                    """INSERT INTO suite.changes (company_id, table_name, key) SELECT company_id, 'payments', id::text FROM public.payments WHERE invoice_id = %s
                       ON CONFLICT (direction, table_name, key) DO UPDATE SET next_at = now(), ver = suite.changes.ver + 1""", move.suite_invoice_id)
                self.env.cr.execute("SELECT pg_notify('suite_changes', '')")
        return posted

    def _suite_one_series(self):
        """The next invoice number of the one series both apps have, before it's posted. One that can't go to the
        field-service app keeps the ERP's own number, and is listed under Shared records."""
        Sync = self.env["suite.sync"].sudo()
        Sync = Sync._worker_env(suite_taking=True)["suite.sync"]
        move = Sync.env["account.move"].browse(self.id)
        if move.name and move.name != "/" and move.posted_before:
            return
        if not move.invoice_date:
            move.invoice_date = fields.Date.context_today(self)
        number = []
        if Sync._try("from_erp", "account.move", str(self.id), lambda: number.append(Sync._give_invoice(move))) and number and number[0]:
            move.journal_id = move._suite_journal()
            move.name = str(number[0])
            move.payment_reference = str(number[0])[-10:]

    def button_cancel(self):
        done = super().button_cancel()
        Sync = self.env["suite.sync"].sudo()
        ours = self.filtered(lambda m: m.suite_origin == "erp")
        if ours and Sync._on():
            Sync._later("account.move", ours.ids)
        return done


class ResConfig(models.AbstractModel):
    _inherit = "suite.sync"

    @api.model
    def _status(self):
        """For the Management switch and tests: what's shared and what's waiting."""
        if not self._company():
            raise UserError(self.env._("Nothing is shared: the field-service app is in another database."))
        self.env.cr.execute("SELECT count(*) FILTER (WHERE error IS NULL), count(*) FILTER (WHERE error IS NOT NULL) FROM suite.changes")
        waiting, problems = self.env.cr.fetchone()
        return {"shared": self.env["suite.link"].search_count([]), "waiting": waiting, "problems": problems}
