import base64
import hashlib
import hmac
import json
import time

from psycopg2 import IntegrityError

from odoo import api, fields, models
from odoo.tools import mute_logger


class SuiteTicket(models.Model):
    """A one-minute, one-use pass from the field-service app: base64url JSON, a dot, and its HMAC-SHA256 under the
    secret both servers hold (made by apps/api/src/services/erp.ts there). A row is one that was used."""

    _name = "suite.ticket"
    _description = "Used sign-in ticket"

    jti = fields.Char(required=True, readonly=True)
    _jti_once = models.Constraint("UNIQUE(jti)", "This ticket was used.")

    @api.model
    def _read_ticket(self, ticket, secret, now=None):
        """The ticket's details, or None when it isn't good. Doesn't use it up."""
        now = now or time.time()
        if not secret or not ticket or len(ticket) > 2000 or ticket.count(".") != 1:
            return None
        body, signature = ticket.split(".")
        expected = base64.urlsafe_b64encode(hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest()).rstrip(b"=")
        if not hmac.compare_digest(expected, signature.encode()):
            return None
        try:
            data = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
        except ValueError:
            return None
        ok = (
            isinstance(data, dict)
            and data.get("aud") == "erp"
            and data.get("role") in ("owner", "admin")
            and isinstance(data.get("exp"), int)
            and now <= data["exp"] <= now + 120
            and isinstance(data.get("jti"), str)
            and len(data["jti"]) >= 16
            and isinstance(data.get("email"), str)
            and "@" in data["email"]
        )
        if not ok:
            return None
        email = data["email"].strip().lower()
        return {"email": email, "name": str(data.get("name") or email).strip()[:120], "jti": data["jti"]}

    @api.model
    def _use(self, jti):
        """True the first time."""
        try:
            with self.env.cr.savepoint(), mute_logger("odoo.sql_db"):
                self.sudo().create({"jti": jti}).flush_recordset()
        except IntegrityError:
            return False
        return True

    @api.autovacuum
    def _gc_tickets(self):
        self.sudo().search([("create_date", "<", fields.Datetime.subtract(fields.Datetime.now(), days=1))]).unlink()
