"""What the field-service app saves, written here. Each _take_<table> gets that table's row."""

from datetime import timezone

from odoo import Command, api, fields, models
from odoo.tools import html2plaintext, plaintext2html

# Units as people type them there, and the ones here.
UNITS = {
    "uom.product_uom_hour": ("hr", "h", "hod", "hour", "hours"), "uom.product_uom_day": ("day", "days", "deň", "den", "dni"), "uom.product_uom_meter": ("m", "bm", "mb", "lm"),
    "uom.uom_square_meter": ("m²", "m2", "sqm"), "uom.product_uom_cubic_meter": ("m³", "m3", "cbm"), "uom.product_uom_km": ("km",), "uom.product_uom_kgm": ("kg",), "uom.product_uom_ton": ("t", "ton"),
    "uom.product_uom_litre": ("l", "liter", "litre"), "uom.product_uom_mile": ("mi", "mile"), "uom.product_uom_foot": ("ft",), "uom.uom_square_foot": ("sqft", "ft²", "sq ft"), "uom.product_uom_yard": ("yd",),
}
STAGES = {"new": 0, "assessment_scheduled": 1, "assessment_complete": 1, "quoted": 2, "converted": 3}


def naive(at):
    return at.astimezone(timezone.utc).replace(tzinfo=None) if at else False


class SuiteTake(models.AbstractModel):
    _inherit = "suite.sync"

    # -- helpers -------------------------------------------------------------------------------------------------------

    @api.model
    def _write(self, record, values):
        """Only what's different, so nothing is recalculated or logged for a save that changed nothing here."""
        def now(k):
            v = record[k]
            return v.id if record._fields[k].type == "many2one" else v
        changed = {k: v for k, v in values.items() if k in record._fields and not self._same(now(k) or None, v or None)}
        if changed:
            record.write(changed)
        return record

    @api.model
    def _uom(self, unit):
        u = (unit or "").strip().lower()
        for ref, names in UNITS.items():
            if u in names:
                found = self.env.ref(ref, raise_if_not_found=False)
                if found:
                    return found
        return self.env.ref("uom.product_uom_unit")

    @api.model
    def _own_product(self, param, name):
        """A product for lines that aren't on the price list. It's never shared itself."""
        Param = self.env["ir.config_parameter"].sudo()
        product = self.env["product.product"].browse(int(Param.get_param(param) or 0)).exists()
        if not product:
            product = self.env["product.product"].create({"name": name, "type": "service", "sale_ok": True, "purchase_ok": True, "list_price": 0, "taxes_id": [Command.clear()], "supplier_taxes_id": [Command.clear()]})
            Param.set_param(param, product.id)
        return product

    def _work_product(self):
        return self._own_product("suite.work_product", "Work")

    def _discount_product(self):
        return self._own_product("suite.discount_product", "Discount")

    @api.model
    def _tax(self, rate, reverse=False):
        return self.env["account.move"]._suite_tax(round(float(rate) * 100, 4), reverse) or self.env["account.tax"]

    @staticmethod
    def _text(name, description):
        return name + ("\n" + description if description else "")

    # -- people and places ---------------------------------------------------------------------------------------------

    @api.model
    def _client_address(self, row):
        billing = row["billing_address"] or {}
        if billing.get("line1"):
            return {"line1": billing.get("line1"), "city": billing.get("city"), "postal_code": billing.get("postal_code")}
        first = self._fsm("SELECT line1, city, postal_code FROM public.properties WHERE client_id = %s ORDER BY created_at, id LIMIT 1", row["id"])
        return first[0] if first else {"line1": None, "city": None, "postal_code": None}

    def _take_clients(self, row):
        Partner = self.env["res.partner"].with_context(active_test=False)
        Link = self.env["suite.link"]
        ids = row["tax_ids"] or {}
        partner = Link._record("clients", row["id"], "res.partner")
        if not partner:
            # Someone both apps already had.
            free = [("parent_id", "=", False), ("suite_client_id", "=", False), ("user_ids", "=", False), ("employee_ids", "=", False), ("id", "!=", self.env.company.partner_id.id)]
            partner = (ids.get("ico") and Partner.search([*free, ("company_registry", "=", ids["ico"])], limit=1)) or Partner.search([*free, ("name", "=ilike", row["display_name"].replace("%", r"\%").replace("_", r"\_")), ("active", "=", True)], limit=1)
            if partner:
                partner.suite_client_id = row["id"]
                partner.customer_rank = max(partner.customer_rank, 1)
        at = self._client_address(row)
        Partner._suite_take_clients([{
            "id": row["id"], "name": row["display_name"], "company": bool(row["company_name"] or ids.get("ico")), "email": row["email"], "phone": row["phone"], "street1": at["line1"], "city": at["city"],
            "zip": at["postal_code"], "country": self.env.company.country_id.code, "registry": ids.get("ico"), "vat": ids.get("ic_dph"), "dic": ids.get("dic"),
        }])
        partner = Partner.search([("suite_client_id", "=", row["id"])], limit=1)
        Link._join("clients", row["id"], partner)
        self._write(partner, {"active": row["status"] != "archived"})
        if (row["notes"] or "").strip() != html2plaintext(partner.comment or "").strip():
            partner.comment = plaintext2html(row["notes"]) if row["notes"] else False

    def _take_properties(self, row):
        client = self._need("clients", row["client_id"], "res.partner")
        Link = self.env["suite.link"]
        site = Link._record("properties", row["id"], "res.partner")
        whole = (row["line1"], row["city"], row["postal_code"])
        if not site and tuple(x or None for x in (client.street, client.city, client.zip)) == tuple(x or None for x in whole):
            return  # the customer's own address
        values = {"parent_id": client.id, "type": "delivery", "name": row["label"] or row["line1"], "street": row["line1"], "street2": row["line2"], "city": row["city"], "zip": row["postal_code"],
                  "partner_latitude": row["lat"] or 0, "partner_longitude": row["lng"] or 0}
        if site:
            self._write(site, values)
        else:
            Link._join("properties", row["id"], self.env["res.partner"].create({k: v for k, v in values.items() if k in self.env["res.partner"]._fields} | {"country_id": client.country_id.id}))
            self._client_again(row["client_id"])

    def _client_again(self, key):
        """A customer without a billing address has the first place's."""
        row = self._row("clients", key)
        if row and not (row["billing_address"] or {}).get("line1"):
            self._take_clients(row)

    def _take_client_contacts(self, row):
        client = self._need("clients", row["client_id"], "res.partner")
        Link = self.env["suite.link"]
        person = Link._record("client_contacts", row["id"], "res.partner")
        values = {"parent_id": client.id, "type": "contact", "name": row["name"], "email": row["email"], "phone": row["phone"], "function": row["role"]}
        if person:
            self._write(person, values)
        else:
            Link._join("client_contacts", row["id"], self.env["res.partner"].create(values))

    def _take_suppliers(self, row):
        Partner = self.env["res.partner"].with_context(active_test=False)
        Link = self.env["suite.link"]
        partner = Link._record("suppliers", row["id"], "res.partner")
        if not partner:
            linked = Link.search([("table_name", "=", "suppliers")]).mapped("res_id")
            partner = Partner.search([("supplier_rank", ">", 0), ("parent_id", "=", False), ("name", "=ilike", row["name"].replace("%", r"\%").replace("_", r"\_")), ("id", "not in", linked)], limit=1)
        values = {"name": row["name"], "email": row["email"], "phone": row["phone"], "ref": row["account_number"], "active": row["active"]}
        partner = self._write(partner, values) if partner else Partner.create({**values, "is_company": True, "supplier_rank": 1})
        Link._join("suppliers", row["id"], partner)
        if (row["notes"] or "").strip() != html2plaintext(partner.comment or "").strip():
            partner.comment = plaintext2html(row["notes"]) if row["notes"] else False

    def _take_memberships(self, row):
        who = self._fsm("SELECT full_name, email, phone FROM public.profiles WHERE user_id = %s", row["user_id"])
        if not who or row["subcontractor_id"]:
            return
        who = who[0]
        Link = self.env["suite.link"]
        Employee = self.env["hr.employee"].with_context(active_test=False)
        employee = Link._record("memberships", row["user_id"], "hr.employee")
        if not employee and who["email"]:
            linked = Link.search([("table_name", "=", "memberships")]).mapped("res_id")
            employee = Employee.search([("work_email", "=ilike", who["email"].replace("_", r"\_")), ("id", "not in", linked)], limit=1)
        values = {"name": who["full_name"] or who["email"], "work_email": who["email"], "active": row["active"]}
        if who["phone"]:
            values["mobile_phone"] = who["phone"]
        if row["labor_rate"] is not None:
            values["hourly_cost"] = row["labor_rate"]
        employee = self._write(employee, values) if employee else Employee.create(values)
        Link._join("memberships", row["user_id"], employee)

    # -- price list ----------------------------------------------------------------------------------------------------

    def _take_services(self, row):
        Link = self.env["suite.link"]
        product = Link._record("services", row["id"], "product.template")
        category = self.env["product.category"]
        if row["category"]:
            category = category.search([("name", "=", row["category"])], limit=1) or category.create({"name": row["category"]})
        uom = self._uom(row["unit"])
        values = {"description_sale": row["description"], "list_price": row["unit_price"], "sale_ok": row["active"], "barcode": row["barcode"]}
        if category:
            values["categ_id"] = category.id
        if row["unit_cost"] is not None:
            values["standard_price"] = row["unit_cost"]
        tax = self.env.company.account_sale_tax_id if row["taxable"] else self.env["account.tax"]
        if not product:
            time = uom in (self.env.ref("uom.product_uom_hour"), self.env.ref("uom.product_uom_day"), self.env.ref("uom.product_uom_km", raise_if_not_found=False)) or (row["unit"] or "").lower() in ("visit", "lump sum")
            product = self.env["product.template"].create({**values, "name": row["name"], "type": "service" if time else "consu", "uom_id": uom.id, "taxes_id": [Command.set(tax.ids)]})
        else:
            self._write(product, values)
            if bool(product.taxes_id) != row["taxable"]:
                product.taxes_id = [Command.set(tax.ids)]
            if product.uom_id != uom and not self.env["stock.move"].search_count([("product_id.product_tmpl_id", "=", product.id)], limit=1):
                product.uom_id = uom
        if product.name != row["name"]:
            product.name = row["name"]
        # The name is kept once per language here; it has one there.
        product.update_field_translations("name", {code: row["name"] for code, _name in self.env["res.lang"].get_installed()})
        Link._join("services", row["id"], product)

    @api.model
    def _product(self, service):
        return self._need("services", service, "product.template").product_variant_id or self._work_product()

    # -- requests, quotes and jobs --------------------------------------------------------------------------------------

    def _take_requests(self, row):
        Link = self.env["suite.link"]
        lead = Link._record("requests", row["id"], "crm.lead")
        client = self._need("clients", row["client_id"], "res.partner")
        values = {"name": row["title"], "partner_id": client.id, "active": row["status"] != "archived"}
        n = STAGES.get(row["status"])
        stages = self.env["crm.stage"].search([], order="sequence, id")
        if n is not None and stages:
            stage = stages.filtered("is_won")[:1] if n == 3 else stages.filtered(lambda s: not s.is_won)[min(n, len(stages.filtered(lambda s: not s.is_won)) - 1)]
            if not lead or self._lead_status(lead) != row["status"]:
                values["stage_id"] = stage.id
        lead = self._write(lead, values) if lead else lead.create({**values, "type": "opportunity", "email_from": client.email, "phone": client.phone})
        if (row["details"] or "").strip() != html2plaintext(lead.description or "").strip():
            lead.description = plaintext2html(row["details"]) if row["details"] else False
        self._write(lead, {"suite_number": f"#{row['number']}"})
        Link._join("requests", row["id"], lead)

    @api.model
    def _lead_status(self, lead):
        if not lead.active:
            return "archived"
        if lead.stage_id.is_won:
            return "converted"
        stages = self.env["crm.stage"].search([("is_won", "=", False)], order="sequence, id")
        return ["new", "assessment_complete", "quoted"][min(stages.ids.index(lead.stage_id.id) if lead.stage_id in stages else 0, 2)]

    @staticmethod
    def _discount_split(amount, lines):
        """The discount taken off taxed and untaxed work in proportion, as the app does it (packages/core/src/money.ts)."""
        base = sum(round(float(x["quantity"]) * float(x["unit_price"]), 2) for x in lines if x["unit_price"] > 0)
        taxed = sum(round(float(x["quantity"]) * float(x["unit_price"]), 2) for x in lines if x["unit_price"] > 0 and x["taxable"])
        on = round(float(amount) * taxed / base, 2) if base else 0
        return on, round(float(amount) - on, 2)

    def _take_quotes(self, row):
        if row["is_template"]:
            return
        Link = self.env["suite.link"]
        order = Link._record("quotes", row["id"], "sale.order")
        if row["status"] == "archived" and not order:
            return
        client = self._need("clients", row["client_id"], "res.partner")
        site = self._need("properties", row["property_id"], "res.partner")
        values = {"partner_id": client.id, "client_order_ref": row["title"], "validity_date": row["valid_until"] or False, "suite_number": f"#{row['number']}"}
        if site and site.active:
            values["partner_shipping_id"] = site.id
        if order:
            if order.state == "cancel":
                values = {"client_order_ref": row["title"]}
            self._write(order, values)
        else:
            order = order.create({**values, "date_order": naive(row["created_at"])})
        Link._join("quotes", row["id"], order)
        if order.state == "sale" and order.invoice_ids.filtered(lambda m: not m.suite_invoice_id):
            return  # invoiced from here: its lines stay
        if order.locked:
            order.action_unlock()
        if order.state != "cancel":
            self._take_quote_lines(row, order)
        # Where it stands. Its goods don't leave the stock by themselves: the job uses them, or someone delivers them here.
        quiet = order.with_context(skip_procurement=True, disable_cancel_warning=True)
        now, there = order.state, row["status"]
        if there in ("approved", "converted") and now != "sale":
            if now == "cancel":
                quiet.action_draft()
            quiet.action_confirm()
        elif there in ("lost", "archived") and now != "cancel":
            quiet.action_cancel()
        elif there in ("draft", "sent", "changes_requested") and now in ("cancel", "sale"):
            if now == "sale":
                quiet.action_cancel()
            quiet.action_draft()
        if there == "sent" and order.state == "draft":
            order.state = "sent"

    def _take_quote_lines(self, row, order):
        Link = self.env["suite.link"]
        Line = self.env["sale.order.line"].with_context(skip_procurement=True)
        lines = self._fsm("SELECT * FROM public.quote_line_items WHERE quote_id = %s AND selected ORDER BY sort, id", row["id"])
        tax = self._tax(row["tax_rate"]) if row["tax_rate"] else self.env["account.tax"]
        keep = Line
        for n, l in enumerate(lines):
            line = Link._record("quote_line_items", l["id"], "sale.order.line")
            product = self._product(l["service_id"])
            values = {"name": self._text(l["name"], l["description"]), "product_uom_qty": float(l["quantity"]), "price_unit": float(l["unit_price"]), "discount": 0, "sequence": 10 + n}
            taxes = tax if l["taxable"] else tax.browse()
            if line and line.order_id == order and (line.product_id == product or order.state == "sale"):
                self._write(line, values)
                if line.tax_ids != taxes:
                    line.tax_ids = [Command.set(taxes.ids)]
            else:
                if line and line.order_id == order:
                    line.unlink()
                line = Line.create({**values, "order_id": order.id, "product_id": product.id, "product_uom_id": product.uom_id.id, "tax_ids": [Command.set(taxes.ids)]})
                Link._join("quote_line_items", l["id"], line)
            keep |= line
        off = self._discount_product()
        for amount, taxes in zip(self._discount_split(min(float(row["discount_amount"]), float(row["subtotal"])), lines), (tax, tax.browse())):
            found = order.order_line.filtered(lambda x: x.product_id == off and x.tax_ids == taxes and x not in keep)[:1]
            if amount:
                if found:
                    self._write(found, {"price_unit": -amount})
                else:
                    found = Line.create({"order_id": order.id, "product_id": off.id, "name": self.env._("Discount"), "product_uom_qty": 1, "price_unit": -amount, "sequence": 900, "tax_ids": [Command.set(taxes.ids)]})
                keep |= found
        for gone in order.order_line - keep:
            if order.state == "sale":
                self._write(gone, {"product_uom_qty": 0})
            else:
                gone.unlink()

    def _take_jobs(self, row):
        Link = self.env["suite.link"]
        project = Link._record("jobs", row["id"], "project.project")
        client = self._need("clients", row["client_id"], "res.partner")
        done = row["status"] in ("completed", "archived")
        first = self._fsm("SELECT min(scheduled_on) AS a, max(scheduled_on) AS b FROM public.visits WHERE job_id = %s AND status <> 'cancelled'", row["id"])[0]
        start, end = row["starts_on"] or first["a"], row["ends_on"] or first["b"]
        values = {"name": row["title"], "partner_id": client.id, "allow_billable": True, "active": row["status"] != "archived", "suite_number": f"#{row['number']}"}
        if start and (not end or end >= start):
            values.update(date_start=start, date=end or start)
        if done != (project.last_update_status == "done"):
            values["last_update_status"] = "done" if done else "on_track"
        project = self._write(project, values) if project else project.create(values)
        Link._join("jobs", row["id"], project)
        order = self._need("quotes", row["quote_id"], "sale.order")
        if order and order.state == "sale" and project.reinvoiced_sale_order_id != order:
            project.reinvoiced_sale_order_id = order

    def _take_visits(self, row):
        if not row["job_id"]:
            return
        Link = self.env["suite.link"]
        project = self._need("jobs", row["job_id"], "project.project")
        if not project:
            return
        task = Link._record("visits", row["id"], "project.task")
        people = self._fsm("SELECT p.full_name FROM public.visit_assignees a JOIN public.profiles p USING (user_id) WHERE a.visit_id = %s ORDER BY 1", row["id"])
        at = naive(row["starts_at"]) or (fields.Datetime.to_datetime(row["scheduled_on"]).replace(hour=7) if row["scheduled_on"] else False)
        hours = (row["ends_at"] - row["starts_at"]).total_seconds() / 3600 if row["ends_at"] and row["starts_at"] else 0
        values = {"name": row["title"], "project_id": project.id, "partner_id": project.partner_id.id, "date_deadline": at, "allocated_hours": hours, "suite_crew": ", ".join(p["full_name"] for p in people) or False}
        state = {"completed": "1_done", "cancelled": "1_canceled"}.get(row["status"], "01_in_progress")
        if not task or (task.state in ("1_done", "1_canceled") or state != "01_in_progress") and task.state != state:
            values["state"] = state
        if task:
            self._write(task, values)
        else:
            stages = project.type_ids
            Link._join("visits", row["id"], task.create({**values, "stage_id": stages[:1].id, "user_ids": [Command.clear()]}))
            jobs = self._row("jobs", row["job_id"])
            if not project.date_start and jobs:
                self._take_jobs(jobs)

    # -- money ---------------------------------------------------------------------------------------------------------

    def _take_invoices(self, row):
        if row["status"] == "draft" or not row["number"]:
            return
        Link = self.env["suite.link"]
        Move = self.env["account.move"]
        move = Link._record("invoices", row["id"], "account.move")
        if move and move.suite_origin == "erp":
            if row["status"] == "void" and move.state == "posted":
                move.suite_note = self.env._("Voided in field service: issue a credit note, or cancel it here.")
            return
        self._need("clients", row["client_id"], "res.partner")
        lines = self._fsm("SELECT * FROM public.invoice_line_items WHERE invoice_id = %s ORDER BY sort, id", row["id"])
        off = self._discount_split(float(row["discount_amount"]) + float(row["credit_amount"]), lines)
        before = (move.amount_total, move.state) if move else None
        Move._suite_take_invoices([{
            "id": row["id"], "number": row["number"], "client_id": row["client_id"], "void": row["status"] == "void", "issued_on": str(row["issued_on"]), "due_on": row["due_on"] and str(row["due_on"]),
            "supplied_on": row["supplied_on"] and str(row["supplied_on"]), "reverse_charge": row["reverse_charge"], "subject": row["subject"], "tax_rate": float(row["tax_rate"]), "total": float(row["total"]),
            "discount_taxed": off[0], "discount_untaxed": off[1],
            "lines": [{"name": self._text(l["name"], l["description"]), "quantity": float(l["quantity"]), "unit_price": float(l["unit_price"]), "taxable": l["taxable"], "product_id": self._product(l["service_id"]).id if l["service_id"] else False} for l in lines],
        }])
        move = Move.search([("suite_invoice_id", "=", row["id"])], limit=1)
        if not move:
            return
        self._write(move, {"suite_origin": "fsm", "suite_number": f"#{row['number']}"})
        Link._join("invoices", row["id"], move)
        project = self._need("jobs", row["job_id"], "project.project")
        if project and move.state == "draft" and move.invoice_origin != project.name:
            move.invoice_origin = project.name
        if before and before[1] == "posted" and row["status"] != "void" and move.currency_id.compare_amounts(move.amount_total, float(row["total"])):
            move.suite_note = self.env._("Changed in field service after it was posted here: it's %s there now.", row["total"])

    def _take_payments(self, row):
        Link = self.env["suite.link"]
        Partial = self.env["account.partial.reconcile"]
        if Link._record("payments", row["id"], "account.partial.reconcile"):
            return  # made here
        payment = Link._record("payments", row["id"], "account.payment")
        if payment:
            if payment.currency_id.compare_amounts(payment.amount, abs(float(row["amount"]))) == 0 and payment.date == self._day(row["received_at"]):
                return
            payment.action_draft()
            payment.action_cancel()
            Link._part("payments", row["id"])
        amount = float(row["amount"])
        if not amount:
            return
        move = self._need("invoices", row["invoice_id"], "account.move") if row["invoice_id"] else self.env["account.move"]
        if row["invoice_id"] and (not move or move.state == "draft"):
            return  # it goes in when the invoice is posted here (shared.py)
        journals = self.env["account.journal"].search([("type", "in", ("bank", "cash")), ("company_id", "=", self.env.company.id)])
        journal = (journals.filtered(lambda j: j.type == "cash") if row["method"] == "cash" else journals.filtered(lambda j: j.type == "bank"))[:1] or journals[:1]
        memo = " ".join(x for x in (move.name if move else None, row["notes"]) if x) or self.env._("Payment in field service")
        if move and amount > 0:
            wizard = self.env["account.payment.register"].with_context(active_model="account.move", active_ids=move.ids).create({
                "amount": amount, "payment_date": self._day(row["received_at"]), "journal_id": journal.id, "communication": memo, "payment_difference_handling": "open"})
            payment = wizard._create_payments()
        else:
            payment = payment.create({"payment_type": "inbound" if amount > 0 else "outbound", "partner_type": "customer", "partner_id": self._need("clients", row["client_id"], "res.partner").id,
                                      "amount": abs(amount), "date": self._day(row["received_at"]), "journal_id": journal.id, "memo": memo})
            payment.action_post()
        Link._join("payments", row["id"], payment)

    @api.model
    def _day(self, at):
        import pytz
        return at.astimezone(pytz.timezone(self._tz())).date()

    def _take_expenses(self, row):
        Link = self.env["suite.link"]
        bill = Link._record("expenses", row["id"], "account.move")
        if bill and (bill.suite_origin == "erp" or bill.state != "draft"):
            return
        amount, vat = float(row["amount"]), float(row["tax_amount"] or 0)
        vendor = self.env["res.partner"]
        if row["vendor"]:
            vendor = vendor.search([("name", "=ilike", row["vendor"].strip().replace("%", r"\%").replace("_", r"\_")), ("parent_id", "=", False)], order="supplier_rank desc, id", limit=1) or vendor.create({"name": row["vendor"].strip(), "is_company": True, "supplier_rank": 1})
        tax = self.env["account.tax"]
        if vat and amount > vat:
            rate = vat / (amount - vat) * 100
            tax = tax.search([*tax._check_company_domain(self.env.company), ("type_tax_use", "=", "purchase"), ("amount_type", "=", "percent"), ("amount", ">", rate - 0.6), ("amount", "<", rate + 0.6)], order="sequence, id", limit=1)
        project = self._need("jobs", row["job_id"], "project.project")
        line = {"name": row["description"] or row["category"] or self.env._("Expense"), "quantity": 1, "price_unit": amount - vat if tax else amount, "tax_ids": [Command.set(tax.ids)]}
        if project:
            line["analytic_distribution"] = {str(self._account(project).id): 100}
        values = {"partner_id": vendor.id, "invoice_date": row["incurred_on"], "date": row["incurred_on"], "ref": row["invoice_number"], "invoice_line_ids": [Command.clear(), Command.create(line)], "suite_origin": "fsm",
                  "suite_note": self.env._("Paid by a worker: pay it back to them.") if row["reimbursable"] and not row["reimbursed_at"] else False}
        if bill:
            bill.write(values)
        else:
            bill = bill.create({**values, "move_type": "in_invoice" if amount >= 0 else "in_refund"})
        Link._join("expenses", row["id"], bill)

    @api.model
    def _account(self, project):
        if not project.account_id:
            project._create_analytic_account()
        return project.account_id

    # -- buying, stock and hours ----------------------------------------------------------------------------------------

    def _take_purchase_orders(self, row):
        Link = self.env["suite.link"]
        order = Link._record("purchase_orders", row["id"], "purchase.order")
        supplier = self._need("suppliers", row["supplier_id"], "res.partner")
        if not supplier:
            if row["status"] == "draft":
                return  # no supplier picked yet; the ERP's orders can't be without one
            supplier = self._own_supplier()
        lines = self._fsm("SELECT * FROM public.purchase_order_lines WHERE order_id = %s ORDER BY sort, created_at", row["id"])
        values = {"partner_id": supplier.id, "suite_number": f"#{row['number']}"}
        if row["expected_on"]:
            values["date_planned"] = fields.Datetime.to_datetime(row["expected_on"]).replace(hour=10)
        order = self._write(order, values) if order else order.create(values)
        Link._join("purchase_orders", row["id"], order)
        keep = self.env["purchase.order.line"]
        for l in lines:
            line = Link._record("purchase_order_lines", l["id"], "purchase.order.line")
            product = self._stored(l["service_id"])
            new = {"name": self._text(l["name"], l["part_number"]), "product_qty": float(l["quantity"]), "price_unit": float(l["unit_cost"] or 0)}
            if line:
                self._write(line, new)
            else:
                line = line.create({**new, "order_id": order.id, "product_id": product.id, "product_uom_id": product.uom_id.id})
                self._write(line, new)  # its own price, not the supplier's
                Link._join("purchase_order_lines", l["id"], line)
            keep |= line
        if order.state in ("draft", "sent"):
            (order.order_line - keep).unlink()
        if row["status"] in ("sent", "partial", "received") and order.state in ("draft", "sent"):
            order.button_confirm()
        elif row["status"] == "cancelled" and order.state != "cancel" and not any(order.order_line.mapped("qty_received")):
            order.button_cancel()
        elif row["status"] == "draft" and order.state == "cancel":
            order.button_draft()

    def _own_supplier(self):
        name = self.env._("Supplier not named")
        return self.env["res.partner"].search([("name", "=", name), ("ref", "=", "suite")], limit=1) or self.env["res.partner"].create({"name": name, "ref": "suite", "is_company": True})

    @api.model
    def _stored(self, service):
        """A part that's counted in stock."""
        product = self._product(service)
        if not product.is_storable and product != self._work_product():
            if product.type != "consu":
                product.product_tmpl_id.type = "consu"
            product.product_tmpl_id.is_storable = True
        return product

    def _stock_root(self):
        return self.env["stock.warehouse"].search([("company_id", "=", self.env.company.id)], limit=1).lot_stock_id

    def _take_stock_locations(self, row):
        Link = self.env["suite.link"]
        place = Link._record("stock_locations", row["id"], "stock.location")
        if place == self._stock_root():
            return
        values = {"name": row["name"], "active": row["active"]}
        if place:
            self._write(place, values)
        else:
            Link._join("stock_locations", row["id"], place.create({**values, "usage": "internal", "location_id": self._stock_root().id}))

    def _take_stock_moves(self, row):
        Link = self.env["suite.link"]
        move = Link._record("stock_moves", row["id"], "stock.move")
        product = self._stored(row["service_id"])
        source = self._need("stock_locations", row["from_location_id"], "stock.location")
        target = self._need("stock_locations", row["to_location_id"], "stock.location")
        if move:
            if move.product_id == product and abs(move.quantity - float(row["quantity"])) < 0.0005 and (not source or move.location_id == source) and (not target or move.location_dest_id == target):
                return
            self._undo_move(move)
            Link._part("stock_moves", row["id"])
        outside = {"received": "supplier", "used": "customer", "removed": "inventory", "counted": "inventory"}.get(row["kind"])
        other = self.env["stock.location"].search([("usage", "=", outside), ("company_id", "in", (False, self.env.company.id))], order="id", limit=1) if outside else source.browse()
        line = Link._record("purchase_order_lines", row["po_line_id"], "purchase.order.line") if row["po_line_id"] else self.env["purchase.order.line"]
        if row["po_line_id"] and not line:
            order = self._fsm("SELECT order_id FROM public.purchase_order_lines WHERE id = %s", row["po_line_id"])
            self._need("purchase_orders", order[0]["order_id"], "purchase.order")
            line = Link._record("purchase_order_lines", row["po_line_id"], "purchase.order.line")
        waiting = line.move_ids.filtered(lambda m: m.state not in ("done", "cancel"))[:1]
        if waiting:
            waiting.move_line_ids.unlink()
            waiting.write({"quantity": float(row["quantity"]), "picked": True})
            waiting.move_line_ids.location_dest_id = target
            move = waiting
        else:
            move = self.env["stock.move"].create({
                "product_id": product.id, "product_uom": product.uom_id.id, "product_uom_qty": float(row["quantity"]), "location_id": (source or other).id, "location_dest_id": (target or other).id,
                "origin": self.env._("Field service"), "date": naive(row["moved_at"]), "purchase_line_id": line.id, "company_id": self.env.company.id, "price_unit": line.price_unit or product.standard_price})
            move._action_confirm(merge=False)
            move.write({"quantity": float(row["quantity"]), "picked": True})
        move._action_done()
        Link._join("stock_moves", row["id"], move)

    @api.model
    def _undo_move(self, move):
        back = move.copy({"location_id": move.location_dest_id.id, "location_dest_id": move.location_id.id, "product_uom_qty": move.quantity, "purchase_line_id": False, "origin_returned_move_id": move.id, "picking_id": False})
        back._action_confirm(merge=False)
        back.write({"quantity": move.quantity, "picked": True})
        back._action_done()

    def _take_time_entries(self, row):
        Link = self.env["suite.link"]
        attendance = Link._record("time_entries", row["id"], "hr.attendance")
        if row["category"] == "break":
            attendance.unlink()
            return
        employee = self._need("memberships", row["user_id"], "hr.employee")
        if not employee:
            return
        values = {"employee_id": employee.id, "check_in": naive(row["started_at"]).replace(microsecond=0), "check_out": naive(row["ended_at"]) and naive(row["ended_at"]).replace(microsecond=0)}
        if attendance:
            self._write(attendance, values)
        else:
            Link._join("time_entries", row["id"], attendance.create(values))

    # -- removed there ---------------------------------------------------------------------------------------------------

    @api.model
    def _take_removed(self, table, key):
        """Taken out here too where that loses nothing, and put away otherwise."""
        link = self.env["suite.link"].search([("table_name", "=", table), ("key", "=", str(key))], limit=1)
        if not link:
            return
        record = self.env[link.model].with_context(active_test=False).browse(link.res_id).exists()
        link.unlink()
        if not record:
            return
        if table == "stock_moves":
            self._undo_move(record)
        elif table == "payments":
            if record._name == "account.payment":
                record.action_draft()
                record.action_cancel()
        elif table in ("quotes", "purchase_orders"):
            if record.state != "cancel":
                record.with_context(disable_cancel_warning=True).action_cancel() if table == "quotes" else record.button_cancel()
        elif table in ("invoices", "expenses"):
            if record.state == "draft":
                record.button_cancel()
            else:
                record.suite_note = self.env._("Deleted in field service after it was posted here.")
        elif table in ("client_contacts", "time_entries", "visits"):
            record.unlink()
        elif "active" in record._fields:
            record.active = False
