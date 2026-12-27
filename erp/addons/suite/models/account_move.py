from odoo import api, fields, models


class AccountMove(models.Model):
    _inherit = "account.move"

    suite_invoice_id = fields.Char("Field-service invoice", index="btree_not_null", copy=False, readonly=True)
    suite_note = fields.Char("Check before posting", copy=False, readonly=True)
    _suite_invoice_once = models.UniqueIndex("(suite_invoice_id) WHERE suite_invoice_id IS NOT NULL")

    @api.model
    def _suite_journal(self):
        """Its own journal, so the field-service app's numbers never mix with the ERP's."""
        Journal = self.env["account.journal"]
        company = self.env.company
        return Journal.search([("code", "=", "FSM"), ("company_id", "=", company.id)], limit=1) or Journal.create({
            "name": self.env._("Field-service invoices"), "code": "FSM", "type": "sale", "company_id": company.id,
        })

    @api.model
    def _suite_tax(self, rate, reverse_charge):
        """The sales tax for a rate, or for domestic reverse charge on building work (section 69(12) f to j of the
        Slovak VAT act). None when this chart hasn't one: the invoice is left for the accountant."""
        Tax = self.env["account.tax"].with_context(lang="en_US")
        domain = [*Tax._check_company_domain(self.env.company), ("type_tax_use", "=", "sale"), ("amount_type", "=", "percent")]
        if reverse_charge:
            found = Tax.search([*domain, ("amount", "=", 0)]).filtered(lambda t: "69/12 f" in t.name)
            return found[:1] or None
        default = self.env.company.account_sale_tax_id
        if default and abs(default.amount - rate) < 0.005:
            return default
        found = Tax.search([*domain, ("amount", "=", rate)], order="sequence, id", limit=1) if rate else Tax
        return found or None

    @api.model
    def _suite_take_invoices(self, invoices):
        """Invoices issued in the field-service app, as drafts for the accountant to post, under the number the client
        has. One posted here isn't changed again; one voided there before it was posted is cancelled."""
        known = {m.suite_invoice_id: m for m in self.search([("suite_invoice_id", "in", [i["id"] for i in invoices])])}
        partners = {p.suite_client_id: p for p in self.env["res.partner"].with_context(active_test=False).search([("suite_client_id", "in", [i["client_id"] for i in invoices])])}
        journal = self._suite_journal()
        for i in invoices:
            move = known.get(i["id"])
            if move and move.state != "draft":
                if i.get("void") and move.state == "posted":
                    move.suite_note = self.env._("Voided in the field-service app after it was posted: issue a credit note.")
                continue
            if i.get("void"):
                if move:
                    move.button_cancel()
                continue
            partner = partners.get(i["client_id"])
            if not partner:
                continue
            rate = round(float(i["tax_rate"]) * 100, 4)
            tax = self._suite_tax(rate, i.get("reverse_charge"))
            zero = self.env["account.tax"]
            notes = [] if tax or not (rate or i.get("reverse_charge")) else [self.env._("No tax here for %s %%: pick one.", rate)]
            lines = []
            for line in i["lines"]:
                taxed = tax if tax and (line.get("taxable", True) or i.get("reverse_charge")) else zero
                lines.append((0, 0, {"name": line["name"], "quantity": line["quantity"], "price_unit": line["unit_price"], "tax_ids": [(6, 0, taxed.ids)], **({"product_id": line["product_id"]} if line.get("product_id") else {})}))
            for off, taxed in ((i["discount_taxed"], tax or zero), (i["discount_untaxed"], tax if tax and i.get("reverse_charge") else zero)):
                if off:
                    lines.append((0, 0, {"name": self.env._("Discount"), "quantity": 1, "price_unit": -off, "tax_ids": [(6, 0, taxed.ids)]}))
            values = {
                "partner_id": partner.id,
                "invoice_date": i["issued_on"],
                "date": i["issued_on"],
                "invoice_date_due": i.get("due_on") or i["issued_on"],
                "ref": i.get("subject") or False,
                "invoice_payment_term_id": False,
                "taxable_supply_date": i.get("supplied_on") or i["issued_on"],
                "invoice_line_ids": [(5, 0, 0), *lines],
            }
            if move:
                move.write(values)
            else:
                move = self.create({**values, "move_type": "out_invoice", "journal_id": journal.id, "suite_invoice_id": i["id"]})
            move.name = str(i["number"])
            move.payment_reference = "".join(c for c in str(i["number"]) if c.isdigit())[-10:]
            if move.currency_id.compare_amounts(move.amount_total, float(i["total"])):
                notes.append(self.env._("The field-service app says %(theirs)s, here it comes to %(ours)s.", theirs=i["total"], ours=move.amount_total))
            move.suite_note = " ".join(notes) or False
        return True
