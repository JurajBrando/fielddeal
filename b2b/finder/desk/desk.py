"""The desk: Lead Studio's lead work for AgentSDR, one business at a time.

    LS_DATA=<the business's folder> python3 -m desk.desk call <action>    a question as JSON on stdin, its answer on stdout
    LS_DATA=<the business's folder> python3 -m desk.desk work <kind>      something longer; how far it is goes to <kind>.json
    LS_DATA=<the business's folder> python3 -m desk.desk tick             whatever is due now

finder.py starts these. AgentSDR shows what they answer and keeps the leads; nothing here sends email."""
import concurrent.futures
import json
import os
import random
import re
import sys
import time
import traceback
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from engine import guard  # noqa: F401,E402 - before anything that connects
from engine import brands, config, connectors, daily, db, dorks, hunt, manyreach_api, net, offers, osint, radar, scheduler, upgrades, verify  # noqa: E402
from engine.jobs import page_watch  # noqa: E402

from . import contact, files  # noqa: E402

DATA = Path(config.DATA_DIR)
KEYS = {"hunter_key": "connectors", "serper_key": "connectors", "manyreach": None, "hf_token": None}
OFF = {"site_profile"}  # works on Lead Studio's own lead list


def none(domain):
    """No such mail domain, unless this computer's DNS says that of every one, as some guest networks and offline ones do."""
    import dns.exception
    import dns.resolver
    global dns_works
    if not dns_works:
        try:
            dns_works = bool(dns.resolver.resolve("gmail.com", "MX", lifetime=8))
        except dns.exception.DNSException:
            return [domain], "unknown"
    return [], "none"


dns_works = False


def mx_lookup(domain):
    """Its mail servers. Not finding out isn't the same as there being none, so a DNS that doesn't answer says "unknown"."""
    import dns.exception
    import dns.resolver
    try:
        found = sorted((r.preference, str(r.exchange).rstrip(".")) for r in dns.resolver.resolve(domain, "MX", lifetime=8))
        return [host for _, host in found if host], "dnspython"  # "." is how a domain says it takes no mail
    except dns.resolver.NXDOMAIN:
        return none(domain)
    except dns.resolver.NoAnswer:
        try:
            dns.resolver.resolve(domain, "A", lifetime=8)
            return [], "a_record"
        except (dns.resolver.NoAnswer, dns.resolver.NXDOMAIN):
            return none(domain)
        except dns.exception.DNSException:
            return [domain], "unknown"
    except (dns.exception.DNSException, UnicodeError):
        return [domain], "unknown"


verify.mx_lookup = mx_lookup


class Told(Exception):
    """Something the person can put right; its words go on the page."""


# ---- how far something long is --------------------------------------------------------------------------------------
class Progress:
    def __init__(self, kind):
        self.path, self.kind = DATA / f"{kind}.json", kind
        self.data = {"running": True, "pid": os.getpid(), "started": int(time.time()), "note": "", "done": 0, "total": 0, "error": ""}
        self.save()

    def save(self, **now):
        self.data.update(now, at=int(time.time()))
        part = self.path.with_suffix(".tmp")
        part.write_text(json.dumps(self.data, ensure_ascii=False), "utf-8")
        part.replace(self.path)


def progress(kind):
    try:
        data = json.loads((DATA / f"{kind}.json").read_text("utf-8"))
    except (OSError, ValueError):
        return {"running": False, "note": "", "error": ""}
    if data.get("running"):
        try:
            alive = "desk.desk" in Path("/proc/%d/cmdline" % data["pid"]).read_text("utf-8", "replace")
        except (OSError, KeyError, TypeError):
            alive = False
        if not alive:
            data.update(running=False, error=data.get("error") or "It was cut off. Start it again.")
    return data


# ---- settings -------------------------------------------------------------------------------------------------------
SENDER = {"sender_name": 120, "company_name": 120, "contact_email": 200, "phone": 60}


def settings_get(_):
    s = config.load_settings()
    has = {"hunter_key": bool(s["connectors"].get("hunter_key")), "serper_key": bool(s["connectors"].get("serper_key")),
           "manyreach": bool((s.get("manyreach") or {}).get("api_key") or manyreach_api.key()), "hf_token": bool(s.get("hf_token"))}
    return {"sender": {k: s.get(k) or "" for k in SENDER}, "contact": contact.options(s), "keys": has}


def settings_set(q):
    s = config.load_settings()
    for k, size in SENDER.items():
        if isinstance((q.get("sender") or {}).get(k), str):
            s[k] = q["sender"][k].strip()[:size]
    if s.get("contact_email") and not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]{2,}", s["contact_email"]):
        raise Told("Write a whole email address.")
    if isinstance(q.get("contact"), dict):
        s["contact"] = contact.clean_options({**contact.options(s), **q["contact"]})
    for k, v in (q.get("keys") or {}).items():
        if k not in KEYS or not isinstance(v, str):
            continue
        v = v.strip()[:500]
        if k == "manyreach":
            s["manyreach"] = {**(s.get("manyreach") or {}), "api_key": v}
        elif KEYS[k]:
            s[KEYS[k]][k] = v
        else:
            s[k] = v
    config.save_settings(s)
    return settings_get({})


# ---- buying signals and offers --------------------------------------------------------------------------------------
def domains_in(q, most):
    found = []
    for value in q.get("domains") or []:
        domain = net.domain_of(str(value)) or ""
        if domain and domain not in found:
            found.append(domain)
    if not found:
        raise Told("Write at least one website.")
    return found[:most]


def signals_add(q):
    db.execute("CREATE TABLE IF NOT EXISTS signal_sites (domain TEXT PRIMARY KEY, added_ts INTEGER)")
    names = {net.domain_of(str(c.get("domain") or "")): str(c.get("company") or "")[:200] for c in q.get("companies") or [] if isinstance(c, dict)}
    now = db.now()
    for domain in domains_in(q, 2000):
        hunt._ensure_domain(domain, names.get(domain, ""))
        db.execute("INSERT INTO signal_sites VALUES (?,?) ON CONFLICT(domain) DO UPDATE SET added_ts=excluded.added_ts", (domain, now))
    return {"start": "signals"}


def signals_list(_):
    from engine import qualify
    db.execute("CREATE TABLE IF NOT EXISTS signal_sites (domain TEXT PRIMARY KEY, added_ts INTEGER)")
    rows = db.rows("SELECT s.domain, d.name, d.data FROM signal_sites s JOIN domains d ON d.domain=s.domain ORDER BY s.added_ts DESC LIMIT 2000")
    out = []
    for row in rows:
        site = hunt._j(row["data"], {}).get("radar_site")
        if not site:
            out.append({"domain": row["domain"], "company": row["name"], "state": "waiting"})
            continue
        q = site.get("qualify") or {}
        out.append({"domain": row["domain"], "company": row["name"] or site.get("title", "")[:80], "state": "read" if site.get("ok") else "closed",
                    "verdict": q.get("verdict") or "", "score": q.get("score") or 0, "offer": qualify.offer_for(q.get("cohort"), q.get("signals") or []) if q.get("cohort") else "",
                    "signals": [qualify.BY_KEY[k]["label"] for k in q.get("signals") or [] if k in qualify.BY_KEY], "why_not": q.get("reason") if q.get("verdict") == "disqualified" else "",
                    "tools": site.get("tools") or [], "email": (site.get("emails") or [""])[0]})
    order = {"hot": 0, "warm": 1, "cold": 2}
    out.sort(key=lambda r: (r["state"] != "read", order.get(r.get("verdict"), 3), -(r.get("score") or 0)))
    return {"rows": out, "run": progress("signals")}


def signals_clear(_):
    db.execute("DELETE FROM signal_sites")
    return {}


def work_signals(p):
    rows = [r["domain"] for r in db.rows("SELECT domain FROM signal_sites ORDER BY added_ts DESC")]
    now = db.now()
    todo = [d for d in rows if not (hunt._j((hunt._domain_row(d) or {}).get("data"), {}).get("radar_site") or {}).get("ts", 0) > now - radar.TTL_CRAWL]
    p.save(total=len(todo), note="Reading websites")
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        for n, job in enumerate(concurrent.futures.as_completed([pool.submit(hunt.read_site, d, now) for d in todo]), 1):
            job.exception()  # a site that fails shows as closed
            p.save(done=n)


def offers_list(_):
    rows = offers.list_offers()
    for row in rows:
        row["has_card"] = bool(db.one("SELECT 1 AS x FROM radar_cards WHERE offer_id=?", (row["id"],)))
    return {"offers": [{k: o.get(k) for k in ("id", "name", "category", "description", "affiliate_url", "keywords", "commission", "active", "has_card")} for o in rows]}


def offers_save(q):
    offer = {k: q[k] for k in ("id", "name", "category", "description", "affiliate_url", "keywords", "active") if k in q}
    if not offer.get("id") and len(offer.get("description") or "") >= 20:
        done = hunt.offer_from_text(offer["description"], offer.get("name") or "", offer.get("affiliate_url") or "", offer.get("category") or "")
        offer = {**offer, "id": done["offer_id"]} if done.get("ok") else offer
        if done.get("ok") and not offer.get("keywords"):
            return {"id": done["offer_id"]}
    done = offers.save(offer)
    if not done.get("ok"):
        raise Told(done.get("error") or "It wasn't saved.")
    return {"id": done["id"]}


def offers_delete(q):
    offers.delete(int(q["id"]))
    return {}


def offers_partner(_):
    """The maker's own partner links, with the words that say who each is for."""
    # Left out at the maker's word, or because the link has stopped working.
    out = ("bundle.social", "lumrid.com", "getambassador.com")
    return offers.import_rows([dict(o) for o in upgrades.SHELF if not any(x in o["affiliate_url"] for x in out)])


def radar_sync(q):
    """AgentSDR's companies, for a match to look through. Read again each time, so removed ones go."""
    if q.get("first"):
        db.execute("DELETE FROM leads WHERE source='agentsdr'")
    now, added = db.now(), 0
    for c in (q.get("companies") or [])[:2000]:
        domain = net.domain_of(str(c.get("domain") or ""))
        if not domain or db.one("SELECT id FROM leads WHERE domain=? LIMIT 1", (domain,)):
            continue
        text = {k: str(c.get(k) or "")[:1500] for k in ("company", "description", "industry", "country", "city", "technologies", "company_size")}
        email = str(c.get("email") or "").strip().lower()
        if email and db.one("SELECT id FROM leads WHERE email=?", (email,)):
            email = ""
        db.insert("leads", {**text, "email": email, "domain": domain, "website": "https://" + domain, "source": "agentsdr", "status": "new", "created_ts": now, "updated_ts": now})
        added += 1
    return {"added": added}


def radar_state(q):
    offer_id = int(q.get("offer_id") or 0)
    offer, card, _w = hunt.card_for(offer_id)
    if not offer:
        raise Told("That offer is gone.")
    found = hunt._hunt_row(offer_id=offer_id)
    out = {"offer": {k: offer.get(k) for k in ("id", "name", "description", "affiliate_url", "keywords")},
           "card": {k: card.get(k) for k in ("industries", "countries", "keywords", "pain_signals", "must_have", "disqualify", "category") if card.get(k)},
           "run": progress("radar"), "companies": db.scalar("SELECT COUNT(*) FROM leads WHERE domain<>''") + db.scalar("SELECT COUNT(DISTINCT domain) FROM signals WHERE domain<>''")}
    if found:
        out["match"] = {"ts": found["ts"], "status": found["status"], "note": found["note"], "funnel": found["funnel"], "dropped": found["dropped"],
                        "rows": [{k: r.get(k) for k in ("domain", "name", "email", "email_source", "email_confidence", "country", "industry", "score", "rank", "why", "blockers", "pass", "tools")} for r in found["rows"]]}
        for r in out["match"]["rows"]:
            if r["email_source"] == "guess":  # made up from the name of the site: it would bounce
                r["email"] = ""
    return out


def radar_card(q):
    card = {k: [str(v)[:120] for v in q["card"][k]][:40] for k in ("industries", "countries", "keywords", "must_have", "disqualify") if isinstance((q.get("card") or {}).get(k), list)}
    done = hunt.save_card(int(q["offer_id"]), card)
    if not done.get("ok"):
        raise Told(done["error"])
    return {}


def work_radar(p, offer_id):
    done = hunt.start(int(offer_id), pull_n=5000, keep_n=200)
    if not done.get("ok"):
        raise Told(done["error"])
    while hunt.RUN["running"]:
        p.save(note=hunt.RUN["phase"], done=int(hunt.RUN["progress"] * 100), total=100)
        time.sleep(1)
    if hunt.RUN.get("error"):
        raise Told(hunt.RUN["error"])


# ---- daily jobs -----------------------------------------------------------------------------------------------------
def jobs_ready():
    """Every job starts switched off: each downloads and stores something, so turning it on is the person's choice."""
    known = {r["key"] for r in db.rows("SELECT key FROM jobs")}
    scheduler.sync_registry()
    for row in db.rows("SELECT key FROM jobs"):
        if row["key"] not in known:
            db.execute("UPDATE jobs SET enabled=0 WHERE key=?", (row["key"],))


def jobs_list(_):
    jobs_ready()
    page_watch.ensure()
    out = []
    for j in scheduler.list_jobs():
        if j["key"] in OFF or not j["available"]:
            continue
        last = j["last_run"]
        out.append({"key": j["key"], "name": j["name"], "description": j["description"], "schedule": j["schedule"], "enabled": bool(j["enabled"]), "params": j["params"], "next": j["next_run_ts"],
                    "last": {"ts": last.get("finished_ts"), "status": last.get("status"), "summary": hunt._j(last.get("summary"), {}), "log": (last.get("log") or "")[-1500:]} if last else None, "run": progress("job-" + j["key"])})
    return {"jobs": out, "pages": db.rows("SELECT url, category, company, checked_ts, changed_ts, error FROM watched_pages ORDER BY url")}


def jobs_save(q):
    jobs_ready()
    row = db.one("SELECT * FROM jobs WHERE key=?", (str(q.get("key")),))
    if not row:
        raise Told("That job is gone.")
    change = {}
    if isinstance(q.get("enabled"), bool):
        change["enabled"] = int(q["enabled"])
    if isinstance(q.get("params"), dict):
        old = hunt._j(row["params"], {})
        change["params"] = json.dumps({**old, **{k: v for k, v in q["params"].items() if k in old}}, ensure_ascii=False)[:20000]
    if isinstance(q.get("schedule"), str):
        if not scheduler.parse_schedule(q["schedule"]):
            raise Told("Write a time such as 06:30.")
        change["schedule"] = q["schedule"]
    schedule = change.get("schedule") or row["schedule"]
    change["next_run_ts"] = scheduler.next_run_ts(schedule) if schedule else 0
    db.execute("UPDATE jobs SET %s WHERE key=?" % ", ".join(k + "=?" for k in change), [*change.values(), row["key"]])
    return {}


def work_job(p, key):
    jobs_ready()
    db.execute("UPDATE jobs SET running=0 WHERE key=?", (key,))  # one at a time is kept by finder.py
    p.save(note="Working")
    done = scheduler.run_job(key, trigger="desk")
    if not done.get("ok"):
        raise Told(done.get("error") or "It didn't finish.")
    p.save(summary=done.get("summary"))


KINDS = {"ads": "Buys Google ads", "hiring": "Hiring", "bankruptcy": "Insolvency", "new_domain": "New website", "phishing": "Phishing", "page_pricing_changed": "Prices changed", "page_careers_changed": "Jobs page changed", "page_location_changed": "Branches changed",
         "lookalike_live": "Lookalike", "lookalike_nrd": "New lookalike", "lookalike_listed": "Lookalike on a phishing list", "fake_shop": "Fake shop", "fake_shop_candidate": "Possible fake shop"}
RISK = ("phishing", "lookalike_live", "lookalike_nrd", "lookalike_listed", "fake_shop", "fake_shop_candidate")


def feed_list(q):
    kinds = [k for k in KINDS if (k in RISK) == bool(q.get("risk"))]
    kind, since = str(q.get("kind") or ""), db.now() - max(1, min(90, int(q.get("days") or 7))) * 86400
    marks = ",".join("?" * len(kinds))
    counts = {r["kind"]: r["n"] for r in db.rows(f"SELECT kind, COUNT(*) AS n FROM signals WHERE ts>=? AND kind IN ({marks}) GROUP BY kind", (since, *kinds))}
    wanted = [kind] if kind in kinds else kinds
    rows = db.rows("SELECT * FROM signals WHERE ts>=? AND kind IN (%s) ORDER BY id DESC LIMIT 5000" % ",".join("?" * len(wanted)), (since, *wanted))
    known = daily.active_offers()
    out = []
    for row in rows:
        best = daily.best_offer(row, known) if known and not q.get("risk") else None
        out.append({"id": row["id"], "ts": row["ts"], "kind": row["kind"], "domain": row["domain"], "company": row["company"], "title": row["title"], "url": re.sub(r"#\d+$", "", row["source_url"]),
                    "detail": hunt._j(row["payload"], {}).get("change") or hunt._j(row["payload"], {}).get("reason") or hunt._j(row["payload"], {}).get("location") or "",
                    "offer": best["name"] if best else "", "fit": best["fit"] if best else 0, "matched": best["matched"] if best else []})
    out.sort(key=lambda r: (-r["fit"], -r["id"]))
    return {"rows": out[:1000], "total": len(out), "counts": counts, "labels": KINDS}


def pages_add(q):
    page_watch.ensure()
    added = known = 0
    for value in q.get("urls") or []:
        url = str(value).strip()
        url = url if re.match(r"https?://", url, re.I) else "https://" + url
        if len(url) > 500 or not net.domain_of(url):
            continue
        known += 1
        added += db.execute("INSERT OR IGNORE INTO watched_pages (url, category, company) VALUES (?,?,?)", (url, page_watch.category_of(url), net.domain_of(url))).rowcount
    if not known:
        raise Told("Paste the address of a page, such as firma.sk/cennik.")
    return {"added": added}


def pages_remove(q):
    db.execute("DELETE FROM watched_pages WHERE url=?", (str(q.get("url")),))
    return {}


# ---- brands and fake shops ------------------------------------------------------------------------------------------
def brands_list(_):
    return {"brands": brands.list_brands(), "run": progress("job-brand_watch"), "sweep": progress("sweep"), "serper": bool(config.load_settings()["connectors"].get("serper_key"))}


def brands_add(q):
    added = brands.import_text(str(q.get("text") or "")[:50000])
    if not added:
        raise Told("Write a brand and its website on each line, such as: Firma Vzor, firma-vzor.sk. One that's watched already isn't added twice.")
    return {"added": added}


def brands_remove(q):
    db.execute("DELETE FROM brands WHERE id=?", (int(q["id"]),))
    return {}


def work_sweep(p, brand_id):
    brand = db.one("SELECT * FROM brands WHERE id=?", (int(brand_id),))
    if not brand:
        raise Told("That brand is gone.")
    p.save(note="Looking through certificates")
    found, trouble = 0, []
    own = [brand["domain"]]
    try:
        found += osint.discover(brand["name"], own=own)["count"]
    except Exception as exc:  # noqa: BLE001 - crt.sh is often busy
        trouble.append("The certificate list didn't answer (%s)." % str(exc)[:80])
    if config.load_settings()["connectors"].get("serper_key"):
        p.save(note="Searching Google")
        try:
            found += len(dorks.sweep(brand["name"], own_domains=own)["candidates"])
        except Exception as exc:  # noqa: BLE001
            trouble.append("Google search didn't work (%s)." % str(exc)[:80])
    p.save(found=found, note=" ".join(trouble))


# ---- emails, Hunter and Manyreach -----------------------------------------------------------------------------------
def emails_check(q):
    asked = [str(e).strip().lower()[:254] for e in (q.get("emails") or [])[:50]]
    sender = config.load_settings().get("contact_email") or ""
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]{2,}", sender):
        sender = str(q.get("from") or "") or "postmaster@example.com"
    by_domain = {}
    for email in asked:
        by_domain.setdefault(email.rpartition("@")[2], []).append(email)

    def one_server(emails):
        done = []
        if "." in emails[0].rpartition("@")[2] and verify.mx_lookup(emails[0].rpartition("@")[2])[1] == "unknown":
            return [{"email": e, "status": "unknown", "detail": "Its domain didn't answer. Try again later.", "asked": False} for e in emails]
        for email in emails:  # one at a time per server: many at once look like an attack
            r = verify.verify(email, {"mx": True, "smtp_probe": True}, from_addr=sender)
            asked_server = r["detail"].startswith(("Server accepted", "The mail server rejected"))
            done.append({"email": email, "status": r["status"], "detail": r["detail"], "asked": asked_server})
        # A server that takes an address nobody has says yes to anything.
        if any(r["status"] == "valid" and r["asked"] for r in done):
            domain = emails[0].rpartition("@")[2]
            hosts, _ = verify.mx_lookup(domain)
            if hosts and verify.smtp_probe(hosts[0], "no-such-person-%d@%s" % (random.randrange(10**8), domain), sender) == "accepted":
                for r in done:
                    if r["asked"] and r["status"] == "valid":
                        r.update(status="catch_all", detail="Its server accepts every address, so this one can't be told.")
        return done

    with concurrent.futures.ThreadPoolExecutor(10) as pool:
        found = {r["email"]: r for group in pool.map(one_server, by_domain.values()) for r in group}
    return {"results": [found[e] for e in dict.fromkeys(asked)]}


def hunter_domain(q):
    try:
        found = connectors.hunter_domain(domains_in(q, 1)[0])
    except Exception as exc:  # noqa: BLE001
        raise Told(str(exc)[:200])
    return {"found": found}


def manyreach_prospects(q):
    if not manyreach_api.key():
        raise Told("Add your Manyreach API key first.")
    answer = manyreach_api.prospects_page(max(1, int(q.get("page") or 1)), 1000)
    if not answer.get("ok"):
        raise Told("Manyreach said: " + str(answer.get("error"))[:200])
    items = answer["data"].get("items") or []
    rows = []
    for item in items or []:
        try:
            row = manyreach_api._prospect_row(item, db.now())
        except (TypeError, ValueError, KeyError, AttributeError):
            continue
        if row:
            rows.append({k: str(row.get(k) or "") for k in ("email", "first_name", "last_name", "company", "title", "domain", "phone", "country")})
    return {"rows": rows, "more": len(items or []) >= 1000}


def manyreach_senders(_):
    if not manyreach_api.key():
        raise Told("Add your Manyreach API key first.")
    answer, items = manyreach_api.senders()
    if not answer.get("ok"):
        raise Told("Manyreach said: " + str(answer.get("error"))[:200])
    first = lambda item, *names: next((str(item[n]) for n in names if item.get(n) not in (None, "")), "")  # noqa: E731
    return {"rows": [{"email": first(i, "email", "fromEmail", "emailAddress"), "name": first(i, "fromName", "name", "senderName"), "smtp_host": first(i, "smtpHost", "smtpServer"), "smtp_port": first(i, "smtpPort"),
                      "imap_host": first(i, "imapHost", "imapServer"), "imap_port": first(i, "imapPort"), "daily_limit": first(i, "dailyLimit", "maxPerDay", "messagesPerDay")} for i in items if isinstance(i, dict)]}


CALLS = {"settings.get": settings_get, "settings.set": settings_set, "signals.add": signals_add, "signals.list": signals_list, "signals.clear": signals_clear, "offers.list": offers_list, "offers.save": offers_save,
         "offers.delete": offers_delete, "offers.partner": offers_partner, "radar.sync": radar_sync, "radar.state": radar_state, "radar.card": radar_card, "radar.start": lambda q: {"start": "radar", "arg": str(int(q["offer_id"]))},
         "jobs.list": jobs_list, "jobs.save": jobs_save, "jobs.run": lambda q: {"start": "job", "arg": str(q.get("key"))}, "feed.list": feed_list, "pages.add": pages_add, "pages.remove": pages_remove,
         "brands.list": brands_list, "brands.add": brands_add, "brands.remove": brands_remove, "brands.sweep": lambda q: {"start": "sweep", "arg": str(int(q["id"]))}, "emails.check": emails_check, "hunter.domain": hunter_domain,
         "manyreach.prospects": manyreach_prospects, "manyreach.senders": manyreach_senders, **{f"contact.{k}": v for k, v in contact.CALLS.items()}, **{f"files.{k}": v for k, v in files.CALLS.items()}}
WORKS = {"signals": work_signals, "radar": work_radar, "job": work_job, "sweep": work_sweep, "contact": contact.work}


def main():
    how, what, *rest = sys.argv[1:] + [""]
    db.init_db()
    contact.ensure()
    if how == "call":
        out = sys.stdout
        sys.stdout = sys.stderr  # the engine prints as it goes
        try:
            question = json.load(sys.stdin)
            answer = {"ok": True, **(CALLS[what](question) or {})}
        except (Told, contact.Told, files.Told) as exc:
            answer = {"ok": False, "error": str(exc)}
        except Exception:  # noqa: BLE001
            traceback.print_exc()
            answer = {"ok": False, "error": "Something went wrong in the lead desk. Try again."}
        json.dump(answer, out, ensure_ascii=False, default=str)
        return
    if how == "tick":
        jobs = [k for k in scheduler.due_keys() if k not in OFF] if db.one("SELECT 1 AS x FROM jobs WHERE enabled=1") else []
        print(json.dumps({"jobs": jobs, "contact": contact.due()}))
        return
    arg = rest[0] if rest else ""
    p = Progress("job-" + arg if what == "job" else what)
    try:
        WORKS[what](p, arg) if arg else WORKS[what](p)
        p.save(running=False)
    except (Told, contact.Told, files.Told) as exc:
        p.save(running=False, error=str(exc)[:400])
    except Exception as exc:  # noqa: BLE001
        traceback.print_exc()
        p.save(running=False, error="It stopped: " + (str(exc).strip().split("\n")[0] or type(exc).__name__)[:300])


if __name__ == "__main__":
    main()
