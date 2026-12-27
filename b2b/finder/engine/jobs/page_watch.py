"""Watches public pages (prices, jobs, branches) for changes. Made for the desk, in place of Lead Studio's changedetection.io."""
import json
import re

from .. import db, net, page_changes
from .base import Job

SCHEMA = ("CREATE TABLE IF NOT EXISTS watched_pages (url TEXT PRIMARY KEY, category TEXT, company TEXT DEFAULT '', "
          "text TEXT DEFAULT '', checked_ts INTEGER DEFAULT 0, changed_ts INTEGER DEFAULT 0, error TEXT DEFAULT '')")


def ensure():
    db.execute(SCHEMA)


def category_of(url):
    path = re.sub(r"^https?://[^/]+", "", url.lower())
    for category, words in page_changes.PATH_WORDS.items():
        if re.search(r"(?:^|[/_.-])(?:" + words + r")(?:$|[/_.-])", path):
            return category
    return "pricing"


def lines(html):
    """The page's readable lines, without what changes on every visit."""
    text = re.sub(r"(?is)<(script|style|noscript|svg|template)\b.*?</\1>", " ", html)
    text = net.strip_tags(re.sub(r"(?i)</?(p|div|li|tr|h[1-6]|br|section|td|a|button)\b[^>]*>", "\n\\g<0>", text).replace("\n", " \u2028 "))
    kept = [" ".join(line.split()) for line in text.split("\u2028")]
    return "\n".join(line for line in kept if len(line) > 1 and not re.fullmatch(r"[\d:.\s/-]+", line))[:200_000]


def run(ctx):
    ensure()
    pages = db.rows("SELECT * FROM watched_pages ORDER BY checked_ts LIMIT 500")
    changed = errors = 0
    for page in pages:
        ctx.check_cancel()
        now = db.now()
        try:
            new = lines(net.text(page["url"], timeout=30))
        except Exception as exc:  # noqa: BLE001 - one closed page doesn't stop the rest
            errors += 1
            db.execute("UPDATE watched_pages SET checked_ts=?, error=? WHERE url=?", (now, str(exc)[:200], page["url"]))
            continue
        difference = page_changes._excerpt(page["text"], new) if page["text"] else ""
        if difference:
            changed += 1
            ctx.add_signal(page_changes.KINDS[page["category"]], domain=page["url"], company=page["company"],
                           title="%s page changed" % page["category"].title(), source="page watch",
                           source_url="%s#%d" % (page["url"], now), payload={"change": difference})
        db.execute("UPDATE watched_pages SET text=?, checked_ts=?, error='', changed_ts=? WHERE url=?",
                   (new, now, now if difference else page["changed_ts"], page["url"]))
    return ctx.summary(ok=True, pages=len(pages), changed=changed, errors=errors)


JOBS = [Job(key="page_changes", name="Page changes", group="Signals", description="Looks at the pages you watch and says what changed.", run=run, schedule="daily 05:50", params={})]
