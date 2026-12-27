"""Website contact: opens a company's site, finds its form, notes one thing worth fixing, and drafts a message.

Nothing is sent until a person approves it. One message a site, ever. Where a site has a captcha, or asks for something
only a person can answer, it isn't tried: the site goes on the list to do by hand."""
import json
import re
import time
from pathlib import Path

from engine import config, db, formout, net, sitescan


class Told(Exception):
    pass


STATES = ("new", "ready", "approved", "sent", "unsure", "manual", "failed", "nothing", "skipped")
MOST_A_DAY = 50
LANGS = ("sk", "cs", "en", "de")
SHOTS = Path(config.DATA_DIR) / "shots"
# Faults that anyone can check for themselves, the ones that matter most first. Not among them: missing analytics or
# pixels (often only waiting for cookie consent) and a missing form (this is written through it).
WORTH = ("https", "mobile", "speed", "weight", "description", "title", "images", "stale")


def ensure():
    db.execute("CREATE TABLE IF NOT EXISTS contact_sites (domain TEXT PRIMARY KEY, company TEXT DEFAULT '', status TEXT DEFAULT 'new', url TEXT DEFAULT '', form_url TEXT DEFAULT '', lang TEXT DEFAULT '', finding TEXT DEFAULT '', "
               "subject TEXT DEFAULT '', message TEXT DEFAULT '', edited INTEGER DEFAULT 0, note TEXT DEFAULT '', shot INTEGER DEFAULT 0, findings TEXT DEFAULT '[]', fields TEXT DEFAULT '[]', added_ts INTEGER DEFAULT 0, sent_ts INTEGER DEFAULT 0)")


def options(settings):
    o = {"daily": 10, "from_hour": 8, "to_hour": 18, "weekends": False, "open_with_fault": True, "offer": {}, "link": "", "partner": False}
    o.update({k: v for k, v in (settings.get("contact") or {}).items() if k in o})
    return o


def clean_options(o):
    hour = lambda v, d: v if isinstance(v, int) and 0 <= v <= 24 else d  # noqa: E731
    link = str(o.get("link") or "").strip()[:500]
    if link and not re.match(r"https?://", link, re.I):
        link = "https://" + link
    return {"daily": max(1, min(MOST_A_DAY, int(o.get("daily") or 10))), "from_hour": hour(o.get("from_hour"), 8), "to_hour": hour(o.get("to_hour"), 18), "weekends": o.get("weekends") is True,
            "open_with_fault": o.get("open_with_fault") is not False, "offer": {k: str((o.get("offer") or {}).get(k) or "").strip()[:600] for k in LANGS}, "link": link, "partner": o.get("partner") is True}


# ---- the message ----------------------------------------------------------------------------------------------------
FAULTS = {
    "sk": {"https": "stránka beží bez HTTPS, takže prehliadač pri nej ukazuje „Nezabezpečené“", "mobile": "na mobile je stránka o {overflow} bodov širšia než displej, takže sa musí posúvať do strany", "speed": "hlavný obsah sa pri našom meraní zobrazil až po {seconds} s, Google odporúča do 2,5 s",
           "weight": "úvodná stránka má {mb} MB, čo je na mobilné dáta veľa", "description": "chýba popis stránky, ktorý Google ukazuje pod názvom vo výsledkoch", "title": "názov stránky vo výsledkoch Googlu má {title_len} znakov (vhodné je 15 až 65)",
           "images": "z {imgCount} obrázkov sú len {imgModern} v úspornom formáte WebP alebo AVIF", "stale": "v pätičke je ešte rok {year}"},
    "cs": {"https": "stránka běží bez HTTPS, takže u ní prohlížeč ukazuje „Nezabezpečeno“", "mobile": "na mobilu je stránka o {overflow} bodů širší než displej, takže se musí posouvat do strany", "speed": "hlavní obsah se při našem měření zobrazil až po {seconds} s, Google doporučuje do 2,5 s",
           "weight": "úvodní stránka má {mb} MB, což je na mobilní data hodně", "description": "chybí popis stránky, který Google ukazuje pod názvem ve výsledcích", "title": "název stránky ve výsledcích Googlu má {title_len} znaků (vhodné je 15 až 65)",
           "images": "z {imgCount} obrázků je jen {imgModern} v úsporném formátu WebP nebo AVIF", "stale": "v patičce je ještě rok {year}"},
    "en": {"https": "the site runs without HTTPS, so browsers label it “Not secure”", "mobile": "on a phone the page is {overflow} pixels wider than the screen, so it has to be scrolled sideways", "speed": "the main content took {seconds} s to appear when we measured it; Google recommends under 2.5 s",
           "weight": "the home page is {mb} MB, which is a lot on mobile data", "description": "the page has no description, the text Google shows under its name in results", "title": "the page's name in Google results is {title_len} characters long (15 to 65 works best)",
           "images": "only {imgModern} of {imgCount} images use the smaller WebP or AVIF formats", "stale": "the footer still says {year}"},
    "de": {"https": "die Seite läuft ohne HTTPS, der Browser zeigt deshalb „Nicht sicher“ an", "mobile": "auf dem Handy ist die Seite {overflow} Pixel breiter als der Bildschirm und muss seitlich verschoben werden", "speed": "der Hauptinhalt erschien bei unserer Messung erst nach {seconds} s, Google empfiehlt unter 2,5 s",
           "weight": "die Startseite ist {mb} MB groß, das ist viel für mobile Daten", "description": "es fehlt die Seitenbeschreibung, die Google in den Ergebnissen unter dem Namen zeigt", "title": "der Seitenname in den Google-Ergebnissen hat {title_len} Zeichen (gut sind 15 bis 65)",
           "images": "nur {imgModern} von {imgCount} Bildern nutzen das kleinere Format WebP oder AVIF", "stale": "in der Fußzeile steht noch das Jahr {year}"},
}
TEXT = {
    "sk": {"subject": "Otázka k {domain}", "fault_subject": "{domain} – postreh k stránke", "hello": "Dobrý deň,", "fault": "pozreli sme si vašu stránku {domain} a všimli sme si jednu vec: {fault}.", "partner": "(partnerský odkaz: ak si službu objednáte, môžeme dostať províziu)",
           "reply": "Ak vás to zaujíma, napíšte nám na {email}.", "stop": "Ak si ďalšie správy neželáte, stačí odpísať „stop“ a už sa neozveme.", "bye": "S pozdravom"},
    "cs": {"subject": "Dotaz k {domain}", "fault_subject": "{domain} – postřeh ke stránce", "hello": "Dobrý den,", "fault": "podívali jsme se na vaši stránku {domain} a všimli jsme si jedné věci: {fault}.", "partner": "(partnerský odkaz: pokud si službu objednáte, můžeme dostat provizi)",
           "reply": "Pokud vás to zajímá, napište nám na {email}.", "stop": "Pokud si další zprávy nepřejete, stačí odepsat „stop“ a už se neozveme.", "bye": "S pozdravem"},
    "en": {"subject": "A question about {domain}", "fault_subject": "Something we noticed on {domain}", "hello": "Hello,", "fault": "we looked at your site {domain} and noticed one thing: {fault}.", "partner": "(partner link: we may earn a commission if you sign up)",
           "reply": "If this interests you, write to us at {email}.", "stop": "If you'd rather not hear from us, reply “stop” and we won't write again.", "bye": "Best regards"},
    "de": {"subject": "Frage zu {domain}", "fault_subject": "Eine Beobachtung zu {domain}", "hello": "Guten Tag,", "fault": "wir haben uns Ihre Seite {domain} angesehen und eine Sache bemerkt: {fault}.", "partner": "(Partnerlink: Bei einer Bestellung erhalten wir eventuell eine Provision)",
           "reply": "Wenn Sie das interessiert, schreiben Sie uns an {email}.", "stop": "Wenn Sie keine weiteren Nachrichten möchten, antworten Sie einfach mit „Stopp“.", "bye": "Mit freundlichen Grüßen"},
}


def language(domain, html):
    end = domain.rsplit(".", 1)[-1]
    by_page = re.search(r"<html[^>]*\blang=[\"']?([a-z]{2})", html or "", re.I)
    lang = (by_page.group(1).lower() if by_page else "") or {"sk": "sk", "cz": "cs", "de": "de", "at": "de"}.get(end, "en")
    return lang if lang in LANGS else "en"


def missing(settings):
    o = options(settings)
    if not settings.get("contact_email") or not (settings.get("company_name") or settings.get("sender_name")):
        return "Fill in who the messages are from first: your company and an email address."
    if not any(o["offer"].values()):
        return "Write what you offer first."
    return ""


def compose(domain, lang, scan, settings):
    """The message, or what's missing for one. Only true, checkable things: the fault as measured, and who's writing."""
    o, t = options(settings), TEXT[lang]
    # An offer is only written in the site's own language if there is one: it's never machine-translated unseen.
    offer = o["offer"].get(lang) or ""
    if not offer:
        return None, "You haven't written your offer in this site's language (%s)." % {"sk": "Slovak", "cs": "Czech", "en": "English", "de": "German"}[lang]
    metrics = dict(scan.get("metrics") or {})
    metrics.update(overflow=metrics.get("overflow") or 0, seconds=("%.1f" % ((metrics.get("lcp") or 0) / 1000)).replace(".", "." if lang == "en" else ","), mb=("%.1f" % ((metrics.get("kb") or 0) / 1024)).replace(".", "." if lang == "en" else ","))
    found = {f["key"] for f in scan.get("findings") or []}
    serious = {"speed": (metrics.get("lcp") or 0) > 4000, "weight": (metrics.get("kb") or 0) > 5000, "mobile": metrics["overflow"] > 30, "title": (metrics.get("title_len") or 0) > 0, "images": (metrics.get("imgCount") or 0) >= 10}
    key = next((k for k in WORTH if k in found and serious.get(k, True)), "") if o["open_with_fault"] else ""
    link = "\n".join(x for x in (o["link"], t["partner"] if o["partner"] else "") if x) if o["link"] else ""
    who = "\n".join(dict.fromkeys(x for x in (settings.get("sender_name"), settings.get("company_name"), settings.get("phone")) if x))
    parts = [t["hello"], t["fault"].format(domain=domain, fault=FAULTS[lang][key].format(**metrics)) if key else "", offer, link, t["reply"].format(email=settings["contact_email"]), t["stop"], t["bye"] + "\n" + who]
    return {"finding": key, "subject": t["fault_subject" if key else "subject"].format(domain=domain), "message": "\n\n".join(p for p in parts if p)}, ""


# ---- the site -------------------------------------------------------------------------------------------------------
LAST = re.compile(r"(last|surname|family|priezvisk|p[rř][ií]jmen|nachname)", re.I)
CONTACT = re.compile(r"kontakt|contact|impressum|imprint", re.I)


def form_on(page):
    """The contact form on this page: (what to fill, why it's for a person instead)."""
    probe = page.evaluate(formout.PROBE_JS)
    plan = formout.plan_fields(probe)
    if not plan:
        return None, ""
    if probe.get("captcha"):
        return plan, "It has a captcha."
    known = {f["i"]: f for f in plan["fields"]}
    fields = []
    for f in plan["form"]["fields"]:
        if f.get("hidden") or f["type"] in ("hidden", "submit", "button", "image", "reset"):
            continue  # a hidden box is often a trap for robots; a person wouldn't fill it either
        role = known[f["i"]]["role"] if f["i"] in known else "other"
        words = " ".join((f["name"], f["id"], f["label"], f["placeholder"]))
        if f["type"] in ("checkbox", "radio"):
            role = "consent" if f["type"] == "checkbox" and f["required"] else "leave"
        elif f["type"] == "file" or f["tag"] == "select":
            role = "other"
        elif role == "name":
            others = [" ".join((g["name"], g["id"], g["label"], g["placeholder"])) for g in plan["form"]["fields"] if g["i"] != f["i"] and g["i"] in known and known[g["i"]]["role"] == "name"]
            role = "last" if LAST.search(words) and others else "first" if any(LAST.search(o) for o in others) else "name"
        if role in ("other", "leave", "search", "hidden"):
            if f["required"] and role != "leave":
                return plan, "Its form asks for something only you can answer%s." % (": " + (f["label"] or f["placeholder"] or f["name"])[:60].strip(" *:") if (f["label"] or f["placeholder"] or f["name"]) else "")
            continue
        fields.append({"i": f["i"], "role": role, "required": bool(f["required"])})
    plan["fields"] = fields
    return plan, ""


def look(browser, domain):
    """One visit: the scan with its picture, then the contact form."""
    scan = sitescan._scan(browser, domain, str(SHOTS))
    ctx = sitescan.new_context(browser)
    try:
        page = ctx.new_page()
        page.goto(scan["url"], wait_until="domcontentloaded", timeout=25000)
        page.wait_for_timeout(900)
        html = page.content()
        plan, why = form_on(page)
        if not plan:
            own = net.domain_of(page.url)
            links = page.eval_on_selector_all("a[href]", "els => els.slice(0, 500).map(a => [a.href, (a.innerText || '').slice(0, 80)])")
            ranked = sorted({h.split("#")[0]: (2 if CONTACT.search(h) else 1 if CONTACT.search(t) else 0) for h, t in links if h.startswith("http") and net.domain_of(h) == own}.items(), key=lambda x: (-x[1], len(x[0])))
            for url in [u for u, rank in ranked if rank][:4]:
                try:
                    page.goto(url, wait_until="domcontentloaded", timeout=25000)
                    page.wait_for_timeout(700)
                    plan, why = form_on(page)
                except Exception:  # noqa: BLE001 - a dead link
                    continue
                if plan:
                    break
        return scan, html, plan, why, page.url
    finally:
        ctx.close()


SENT = re.compile(r"[ďd]akujeme|[ďd]akujem|d[eě]kujeme|d[eě]kuji|thank you|thanks for|message (has been |was )?sent|sent successfully|(bola|byla|[uú]spe[sš]n[eě]) (odoslan|odesl[aá]n)|odoslan[aáeý]|odesl[aá]n[aoy]|erfolgreich|vielen dank", re.I)
WRONG = re.compile(r"povinn|required|invalid|neplatn|nespr[aá]vn|please (fill|enter|check)|vypl[nň]te|pflichtfeld|error|chyba|nepodarilo|nepoda[rř]ilo", re.I)


def values(settings, row):
    name = settings.get("sender_name") or settings.get("company_name") or ""
    first, _, last = name.partition(" ")
    return {"name": name, "first": first, "last": last or first, "email": settings["contact_email"], "phone": settings.get("phone") or "", "company": settings.get("company_name") or name, "subject": row["subject"], "message": row["message"], "consent": True}


def deliver(browser, row, settings):
    """Fills the form and sends it: (state, note)."""
    ctx = sitescan.new_context(browser)
    try:
        page = ctx.new_page()
        page.goto(row["form_url"], wait_until="domcontentloaded", timeout=30000)
        page.wait_for_timeout(1500)
        plan, why = form_on(page)
        if why:
            return "manual", why
        if not plan:
            return "failed", "The form isn't there any more."
        v = values(settings, row)
        for f in plan["fields"]:
            box, value = page.locator('[data-ls-f="%d"]' % f["i"]), v[f["role"]]
            if not value and f["required"]:
                return "manual", "Its form needs your %s, which isn't in your details." % f["role"]
            if f["role"] == "consent":
                box.check(timeout=5000, force=True)
            elif value:
                box.fill(value, timeout=8000)
        before = set(page.evaluate("() => document.body.innerText").splitlines())
        form = page.locator('[data-ls-f="%d"]' % plan["fields"][0]["i"]).locator("xpath=ancestor::form[1]")
        button = form.locator("button[type=submit], input[type=submit], input[type=image], button:not([type])").first
        db.execute("UPDATE contact_sites SET status='unsure', sent_ts=?, note='It was being sent when it stopped.' WHERE domain=?", (db.now(), row["domain"]))  # so a cut-off is never sent twice
        if button.count():
            button.click(timeout=10000)
        else:
            form.evaluate("f => f.requestSubmit ? f.requestSubmit() : f.submit()")
        for _ in range(12):
            page.wait_for_timeout(1000)
            if page.locator(".g-recaptcha-bubble-arrow, iframe[title*='challenge']").count():
                return "manual", "A captcha came up when it was being sent."
            try:
                new = "\n".join(line for line in page.evaluate("() => document.body ? document.body.innerText : ''").splitlines() if line not in before)
            except Exception:  # noqa: BLE001 - it's moving to the next page
                continue
            if SENT.search(new) or (page.url != row["form_url"] and re.search(r"thank|dakuj|dekuj|success|odoslan|odeslan|danke", page.url, re.I)):
                return "sent", "The site said thank you."
            if WRONG.search(new):
                return "failed", "The site didn't accept it: " + next(line for line in new.splitlines() if WRONG.search(line)).strip()[:160]
        return "unsure", "It was sent, but the site didn't say whether it arrived."
    finally:
        ctx.close()


# ---- how it goes along ----------------------------------------------------------------------------------------------
def room(settings):
    """How many can still go out today, and whether it's the time for it."""
    o, now = options(settings), time.localtime()
    midnight = int(time.mktime((now.tm_year, now.tm_mon, now.tm_mday, 0, 0, 0, 0, 0, -1)))
    left = o["daily"] - db.scalar("SELECT COUNT(*) FROM contact_sites WHERE sent_ts>=? AND status IN ('sent','unsure')", (midnight,))
    return max(0, left), o["from_hour"] <= now.tm_hour < o["to_hour"] and (o["weekends"] or now.tm_wday < 5)


def due():
    if db.one("SELECT 1 AS x FROM contact_sites WHERE status='new' LIMIT 1"):
        return True
    left, open_now = room(config.load_settings())
    return bool(left and open_now and db.one("SELECT 1 AS x FROM contact_sites WHERE status='approved' LIMIT 1"))


def prepare(browser, row, settings):
    try:
        scan, html, plan, why, form_url = look(browser, row["domain"])
    except Exception as exc:  # noqa: BLE001
        return {"status": "nothing", "note": "The site didn't open (%s)." % str(exc).split("\n")[0][:100]}
    done = {"url": scan["url"], "shot": int(bool(scan.get("screenshot"))), "findings": json.dumps([{k: f[k] for k in ("key", "label", "severity", "evidence")} for f in scan["findings"]], ensure_ascii=False),
            "lang": language(row["domain"], html), "company": row["company"], "form_url": form_url if plan else ""}
    from engine import qualify
    if re.search("|".join(map(re.escape, qualify.PARKED_MARKERS)), qualify._fold(net.strip_tags(html))[:3000]):
        return {**done, "status": "nothing", "note": "The site is parked or not finished."}
    if not plan:
        return {**done, "status": "nothing", "note": "It has no contact form."}
    message, lacking = compose(row["domain"], done["lang"], scan, settings)
    if message:
        done.update(message)
    if why:
        return {**done, "status": "manual", "note": why}
    if lacking:
        return {**done, "status": "skipped", "note": lacking}
    return {**done, "status": "ready", "note": ""}


def write(domain, change):
    db.execute("UPDATE contact_sites SET %s WHERE domain=?" % ", ".join(k + "=?" for k in change), [*change.values(), domain])


def work(p):
    from playwright.sync_api import sync_playwright
    settings, done = config.load_settings(), 0
    with sync_playwright() as pw:
        browser = sitescan.launch(pw)
        try:
            while True:
                row = db.one("SELECT * FROM contact_sites WHERE status='new' ORDER BY added_ts, domain LIMIT 1")
                if not row:
                    break
                p.save(note="Reading " + row["domain"], done=done, total=done + db.scalar("SELECT COUNT(*) FROM contact_sites WHERE status='new'"))
                write(row["domain"], prepare(browser, row, settings))
                done += 1
            while True:
                settings = config.load_settings()
                left, open_now = room(settings)
                row = db.one("SELECT * FROM contact_sites WHERE status='approved' ORDER BY added_ts, domain LIMIT 1")
                if not (left and open_now and row) or missing(settings):
                    break
                p.save(note="Writing to " + row["domain"], total=0)
                try:
                    status, note = deliver(browser, row, settings)
                except Exception as exc:  # noqa: BLE001
                    now = db.one("SELECT status FROM contact_sites WHERE domain=?", (row["domain"],))["status"]
                    status, note = ("unsure" if now == "unsure" else "failed"), "It stopped: " + str(exc).split("\n")[0][:140]
                write(row["domain"], {"status": status, "note": note, "sent_ts": db.now() if status in ("sent", "unsure") else 0})
                time.sleep(float(__import__("os").environ.get("CONTACT_PAUSE", "45")))
        finally:
            browser.close()


# ---- what the page asks for -----------------------------------------------------------------------------------------
def names(q):
    return [str(d) for d in (q.get("domains") or [])][:1000]


def add(q):
    wrong = missing(config.load_settings())
    if wrong:
        raise Told(wrong)
    added = known = 0
    now = db.now()
    for item in (q.get("sites") or [])[:1000]:
        domain = net.domain_of(str(item.get("domain") or "")) or ""
        if not domain:
            continue
        if db.execute("INSERT OR IGNORE INTO contact_sites (domain, company, added_ts) VALUES (?,?,?)", (domain, str(item.get("company") or "")[:200], now)).rowcount:
            added += 1
        else:
            known += 1
    if not added and not known:
        raise Told("Write at least one website, such as firma.sk.")
    return {"added": added, "known": known, **({"start": "contact"} if added else {})}


def listing(q):
    settings = config.load_settings()
    counts = {r["status"]: r["n"] for r in db.rows("SELECT status, COUNT(*) AS n FROM contact_sites GROUP BY status")}
    state = str(q.get("state") or "ready")
    wanted = {"sent": ("sent", "unsure"), "waiting": ("approved",), "other": ("nothing", "failed", "skipped")}.get(state, (state,))
    rows = db.rows("SELECT * FROM contact_sites WHERE status IN (%s) ORDER BY CASE WHEN sent_ts>0 THEN -sent_ts ELSE added_ts END, domain LIMIT 500" % ",".join("?" * len(wanted)), wanted)
    for r in rows:
        r["findings"] = json.loads(r["findings"])
        r.pop("fields")
    left, open_now = room(settings)
    from . import desk
    return {"rows": rows, "counts": counts, "left": left, "open": open_now, "options": options(settings), "missing": missing(settings), "run": desk.progress("contact")}


def save(q):
    subject, message = str(q.get("subject") or "").strip()[:200], str(q.get("message") or "").strip()[:4000]
    if not message:
        raise Told("The message is empty.")
    db.execute("UPDATE contact_sites SET subject=?, message=?, edited=1 WHERE domain=? AND status IN ('ready','approved','manual')", (subject, message, str(q.get("domain"))))
    return {}


def move(to, only):
    def do(q):
        n = 0
        for domain in names(q):
            n += db.execute("UPDATE contact_sites SET status=?, sent_ts=CASE WHEN ?='sent' THEN ? ELSE sent_ts END, note=CASE WHEN ?='sent' THEN 'You sent it yourself.' ELSE note END WHERE domain=? AND status IN (%s)" % ",".join("?" * len(only)), (to, to, db.now(), to, domain, *only)).rowcount
        return {"moved": n, **({"start": "contact"} if to in ("approved", "new") and n else {})}
    return do


def rewrite(_):
    """Drafts nobody has touched, again with today's settings."""
    settings = config.load_settings()
    for row in db.rows("SELECT * FROM contact_sites WHERE edited=0 AND (status IN ('ready','manual') OR (status='skipped' AND form_url<>''))"):
        db.execute("UPDATE contact_sites SET status='new' WHERE domain=?", (row["domain"],))
    if missing(settings):
        raise Told(missing(settings))
    return {"start": "contact"}


def shot(q):
    path = SHOTS / (re.sub(r"[^a-z0-9.-]", "_", str(q.get("domain") or "").lower()) + ".png")
    if not path.is_file():
        raise Told("There's no picture of it.")
    import base64
    return {"png": base64.b64encode(path.read_bytes()).decode()}


CALLS = {"add": add, "list": listing, "save": save, "approve": move("approved", ("ready",)), "unapprove": move("ready", ("approved",)), "skip": move("skipped", ("ready", "approved", "manual")), "done": move("sent", ("manual",)),
         "again": move("new", ("failed", "nothing", "skipped")), "rewrite": rewrite, "shot": shot, "run": lambda q: {"start": "contact"}}
