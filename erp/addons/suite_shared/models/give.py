"""What's saved here, written in the field-service app. Each _give_<model> gets one record."""

from datetime import timedelta, timezone

from odoo import api, fields, models
from odoo.exceptions import UserError
from odoo.tools import html2plaintext

from .take import UNITS

UNIT_WORDS = {"uom.product_uom_hour": "hr", "uom.product_uom_day": "deň", "uom.product_uom_meter": "m", "uom.uom_square_meter": "m²", "uom.product_uom_cubic_meter": "m³", "uom.product_uom_km": "km",
              "uom.product_uom_kgm": "kg", "uom.product_uom_ton": "t", "uom.product_uom_litre": "l", "uom.product_uom_unit": "ks"}


def aware(at):
    return at.replace(tzinfo=timezone.utc) if at else None


class SuiteGive(models.AbstractModel):
    _inherit = "suite.sync"

    @api.model
    def _give_order(self):
        return ["hr.employee", "stock.location", "res.partner", "product.template", "crm.lead", "sale.order", "project.project", "project.task", "purchase.order", "stock.move", "account.move",
                "account.partial.reconcile", "hr.attendance"]

    @api.model
    def _to_share_first(self):
        """What this ERP already has that the field-service app hasn't."""
        def fresh(model, domain):
            linked = self.env["suite.link"].search([("model", "=", model)]).mapped("res_id")
            return self.env[model].search([*domain, ("id", "not in", linked)], order="id")
        orders = fresh("sale.order", [("state", "!=", "cancel")])
        leads = fresh("crm.lead", [])
        projects = fresh("project.project", [("partner_id", "!=", False)])
        invoices = fresh("account.move", [("move_type", "=", "out_invoice"), ("state", "=", "posted"), ("suite_invoice_id", "=", False)])
        customers = (orders.partner_id | leads.partner_id | projects.partner_id | invoices.partner_id).commercial_partner_id
        parts = self._own_products()
        return {
            "res.partner": fresh("res.partner", ["|", ("customer_rank", ">", 0), ("supplier_rank", ">", 0)]) | customers.filtered(lambda p: not self.env["suite.link"]._key("clients", p)),
            "product.template": fresh("product.template", []).filtered(lambda t: self._shared_product(t) and t not in parts),
            "crm.lead": leads, "sale.order": orders, "project.project": projects, "project.task": projects.task_ids, "purchase.order": fresh("purchase.order", [("state", "!=", "cancel")]), "account.move": invoices,
            "stock.move": self.env["stock.move"],
        }

    @api.model
    def _own_products(self):
        Param = self.env["ir.config_parameter"].sudo()
        return self.env["product.product"].browse([int(Param.get_param(p) or 0) for p in ("suite.work_product", "suite.discount_product")]).exists().product_tmpl_id

    @api.model
    def _shared_product(self, template):
        """Not the ones the ERP brings for its own use (tips, gift cards, expenses)."""
        return not template.get_external_id().get(template.id) and not template.product_variant_ids.filtered(lambda p: p.get_external_id().get(p.id)) and template not in self._own_products()

    # -- people and places ---------------------------------------------------------------------------------------------

    def _give_res_partner(self, p):
        Link = self.env["suite.link"]
        if p.parent_id and p.type != "invoice" and not (p.is_company and p.type == "contact"):
            owner = Link._key("clients", p.commercial_partner_id)
            if not owner and p.commercial_partner_id.customer_rank:
                self._give_res_partner(p.commercial_partner_id)
                owner = Link._key("clients", p.commercial_partner_id)
            if not owner:
                return
            if p.type == "contact":
                if p.active:
                    self._put("client_contacts", p, {"name": p.name, "email": p.email or None, "phone": p.phone or None, "role": p.function or None}, {"client_id": owner})
            elif p.street or p.city:
                self._put("properties", p, {"label": p.name or None, "line1": p.street or p.city, "line2": p.street2 or None, "city": p.city or None, "postal_code": p.zip or None}, {"client_id": owner, "country": p.country_id.code or self.env.company.country_id.code})
            return
        supplier = Link._key("suppliers", p)
        if supplier or p.supplier_rank > 0:
            self._put("suppliers", p, {"name": (p.name or p.email or "?")[:120], "email": p.email or None, "phone": (p.phone or "")[:40] or None, "account_number": (p.ref or "")[:60] or None,
                                       "notes": html2plaintext(p.comment or "").strip()[:2000] or None, "active": p.active})
        if Link._key("clients", p) or p.customer_rank > 0 or not (supplier or p.supplier_rank):
            self._give_client(p)

    def _give_client(self, p):
        Link = self.env["suite.link"]
        key = Link._key("clients", p)
        if not key and (p.user_ids or p.employee_ids or p == self.env.company.partner_id or not p.active):
            return None
        name = (p.name or p.email or "?")[:200]
        values = {"display_name": name, "email": p.email or None, "phone": p.phone or None, "notes": html2plaintext(p.comment or "").strip() or None}
        numbers = {"ico": p.company_registry or "", "ic_dph": p.vat or "", "dic": ("l10n_sk_dic" in p._fields and p.l10n_sk_dic) or ""}
        address = {"line1": p.street or None, "city": p.city or None, "postal_code": p.zip or None}
        if key:
            row = self._row("clients", key)
            if not row:
                return None
            if row["company_name"] == row["display_name"]:
                values["company_name"] = name
            if not p.active:
                values["status"] = "archived"
            elif row["status"] == "archived":
                values["status"] = "active"
            old = row["tax_ids"] or {}
            # A number that isn't right was left out when it was taken: it stays as it is there.
            ids = {**old, **{k: v for k, v in numbers.items() if v}}
            if ids != old:
                values["tax_ids"] = ids
            here = self._client_address(row)
            if any((here.get(k) or None) != v for k, v in address.items()):
                values["billing_address"] = {**(row["billing_address"] or {}), **address}
            return self._put("clients", p, values)
        busy = p.sale_order_count if "sale_order_count" in p._fields else 0
        key = self._put("clients", p, {**values, "company_name": name if p.is_company else None, "status": "active" if busy else "lead", "billing_address": {k: v for k, v in address.items() if v}, "tax_ids": {k: v for k, v in numbers.items() if v}})
        p.with_context(suite_taking=True).suite_client_id = key
        if p.street:
            self._fsm("INSERT INTO public.properties (company_id, client_id, line1, line2, city, postal_code, country) VALUES (%s, %s, %s, %s, %s, %s, %s)", self._company(), key, p.street, p.street2 or None, p.city or None, p.zip or None, p.country_id.code or self.env.company.country_id.code)
        for child in p.child_ids:
            self._give_res_partner(child)
        return key

    @api.model
    def _client_key(self, partner):
        """The customer there for a partner here, made if it isn't there."""
        whole = partner.commercial_partner_id
        key = self.env["suite.link"]._key("clients", whole) or (whole and self._give_client(whole))
        if not key:
            raise UserError(self.env._("Pick a customer first."))
        return key

    def _give_hr_employee(self, e):
        key = self.env["suite.link"]._key("memberships", e)
        if not key:
            return  # someone new signs in there first: Team there invites them
        who = self._fsm("SELECT full_name, email, phone FROM public.profiles WHERE user_id = %s", key)[0]
        if (e.name or "") != who["full_name"] or (e.mobile_phone or None) != (who["phone"] or None):
            self._fsm("UPDATE public.profiles SET full_name = %s, phone = %s WHERE user_id = %s", e.name or who["full_name"], e.mobile_phone or None, key)
        row = self._row("memberships", key)
        if row and e.hourly_cost and not self._same(row["labor_rate"], e.hourly_cost):
            self._fsm("UPDATE public.memberships SET labor_rate = %s WHERE user_id = %s AND company_id = %s", e.hourly_cost, key, self._company())

    # -- price list ----------------------------------------------------------------------------------------------------

    def _give_product_template(self, t):
        Link = self.env["suite.link"]
        key = Link._key("services", t)
        if not key and (not t.active or not self._shared_product(t)):
            return None
        row = self._row("services", key) if key else None
        name = t.with_context(lang=self.env.user.lang).name or t.name
        values = {"name": name, "description": t.description_sale or None, "unit_price": round(t.list_price, 2), "taxable": bool(t.taxes_id), "active": bool(t.active and t.sale_ok), "barcode": t.barcode or None}
        cost = round(t.standard_price, 2)
        if cost or (row and row["unit_cost"]):
            values["unit_cost"] = cost or None
        if not row or (row["category"] or None) != (t.categ_id.name or None):
            generic = t.categ_id in (self.env.ref("product.product_category_goods", raise_if_not_found=False), self.env.ref("product.product_category_all", raise_if_not_found=False)) or not t.categ_id
            if not generic:
                values["category"] = t.categ_id.name
        if not row or self._uom(row["unit"]) != t.uom_id:
            ref = next((r for r in UNITS | {"uom.product_uom_unit": ()} if self.env.ref(r, raise_if_not_found=False) == t.uom_id), None)
            values["unit"] = UNIT_WORDS.get(ref) or t.uom_id.name[:20]
        return self._put("services", t, values)

    @api.model
    def _service_key(self, product):
        t = product.product_tmpl_id
        return (self.env["suite.link"]._key("services", t) or self._give_product_template(t)) if t and t not in self._own_products() else None

    # -- requests, quotes and jobs --------------------------------------------------------------------------------------

    def _give_crm_lead(self, lead):
        Link = self.env["suite.link"]
        key = Link._key("requests", lead)
        if not key and (not lead.active or lead.stage_id.is_won):
            return
        if not lead.partner_id:
            name = lead.partner_name or lead.contact_name or lead.email_from or lead.name
            lead.partner_id = self.env["res.partner"].create({"name": name, "is_company": bool(lead.partner_name), "email": lead.email_from, "phone": lead.phone, "street": lead.street, "city": lead.city, "zip": lead.zip, "country_id": lead.country_id.id, "customer_rank": 1})
        status = self._lead_status(lead)
        values = {"client_id": self._client_key(lead.partner_id), "title": lead.name, "details": html2plaintext(lead.description or "").strip() or None}
        row = self._row("requests", key) if key else None
        if not row or {"assessment_scheduled": "assessment_complete"}.get(row["status"], row["status"]) != status:
            values["status"] = status
        key = self._put("requests", lead, values)
        self._numbered(lead, "requests", key)

    @api.model
    def _numbered(self, record, table, key):
        if key and not record.suite_number:
            record.with_context(suite_taking=True).suite_number = f"#{self._row(table, key)['number']}"

    @api.model
    def _one_rate(self, lines):
        """The one tax rate the lines have: an invoice or a quote there holds one."""
        rates = set()
        for line in lines:
            taxes = line.tax_ids.flatten_taxes_hierarchy()
            if len(taxes) > 1 or taxes.filtered(lambda t: t.amount_type != "percent"):
                raise UserError(self.env._("A line has several taxes: field service has one tax rate for the whole document."))
            if taxes.amount:
                rates.add(taxes.amount)
        if len(rates) > 1:
            raise UserError(self.env._("It has several tax rates: field service has one for the whole document."))
        return rates.pop() / 100 if rates else 0

    @staticmethod
    def _line_values(line, quantity, uom):
        """A line whose total there comes to the same cent."""
        name, _nl, rest = (line.name or line.product_id.display_name or "-").partition("\n")
        price = line.price_subtotal / quantity if quantity else line.price_unit
        if abs(price - line.price_unit) < 1e-6:
            price = line.price_unit
        if abs(round(round(price, 2) * round(quantity, 3), 2) - line.price_subtotal) >= 0.005:
            name, quantity, price, uom = f"{name} ({quantity:g} {uom})", 1, line.price_subtotal, None
        return {"name": name, "description": rest.strip() or None, "quantity": round(quantity, 3), "unit_price": round(price, 2), "taxable": bool(line.tax_ids.filtered("amount"))}, uom

    def _give_sale_order(self, order):
        Link = self.env["suite.link"]
        key = Link._key("quotes", order)
        lines = order.order_line.filtered(lambda l: not l.display_type and not l.is_downpayment)
        if not key and (order.state == "cancel" or not lines):
            return
        if order.currency_id != order.company_id.currency_id:
            raise UserError(self.env._("It's in another currency: field service has one."))
        rate = self._one_rate(lines)
        off = self._discount_product()
        site = Link._key("properties", order.partner_shipping_id)
        row = self._row("quotes", key) if key else None
        if key and not row:
            return
        values = {"client_id": self._client_key(order.partner_id), "title": order.client_order_ref or (row and row["title"]) or (lines[:1].name or order.name).split("\n")[0][:200], "valid_until": order.validity_date or None, "discount_amount": round(-sum(l.price_subtotal for l in lines if l.product_id == off), 2)}
        if rate or not row:
            values["tax_rate"] = round(rate, 6)
        if site:
            values["property_id"] = site
        status = {"draft": "draft", "sent": "sent", "sale": "approved", "cancel": "lost"}[order.state]
        same = {"converted": "approved", "changes_requested": "sent", "archived": "lost"}
        if not row or same.get(row["status"], row["status"]) != status:
            if status == "approved":
                values["approved_at"] = aware(order.date_order)
            if status in ("sent", "approved") and not (row and row["sent_at"]):
                values["sent_at"] = aware(fields.Datetime.now())
            later = {"status": status, **{k: values.pop(k) for k in ("approved_at", "sent_at") if k in values}}
        else:
            later = {}
        key = self._put("quotes", order, values, {"status": "draft"})
        keep = []
        for n, line in enumerate(lines.filtered(lambda l: l.product_id != off and l.product_uom_qty)):
            new, uom = self._line_values(line, line.product_uom_qty, line.product_uom_id.name)
            old = Link._key("quote_line_items", line)
            extra = {"quote_id": key, "service_id": self._service_key(line.product_id), "unit": self._unit_word(line, uom), "sort": n}
            keep.append(self._put("quote_line_items", line, new, extra) or old)
        self._fsm("DELETE FROM public.quote_line_items WHERE quote_id = %s AND selected AND NOT (id = ANY(%s::uuid[]))", key, keep)
        if later:
            self._fsm("UPDATE public.quotes SET " + ", ".join(f"{k} = %s" for k in later) + " WHERE id = %s", *later.values(), key)
        self._numbered(order, "quotes", key)
        there = self._row("quotes", key)
        if order.currency_id.compare_amounts(float(there["total"]), order.amount_total):
            raise UserError(self.env._("It would come to %(there)s in field service, and it's %(here)s here.", there=there["total"], here=order.amount_total))

    @api.model
    def _unit_word(self, line, uom):
        if uom is None:
            return "ks"
        ref = next((r for r in UNIT_WORDS if self.env.ref(r, raise_if_not_found=False) == line.product_uom_id), None)
        return UNIT_WORDS.get(ref) or (uom or "ks")[:20]

    def _give_project_project(self, project):
        Link = self.env["suite.link"]
        key = Link._key("jobs", project)
        if not project.partner_id:
            if key:
                raise UserError(self.env._("Its job in field service has a customer, so pick one here too."))
            return
        if not key and (not project.active or project.is_template):
            return
        row = self._row("jobs", key) if key else None
        values = {"title": project.name, "client_id": self._client_key(project.partner_id)}
        done = project.last_update_status == "done"
        if not project.active:
            values["status"] = "archived"
        elif done and not (row and row["status"] in ("completed", "archived")):
            values["status"] = "completed"
        elif not done and row and row["status"] in ("completed", "archived"):
            values["status"] = "active"
        if not row or (row["starts_on"] and project.date_start) or (project.date_start and not self._fsm("SELECT 1 FROM public.visits WHERE job_id = %s LIMIT 1", key)):
            values.update(starts_on=project.date_start or None, ends_on=project.date or None)
        new = {}
        if not row:
            quote = Link._key("quotes", project.reinvoiced_sale_order_id or project.sale_order_id)
            if quote and not self._fsm("SELECT 1 FROM public.jobs WHERE quote_id = %s LIMIT 1", quote):
                new["quote_id"] = quote
            place = self._fsm("SELECT id FROM public.properties WHERE client_id = %s ORDER BY created_at LIMIT 1", values["client_id"])
            if place:
                new["property_id"] = place[0]["id"]
        key = self._put("jobs", project, values, new)
        self._numbered(project, "jobs", key)
        if not row:
            for task in project.task_ids:
                self._give_project_task(task)

    def _give_project_task(self, task):
        Link = self.env["suite.link"]
        job = Link._key("jobs", task.project_id)
        key = Link._key("visits", task)
        if not job or task.parent_id:
            return
        row = self._row("visits", key) if key else None
        values = {"title": task.name}
        if task.date_deadline:
            start = aware(task.date_deadline)
            whole_day = row and row["scheduled_on"] and not row["starts_at"] and fields.Datetime.to_datetime(row["scheduled_on"]).replace(hour=7) == task.date_deadline
            if not whole_day:
                values.update(starts_at=start, ends_at=start + timedelta(hours=task.allocated_hours or 1))
        elif row and row["starts_at"]:
            values.update(starts_at=None, ends_at=None, scheduled_on=None, status="unscheduled")
        state = {"1_done": "completed", "1_canceled": "cancelled"}.get(task.state)
        if state:
            if not row or row["status"] != state:
                values["status"] = state
                if state == "completed" and not task.date_deadline and not (row and row["scheduled_on"]):
                    values["scheduled_on"] = fields.Date.context_today(self)
        elif not row or row["status"] in ("completed", "cancelled", "unscheduled"):
            values["status"] = "scheduled" if task.date_deadline or (row and row["scheduled_on"]) else "unscheduled"
        self._put("visits", task, values, {"job_id": job, "kind": "job", "property_id": self._row("jobs", job)["property_id"]})

    # -- money ---------------------------------------------------------------------------------------------------------

    def _give_account_move(self, move):
        Link = self.env["suite.link"]
        if move.move_type == "out_invoice":
            key = Link._key("invoices", move)
            if move.state == "posted" and move.suite_origin != "fsm":
                self._give_invoice(move)
            elif move.state == "cancel" and key and self._row("invoices", key)["status"] != "void":
                self._fsm("UPDATE public.invoices SET status = 'void' WHERE id = %s", key)
        elif move.move_type in ("in_invoice", "in_refund") and move.journal_id.type == "purchase":
            self._give_bill(move)

    def _give_invoice(self, move, number=None):
        """An invoice made here, in the one series of numbers both apps have. Gives back its number."""
        Link = self.env["suite.link"]
        key = Link._key("invoices", move)
        if move.currency_id != move.company_id.currency_id:
            raise UserError(self.env._("It's in another currency: field service has one."))
        lines = move.invoice_line_ids.filtered(lambda l: l.display_type == "product")
        if not lines:
            raise UserError(self.env._("It has no lines."))
        rate = self._one_rate(lines)
        reverse = any("69/12 f" in t.with_context(lang="en_US").name for t in lines.tax_ids)
        issued = move.invoice_date or fields.Date.context_today(self)
        due = max(move.line_ids.filtered("date_maturity").mapped("date_maturity") or [move.invoice_date_due or issued])
        values = {"client_id": self._client_key(move.partner_id), "issued_on": issued, "due_on": max(due, issued), "supplied_on": ("taxable_supply_date" in move._fields and move.taxable_supply_date) or issued, "subject": (move.ref or move.invoice_origin or "")[:200] or None, "tax_rate": round(rate, 6), "reverse_charge": reverse}
        self._fsm("SELECT set_config('crewtavo.invoice_edit', 'on', true)")
        fresh = not key
        key = self._put("invoices", move, values, {"status": "draft", **({"number": number} if number else {})})
        if not key:
            return None
        if not fresh:
            self._fsm("DELETE FROM public.invoice_line_items WHERE invoice_id = %s", key)
        for n, line in enumerate(lines):
            new, uom = self._line_values(line, line.quantity, line.product_uom_id.name or "ks")
            if reverse:
                new["taxable"] = True
            self._put("invoice_line_items", None, new, {"invoice_id": key, "service_id": self._service_key(line.product_id) if line.product_id else None, "unit": self._unit_word(line, uom), "sort": n})
        self._fsm("UPDATE public.invoices SET status = 'sent' WHERE id = %s AND status = 'draft'", key)
        self._fsm("SELECT set_config('crewtavo.invoice_edit', '', true)")
        row = self._row("invoices", key)
        if move.currency_id.compare_amounts(float(row["total"]), move.amount_total):
            raise UserError(self.env._("It would come to %(there)s in field service, and it's %(here)s here.", there=row["total"], here=move.amount_total))
        orders = lines.sale_line_ids.order_id
        if fresh and len(orders) == 1:
            job = self._fsm("SELECT id FROM public.jobs WHERE quote_id = %s", Link._key("quotes", orders)) if Link._key("quotes", orders) else []
            if len(job) == 1:
                self._fsm("UPDATE public.invoices SET job_id = %s WHERE id = %s", job[0]["id"], key)
        move.with_context(suite_taking=True).write({"suite_invoice_id": key, "suite_origin": "erp", "suite_number": f"#{row['number']}"})
        return row["number"]

    def _give_bill(self, move):
        Link = self.env["suite.link"]
        key = Link._key("expenses", move)
        if move.suite_origin == "fsm" and move.state != "posted":
            return
        if move.state != "posted":
            if key and move.state == "cancel":
                self._give_removed("expenses", key)
            return
        if move.currency_id != move.company_id.currency_id:
            raise UserError(self.env._("It's in another currency: field service has one."))
        sign = -1 if move.move_type == "in_refund" else 1
        lines = move.invoice_line_ids.filtered(lambda l: l.display_type == "product")
        orders = lines.purchase_line_id.order_id
        values = {"vendor": move.partner_id.name or None, "amount": sign * move.amount_total, "tax_amount": move.amount_tax if sign > 0 else None, "incurred_on": move.invoice_date or move.date, "invoice_number": (move.ref or "")[:60] or None}
        accounts = {int(a) for l in lines for key_ in (l.analytic_distribution or {}) for a in key_.split(",")}
        project = self.env["project.project"].search([("account_id", "in", list(accounts))]) if accounts else self.env["project.project"]
        job = Link._key("jobs", project) if len(project) == 1 else None
        if job:
            values["job_id"] = job
        new = {"description": ", ".join(dict.fromkeys((l.name or l.product_id.name or "").split("\n")[0] for l in lines))[:500] or None}
        if len(orders) == 1 and Link._key("purchase_orders", orders):
            new["purchase_order_id"] = Link._key("purchase_orders", orders)
        self._put("expenses", move, values, new)
        if move.suite_origin != "fsm":
            move.with_context(suite_taking=True).suite_origin = "erp"

    def _give_account_partial_reconcile(self, partial):
        """Money that came in for an invoice both have: a payment, a bank line, or a credit note."""
        Link = self.env["suite.link"]
        for line, other in ((partial.debit_move_id, partial.credit_move_id), (partial.credit_move_id, partial.debit_move_id)):
            invoice = Link._key("invoices", line.move_id)
            if not invoice or line.move_id.move_type != "out_invoice" or line.account_id.account_type != "asset_receivable" or other.move_id == partial.exchange_move_id:
                continue
            paid = other.move_id.origin_payment_id or other.payment_id
            if paid and Link._key("payments", paid):
                continue
            self._put("payments", partial, {"amount": round(partial.amount, 2)}, {
                "invoice_id": invoice, "client_id": self._row("invoices", invoice)["client_id"], "received_at": aware(fields.Datetime.to_datetime(other.date).replace(hour=11)),
                "method": "cash" if other.journal_id.type == "cash" else "ach" if other.journal_id.type == "bank" else "other", "notes": other.move_id.name or None})

    # -- buying, stock and hours ----------------------------------------------------------------------------------------

    def _give_purchase_order(self, order):
        Link = self.env["suite.link"]
        key = Link._key("purchase_orders", order)
        lines = order.order_line.filtered(lambda l: not l.display_type and l.product_id and l.product_qty > 0)
        if not key and (order.state == "cancel" or not lines):
            return
        supplier = Link._key("suppliers", order.partner_id.commercial_partner_id)
        if not supplier:
            p = order.partner_id.commercial_partner_id
            supplier = self._put("suppliers", p, {"name": (p.name or "?")[:120], "email": p.email or None, "phone": (p.phone or "")[:40] or None})
        row = self._row("purchase_orders", key) if key else None
        if key and not row:
            return
        values = {"supplier_id": supplier, "expected_on": order.date_planned.date() if order.date_planned else None}
        key = self._put("purchase_orders", order, values, {"status": "draft"})
        keep = []
        for n, line in enumerate(lines):
            service = self._service_key(line.product_id) or self._put("services", None, {"name": line.name[:200], "active": False})
            name = (line.name or line.product_id.name).split("\n")[0][:200]
            keep.append(self._put("purchase_order_lines", line, {"quantity": round(line.product_qty, 3), "unit_cost": round(line.price_unit, 2)}, {"order_id": key, "service_id": service, "name": name, "unit": self._unit_word(line, line.product_uom_id.name), "sort": n}))
        self._fsm("DELETE FROM public.purchase_order_lines l WHERE order_id = %s AND NOT (id = ANY(%s::uuid[])) AND NOT EXISTS (SELECT 1 FROM public.stock_moves m WHERE m.po_line_id = l.id)", key, [k for k in keep if k])
        status = {"purchase": "sent", "cancel": "cancelled"}.get(order.state, "draft")
        now = self._row("purchase_orders", key)["status"]
        if {"partial": "sent", "received": "sent"}.get(now, now) != status:
            self._fsm("UPDATE public.purchase_orders SET status = %s WHERE id = %s", status, key)
        self._numbered(order, "purchase_orders", key)

    def _give_stock_location(self, place):
        key = self.env["suite.link"]._key("stock_locations", place)
        if key:
            self._put("stock_locations", place, {"name": place.name[:120], "active": place.active} if place != self._stock_root() else {"active": True})

    @api.model
    def _place_key(self, location):
        """The place there that holds what's in a location here: itself, the nearest one above it, or the warehouse."""
        Link = self.env["suite.link"]
        if location.usage != "internal":
            return None
        at = location
        while at:
            key = Link._key("stock_locations", at)
            if key:
                return key
            at = at.location_id
        root = self._stock_root()
        return Link._key("stock_locations", root) or self._put("stock_locations", root, {"name": self.env._("Warehouse")})

    def _give_stock_move(self, move):
        if move.state != "done" or not move.product_id.is_storable or self.env["suite.link"]._key("stock_moves", move) or not move.quantity:
            return
        service = self._service_key(move.product_id)
        source, target = self._place_key(move.location_id), self._place_key(move.location_dest_id)
        if not service or source == target:
            return
        quantity = move.product_uom._compute_quantity(move.quantity, move.product_id.uom_id)
        new = {"service_id": service, "quantity": round(quantity, 3), "from_location_id": source, "to_location_id": target, "kind": "moved" if source and target else "received" if target else "removed",
               "note": (move.reference or move.origin or "")[:500] or None, "moved_at": aware(move.date)}
        line = self.env["suite.link"]._key("purchase_order_lines", move.purchase_line_id) if move.purchase_line_id and new["kind"] == "received" else None
        self._put("stock_moves", move, new, {"po_line_id": line} if line else {})
        if line:
            order = self._row("purchase_order_lines", line)["order_id"]
            self._fsm("SELECT suite.received(%s)", order)

    @api.model
    def _give_opening_stock(self):
        """What's on the shelves as the two come together."""
        self = self._worker_env(suite_taking=True)["suite.sync"]
        for quant in self.env["stock.quant"].search([("location_id.usage", "=", "internal"), ("quantity", ">", 0), ("company_id", "=", self.env.company.id)]):
            service = self._service_key(quant.product_id)
            place = service and self._place_key(quant.location_id)
            if place:
                self._put("stock_moves", None, {"service_id": service, "quantity": round(quant.quantity, 3), "kind": "received", "to_location_id": place, "note": self.env._("In stock in the ERP")})

    def _give_hr_attendance(self, a):
        Link = self.env["suite.link"]
        who = Link._key("memberships", a.employee_id)
        if who:
            self._put("time_entries", a, {"user_id": who, "started_at": aware(a.check_in), "ended_at": aware(a.check_out) if a.check_out else None}, {"category": "other"})

    # -- removed here ----------------------------------------------------------------------------------------------------

    @api.model
    def _give_removed(self, table, key):
        """Nothing that holds other records is deleted there: it's put away, and stays readable."""
        row = self._row(table, key)
        self.env["suite.link"]._part(table, key)
        if not row:
            return
        away = {"clients": ("status", "archived"), "services": ("active", False), "suppliers": ("active", False), "stock_locations": ("active", False), "requests": ("status", "archived"), "quotes": ("status", "archived"), "jobs": ("status", "archived"), "purchase_orders": ("status", "cancelled")}
        if table in away:
            column, value = away[table]
            self._fsm(f"UPDATE public.{table} SET {column} = %s WHERE id = %s", value, key)
        elif table in ("client_contacts", "time_entries", "visits", "expenses") or (table == "payments" and not row["processor"]):
            self._fsm(f"DELETE FROM public.{table} WHERE id = %s", key)
        elif table == "properties" and not self._fsm("SELECT 1 FROM public.jobs WHERE property_id = %s UNION ALL SELECT 1 FROM public.quotes WHERE property_id = %s LIMIT 1", key, key):
            self._fsm("DELETE FROM public.properties WHERE id = %s", key)
