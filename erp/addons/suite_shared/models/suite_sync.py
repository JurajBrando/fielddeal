"""One set of records with the field-service app.

Both apps are in one Postgres database: its tables in `public`, the ERP's in `erp`, and what they share in `suite`
(supabase/migrations/…_shared_records.sql there). What's saved here is written there in the same transaction, just
before it's committed (give.py). What's saved there is noted in suite.changes, and one thread takes it from there
within a second or two (take.py). suite.link knows which record is which."""

import logging
import os
import select
import threading
import time
from datetime import datetime, timezone
from decimal import Decimal

import psycopg2
from psycopg2 import sql
from psycopg2.extras import Json

import odoo
from odoo import SUPERUSER_ID, api, models, tools
from odoo.exceptions import UserError
from odoo.modules.registry import Registry
from odoo.service.model import retrying

_logger = logging.getLogger(__name__)
_workers = {}
AGAIN = (psycopg2.errors.SerializationFailure, psycopg2.errors.DeadlockDetected, psycopg2.errors.LockNotAvailable)


class SuiteSync(models.AbstractModel):
    _name = "suite.sync"
    _description = "Shared records"

    # -- which business ---------------------------------------------------------------------------------------------

    @api.model
    def _company(self):
        """The business in the field-service app whose ERP this is, once they share a database."""
        return self.env["ir.config_parameter"].sudo().get_param("suite.shared_company") or False

    @api.model
    def _on(self):
        return bool(self._company()) and not self.env.context.get("suite_taking")

    def _worker_env(self, **context):
        admin = self.env.ref("base.user_admin").sudo()
        return self.env(user=admin.id, su=True, context={
            "lang": admin.lang, "tz": admin.tz, "tracking_disable": True, "mail_create_nolog": True, "mail_notrack": True, "mail_auto_subscribe_no_notify": True,
            "allowed_company_ids": [admin.company_id.id], **context,
        })

    # -- the field-service app's tables -----------------------------------------------------------------------------

    @api.model
    def _fsm(self, query, *params):
        """Runs as the field-service app's own server does, so its rules and totals hold for what's written here."""
        cr = self.env.cr
        cr.execute("SET LOCAL ROLE service_role; SELECT set_config('suite.from', 'erp', true)")
        cr.execute(query, params)
        rows = cr.dictfetchall() if cr.description else []
        cr.execute("SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED; RESET ROLE")
        return rows

    @api.model
    def _row(self, table, key):
        rows = self._fsm(sql.SQL("SELECT * FROM public.{} WHERE {} = %s AND company_id = %s").format(sql.Identifier(table), sql.Identifier("user_id" if table == "memberships" else "id")).as_string(self.env.cr._cnx), key, self._company())
        return rows[0] if rows else None

    @staticmethod
    def _same(a, b):
        if isinstance(a, (int, float, Decimal)) and isinstance(b, (int, float, Decimal)) and not isinstance(a, bool):
            return abs(float(a) - float(b)) < 0.0005
        if isinstance(a, datetime) and isinstance(b, datetime):
            a, b = (x if x.tzinfo else x.replace(tzinfo=timezone.utc) for x in (a, b))
            return abs((a - b).total_seconds()) < 1
        return (a or None) == (b or None) if not isinstance(a, bool) else a == b

    @api.model
    def _put(self, table, record, values, new=None, link=True):
        """Writes a record there: only what's different, or a new one. Gives back its id there."""
        key = self.env["suite.link"]._key(table, record) if record else None
        wrap = {k: Json(v) if isinstance(v, dict) else v for k, v in values.items()}
        q = lambda s, **k: s.format(t=sql.Identifier(table), **k).as_string(self.env.cr._cnx)
        if key:
            row = self._row(table, key)
            if row is None:  # removed there, which this ERP is about to hear
                return None
            changed = [k for k in values if not self._same(row[k], values[k])]
            if changed:
                self._fsm(q(sql.SQL("UPDATE public.{t} SET {c} WHERE id = %s"), c=sql.SQL(", ").join(sql.SQL("{} = %s").format(sql.Identifier(k)) for k in changed)), *(wrap[k] for k in changed), key)
            return key
        wrap.update({k: Json(v) if isinstance(v, dict) else v for k, v in (new or {}).items()})
        wrap["company_id"] = self._company()
        cols = list(wrap)
        key = self._fsm(q(sql.SQL("INSERT INTO public.{t} ({c}) VALUES ({v}) RETURNING id"), c=sql.SQL(", ").join(map(sql.Identifier, cols)), v=sql.SQL(", ").join([sql.Placeholder()] * len(cols))), *wrap.values())[0]["id"]
        if link and record:
            self.env["suite.link"]._join(table, key, record)
        return key

    @api.model
    def _tz(self):
        return self._fsm("SELECT timezone FROM public.companies WHERE id = %s", self._company())[0]["timezone"] or "UTC"

    # -- giving: what's saved here ------------------------------------------------------------------------------------

    @api.model
    def _later(self, record_or_model, ids=None, removed=None):
        """Gives these to the field-service app as this transaction ends."""
        cr = self.env.cr
        waiting = cr.precommit.data.get("suite_shared")
        if waiting is None:
            waiting = cr.precommit.data["suite_shared"] = {"save": {}, "removed": {}}
            env = self._worker_env()
            cr.precommit.add(lambda: env["suite.sync"]._give_waiting(waiting))
        if removed is not None:
            for table, key in removed:
                waiting["removed"][(table, key)] = True
        else:
            waiting["save"].update({(record_or_model, i): True for i in ids})

    def _give_waiting(self, waiting):
        self = self.with_context(suite_taking=True)
        order = {m: n for n, m in enumerate(self._give_order())}
        for model, i in sorted(waiting["save"], key=lambda x: (order.get(x[0], 99), x[1])):
            self._give_one(model, i)
        for table, key in waiting["removed"]:
            self._try("from_erp", table, key, lambda t=table, k=key: self._give_removed(t, k), op="delete")

    def _give_one(self, model, i):
        record = self.env[model].with_context(active_test=False).browse(i).exists()
        if record:
            self._try("from_erp", model, str(i), lambda: getattr(self, "_give_" + model.replace(".", "_"))(record))

    def _try(self, direction, table, key, work, op="save"):
        """Does one record. What can't be shared never stops the save it came from: it's listed as a problem and tried again."""
        cr = self.env.cr
        try:
            with cr.savepoint():
                work()
        except AGAIN:
            raise
        except Exception as e:  # noqa: BLE001
            text = self._words(e)
            _logger.info("Not shared: %s %s %s: %s", direction, table, key, text, exc_info=not isinstance(e, (UserError, psycopg2.Error)))
            cr.execute(
                """INSERT INTO suite.changes AS c (company_id, direction, table_name, key, op, tries, error, next_at) VALUES (%s, %s, %s, %s, %s, 1, %s, now() + interval '1 minute')
                   ON CONFLICT (direction, table_name, key) DO UPDATE SET tries = c.tries + 1, error = excluded.error, op = excluded.op, next_at = now() + least(interval '6 hours', interval '1 minute' * power(3, least(c.tries, 8)))""",
                [self._company(), direction, table, key, op, text],
            )
            return False
        if direction == "from_erp":
            cr.execute("DELETE FROM suite.changes WHERE direction = %s AND table_name = %s AND key = %s", [direction, table, key])
        return True

    @staticmethod
    def _words(e):
        if isinstance(e, psycopg2.Error) and e.diag and e.diag.message_primary:
            return e.diag.message_primary[:500]
        return (str(e.args[0]) if e.args else repr(e))[:500]

    # -- taking: what's saved there -----------------------------------------------------------------------------------

    @api.model
    def _take(self, table, key, op="save"):
        env = self._worker_env(suite_taking=True)
        self = env["suite.sync"]
        row = self._row(table, key) if op == "save" else None
        if row:
            getattr(self, "_take_" + table)(row)
        else:
            self._take_removed(table, key)

    @api.model
    def _need(self, table, key, model):
        """The record here for one there, taken first if it isn't here yet."""
        if not key:
            return self.env[model]
        Link = self.env["suite.link"]
        found = Link._record(table, key, model)
        if not found:
            row = self._row(table, key)
            if row:
                getattr(self, "_take_" + table)(row)
                found = Link._record(table, key, model)
        return found

    @api.model
    def _run_one(self):
        """The next change that's due. False when there's none."""
        cr = self.env.cr
        cr.execute("SELECT id, ver, direction, table_name, key, op FROM suite.changes WHERE next_at <= now() ORDER BY (error IS NOT NULL), id LIMIT 1")
        change = cr.dictfetchone()
        if not change:
            return False
        if change["direction"] == "from_erp":
            env = self._worker_env(suite_taking=True)
            if change["op"] == "delete":
                env["suite.sync"]._try("from_erp", change["table_name"], change["key"], lambda: env["suite.sync"]._give_removed(change["table_name"], change["key"]), op="delete")
            elif env[change["table_name"]].browse(int(change["key"])).exists():
                env["suite.sync"]._give_one(change["table_name"], int(change["key"]))
            else:
                cr.execute("DELETE FROM suite.changes WHERE id = %s", [change["id"]])
        elif self._try("to_erp", change["table_name"], change["key"], lambda: self._take(change["table_name"], change["key"], change["op"]), op=change["op"]):
            self.env.flush_all()
            cr.execute("DELETE FROM suite.changes WHERE id = %s AND ver = %s", [change["id"], change["ver"]])
        return True

    @api.model
    def _run_all(self, commit=True, most=100000):
        done = 0
        while done < most:
            more = retrying(self.sudo()._run_one, self.env)
            if commit:
                self.env.cr.commit()
            if not more:
                break
            self.env.invalidate_all()
            done += 1
        return done

    def _register_hook(self):
        super()._register_hook()
        name = self.env.cr.dbname
        config = tools.config
        if not config["http_enable"] or config["stop_after_init"] or config["test_enable"] or name in _workers:
            return
        _workers[name] = threading.Thread(target=_work, args=(name,), name="suite.shared", daemon=True)
        _workers[name].start()

    # -- the first time ------------------------------------------------------------------------------------------------

    @api.model
    def _start_sharing(self, company):
        """Joins this ERP to a business of the field-service app in the same database, and shares what both have."""
        if not self._fsm("SELECT 1 FROM public.companies WHERE id = %s", company):
            raise UserError("No such business in this database.")
        self.env["ir.config_parameter"].sudo().set_param("suite.shared_company", company)
        self = self._worker_env()["suite.sync"]
        Link = self.env["suite.link"]
        # Sent over before there was one database.
        for table, model, field in (("clients", "res.partner", "suite_client_id"), ("invoices", "account.move", "suite_invoice_id")):
            for r in self.env[model].with_context(active_test=False).search([(field, "!=", False)]):
                Link._join(table, r[field], r)
        self._fsm("INSERT INTO suite.partners (app, company_id) VALUES ('erp', %s) ON CONFLICT (app) DO UPDATE SET company_id = excluded.company_id", company)
        self._fsm("SELECT suite.note_everything(%s)", company)
        mine = self._to_share_first()
        for model in self._give_order():
            for r in mine.get(model, []):
                self.env.cr.execute("INSERT INTO suite.changes (company_id, direction, table_name, key) VALUES (%s, 'from_erp', %s, %s) ON CONFLICT DO NOTHING", [company, model, str(r.id)])
        self.env.flush_all()


    @api.model
    def _take_business(self):
        """The books are in the business's own name, as its owner typed it in the app. A name set for the server stays."""
        if os.environ.get("COMPANY_NAME"):
            return
        row = self._fsm("SELECT name, phone, email, website, address FROM public.companies WHERE id = %s", self._company())[0]
        at = row["address"] or {}
        values = {"name": row["name"], "phone": row["phone"], "email": row["email"], "website": row["website"], "street": at.get("line1"), "city": at.get("city"), "zip": at.get("postal_code")}
        self._worker_env(suite_taking=True).company.write({k: v for k, v in values.items() if v})

    @api.model
    def _start_by_itself(self):
        """On a hosted instance (ERP_SHARED_DB=1) sharing starts once the app has its business, which its owner makes
        after signing up there."""
        if os.environ.get("ERP_SHARED_DB") != "1" or self._company():
            return False
        self.env.cr.execute("SELECT to_regclass('suite.partners')")
        if not self.env.cr.fetchone()[0]:
            return False
        named = os.environ.get("ERP_COMPANY_ID")
        rows = self._fsm("SELECT id FROM public.companies WHERE id = %s", named) if named else self._fsm("SELECT id FROM public.companies LIMIT 2")
        if len(rows) != 1:
            return False
        self._start_sharing(rows[0]["id"])
        self._take_business()
        self.env.cr.commit()
        self.env["suite.sync"]._run_all()
        self.env["suite.sync"]._give_opening_stock()
        self.env.cr.commit()
        _logger.info("Records are shared with the field-service app from now on.")
        return True


def _work(name):
    """Takes what the field-service app saves, for as long as the ERP runs. With several ERP processes one of them does it."""
    time.sleep(2)
    while True:
        conn = None
        try:
            with odoo.sql_db.db_connect(name).cursor() as cr:
                cr._cnx.set_session(autocommit=True)
                conn = cr._cnx
                cr.execute("SELECT pg_try_advisory_lock(hashtext('suite.shared'))")
                if not cr.fetchone()[0]:
                    time.sleep(20)
                    continue
                cr.execute("LISTEN suite_changes")
                while True:
                    registry = Registry(name).check_signaling()
                    with registry.cursor() as work:
                        env = api.Environment(work, SUPERUSER_ID, {})
                        if "suite.sync" in env:
                            env["suite.sync"]._start_by_itself()
                        if "suite.sync" in env and env["suite.sync"]._company():
                            env["suite.sync"]._run_all()
                    registry.signal_changes()
                    if select.select([conn], [], [], 15)[0]:
                        conn.poll()
                        conn.notifies.clear()
        except Exception:  # noqa: BLE001
            _logger.info("Sharing stopped; trying again", exc_info=True)
            time.sleep(5)
