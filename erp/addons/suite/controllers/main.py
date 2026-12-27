import hashlib
import hmac
import json
import re
import time

from odoo import http
from odoo.exceptions import AccessDenied
from odoo.http import request

from ..brand import secret

UUID = re.compile(r"^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$")
DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _text(value, most):
    return value is None or (isinstance(value, str) and len(value) <= most)


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and abs(value) < 1e12


def _client_ok(c):
    return (
        isinstance(c, dict)
        and isinstance(c.get("id"), str)
        and UUID.match(c["id"])
        and isinstance(c.get("name"), str)
        and 0 < len(c["name"]) <= 200
        and all(_text(c.get(k), 255) for k in ("email", "phone", "street1", "city", "zip", "country", "registry", "vat", "dic"))
    )


def _line_ok(line):
    return isinstance(line, dict) and isinstance(line.get("name"), str) and len(line["name"]) <= 2000 and _number(line.get("quantity")) and _number(line.get("unit_price"))


def _invoice_ok(i):
    return (
        isinstance(i, dict)
        and all(isinstance(i.get(k), str) and UUID.match(i[k]) for k in ("id", "client_id"))
        and isinstance(i.get("number"), int)
        and isinstance(i.get("issued_on"), str)
        and DAY.match(i["issued_on"])
        and all(i.get(k) is None or (isinstance(i[k], str) and DAY.match(i[k])) for k in ("supplied_on", "due_on"))
        and _text(i.get("subject"), 500)
        and all(_number(i.get(k)) for k in ("tax_rate", "discount_taxed", "discount_untaxed", "total"))
        and isinstance(i.get("lines"), list)
        and len(i["lines"]) <= 500
        and all(_line_ok(line) for line in i["lines"])
    )


class Suite(http.Controller):
    @http.route("/suite/sign-in", type="http", auth="none", methods=["GET"], sitemap=False, readonly=False)
    def sign_in(self, ticket="", **_kw):
        """Signs in an owner or admin who came over from the field-service app. Anyone else signs in here with their
        own password: an email there isn't proven."""
        data = request.env["suite.ticket"].sudo()._read_ticket(ticket, secret())
        if data:
            try:
                env = self._as_admin()
                user = env["res.users"]._suite_user(data)
                env.flush_all()  # as the administrator: what's worked out later has no user to do it as
                request.session.authenticate(request.env, {"login": user.login, "type": "suite_ticket", "ticket": ticket})
                return request.redirect("/odoo/customer-invoices" if request.session.uid else "/web/login/totp")
            except AccessDenied:
                pass
        return request.redirect("/web/login?suite=expired")

    def _as_admin(self):
        admin = request.env.ref("base.user_admin").sudo()
        return request.env(user=admin.id, su=True, context={"lang": admin.lang, "tracking_disable": True, "allowed_company_ids": [admin.company_id.id]})

    def _signed(self, body):
        key = secret()
        sent = request.httprequest.headers.get("X-Suite-Time", "")
        if not key or not sent.isdigit() or abs(time.time() - int(sent)) > 300:
            return False
        good = hmac.new(key.encode(), sent.encode() + b"." + body, hashlib.sha256).hexdigest()
        return hmac.compare_digest(good, request.httprequest.headers.get("X-Suite-Signature", ""))

    def _take(self, key, most, ok, take):
        body = request.httprequest.get_data()
        if not self._signed(body):
            return request.make_json_response({"error": "signature"}, status=401)
        try:
            items = json.loads(body)[key]
        except (ValueError, KeyError, TypeError):
            items = None
        if not isinstance(items, list) or len(items) > most or not all(ok(i) for i in items):
            return request.make_json_response({"error": "content"}, status=422)
        env = self._as_admin()
        take(env, items)
        env.flush_all()
        return request.make_json_response({"ok": True})

    @http.route("/suite/clients", type="http", auth="none", methods=["POST"], csrf=False, sitemap=False, readonly=False)
    def clients(self, **_kw):
        return self._take("clients", 500, _client_ok, lambda env, items: env["res.partner"]._suite_take_clients(items))

    @http.route("/suite/invoices", type="http", auth="none", methods=["POST"], csrf=False, sitemap=False, readonly=False)
    def invoices(self, **_kw):
        return self._take("invoices", 200, _invoice_ok, lambda env, items: env["account.move"]._suite_take_invoices(items))
