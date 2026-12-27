import base64
import hashlib
import hmac
import json
import os
import time
import uuid
from unittest.mock import patch

from odoo.tests import HttpCase, tagged

SECRET = "a-shared-secret-of-32-characters-or-more"


@tagged("post_install", "-at_install")
class TestSuite(HttpCase):
    def setUp(self):
        super().setUp()
        env = patch.dict(os.environ, {"SUITE_SECRET": SECRET, "FSM_URL": "https://app.example.com"})
        env.start()
        self.addCleanup(env.stop)

    def ticket(self, secret=SECRET, **change):
        data = {"aud": "erp", "email": "ana@example.com", "name": "Ana", "role": "owner", "exp": int(time.time()) + 60, "jti": uuid.uuid4().hex, **change}
        body = base64.urlsafe_b64encode(json.dumps(data).encode()).rstrip(b"=")
        return (body + b"." + base64.urlsafe_b64encode(hmac.new(secret.encode(), body, hashlib.sha256).digest()).rstrip(b"=")).decode()

    def sign_in(self, ticket):
        self.opener.cookies.clear()
        return self.url_open("/suite/sign-in?ticket=" + ticket, allow_redirects=False).headers["Location"]

    def give(self, what, items, secret=SECRET, sent=None):
        body = json.dumps({what: items}).encode()
        sent = str(sent or int(time.time()))
        sign = hmac.new(secret.encode(), sent.encode() + b"." + body, hashlib.sha256).hexdigest()
        return self.url_open("/suite/" + what, data=body, headers={"Content-Type": "application/json", "X-Suite-Time": sent, "X-Suite-Signature": sign}).status_code

    def test_ticket(self):
        good = self.ticket()
        self.assertTrue(self.sign_in(good).endswith("/odoo/customer-invoices"))
        user = self.env["res.users"].search([("login", "=", "ana@example.com")])
        self.assertTrue(user.has_group("base.group_system"))
        self.assertIn("suite=expired", self.sign_in(good), "used once")
        for bad in (self.ticket(secret="x" * 40), self.ticket(exp=int(time.time()) - 1), self.ticket(role="office"), self.ticket(aud="other"), self.ticket(exp=int(time.time()) + 9999), good[:-2], "x", ""):
            self.assertIn("suite=expired", self.sign_in(bad))
        user.active = False
        self.assertIn("suite=expired", self.sign_in(self.ticket()), "an account switched off here stays off")

    def test_second_step(self):
        self.sign_in(self.ticket())
        user = self.env["res.users"].search([("login", "=", "ana@example.com")])
        with patch.object(type(user), "_mfa_url", lambda self: "/web/login/totp"):
            self.assertIn("/web/login/totp", self.sign_in(self.ticket()))

    def client(self, **change):
        return {"id": str(uuid.uuid4()), "name": "Stavby Test s.r.o.", "company": True, "email": "a@example.com", "phone": None, "street1": "Hlavná 1", "city": "Žilina", "zip": "01001", "country": "SK", "registry": None, "vat": None, "dic": None, **change}

    def test_clients(self):
        c = self.client()
        self.assertEqual(self.give("clients", [c], secret="y" * 40), 401)
        self.assertEqual(self.give("clients", [c], sent=int(time.time()) - 900), 401)
        self.assertEqual(self.give("clients", [{**c, "id": "1"}]), 422)
        self.assertEqual(self.give("clients", [c]), 200)
        self.assertEqual(self.give("clients", [{**c, "name": "Nové meno", "vat": "SK123"}]), 200, "a wrong number is left out")
        found = self.env["res.partner"].search([("suite_client_id", "=", c["id"])])
        self.assertEqual((len(found), found.name, found.city), (1, "Nové meno", "Žilina"))
        found.active = False
        self.give("clients", [c])
        self.assertFalse(self.env["res.partner"].search([("suite_client_id", "=", c["id"])]))

    def test_invoices(self):
        c = self.client()
        self.give("clients", [c])
        i = {"id": str(uuid.uuid4()), "number": 9001, "client_id": c["id"], "void": False, "issued_on": "2026-11-10", "due_on": "2026-11-24", "supplied_on": "2026-11-09", "reverse_charge": False, "subject": "Brána", "tax_rate": 0, "total": 90.0, "discount_taxed": 10, "discount_untaxed": 0, "lines": [{"name": "Práca", "quantity": 2, "unit_price": 50, "taxable": True}]}
        self.assertEqual(self.give("invoices", [i]), 200)
        self.assertEqual(self.give("invoices", [{**i, "subject": "Plot"}]), 200)
        move = self.env["account.move"].search([("suite_invoice_id", "=", i["id"])])
        self.assertEqual((len(move), move.name, move.state, move.ref, move.amount_total, move.suite_note), (1, "9001", "draft", "Plot", 90, False))
        move.action_post()
        self.assertEqual(move.name, "9001")
        self.give("invoices", [{**i, "subject": "Iné", "void": True}])
        self.env.invalidate_all()
        self.assertEqual((move.state, move.ref), ("posted", "Plot"))
        self.assertTrue(move.suite_note)

    def test_no_reports_home(self):
        with patch("requests.post") as post:
            self.env["publisher_warranty.contract"].update_notification()
        post.assert_not_called()
