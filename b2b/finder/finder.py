#!/usr/bin/env python3
"""The lead finder and the lead desk (desk/) behind AgentSDR. Only AgentSDR talks to it: every request is signed with the
SUITE_SECRET both hold, and it has no pages of its own. Python's own library only; the finder is a program it runs.
"""
import hashlib
import hmac
import json
import os
import re
import signal
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = Path(os.environ.get("FINDER_DATA", "/data"))
SECRET = os.environ.get("SUITE_SECRET", "")
PATH = re.compile(r"/([0-9a-f-]{36})/(state|save|install|run|stop|forget|desk/[a-z.]{3,40})")
LARGEST = 5_000_000  # a page of companies to match

FIELDS = ("ai_model", "llm_api_key", "llm_api_base", "bettercontact_api_key", "product_docs", "campaign_target", "max_per_company")
HIDDEN = ("llm_api_key", "bettercontact_api_key")
NEEDED = ("ai_model", "llm_api_key", "bettercontact_api_key", "product_docs", "campaign_target")


class Finder:
    """One business's search: its settings, keys and the people found so far, in a folder of its own.

    OpenOutreach's finding half (its openoutfind package): describe what you sell and to whom, get people who fit with
    the reason each does. Its sending half isn't used: AgentSDR sends. It's told no operator email and an EU country, so
    it gives nothing to its maker's shared contact store."""

    def __init__(self, business):
        self.dir = DATA / business
        self.lock = threading.Lock()
        self.proc = None
        self.state = {"running": False, "what": "", "log": [], "error": ""}

    def config(self):
        try:
            return json.loads((self.dir / "config.json").read_text("utf-8"))
        except (OSError, ValueError):
            return {}

    def public(self):
        c = self.config()
        return {**{k: c.get(k, "") for k in FIELDS if k not in HIDDEN}, **{"has_" + k: bool(c.get(k)) for k in HIDDEN}}

    def save(self, given):
        c = self.config()
        for k in FIELDS:
            v = given.get(k)
            if isinstance(v, str) and len(v) <= 20000 and (v.strip() or k not in HIDDEN):  # a key left empty stays as it was
                c[k] = v.strip()
        self.dir.mkdir(parents=True, exist_ok=True)
        f = self.dir / "config.json"
        f.touch(mode=0o600, exist_ok=True)
        f.write_text(json.dumps(c, ensure_ascii=False), "utf-8")

    def program(self):
        for p in (os.environ.get("OUTFIND", ""), str(DATA / "venv/bin/outfind")):
            if p and Path(p).exists():
                return p
        return None

    def leads(self):
        rows = {}
        try:
            with open(self.dir / "leads.jsonl", encoding="utf-8") as f:
                for line in f:
                    try:
                        r = json.loads(line)
                        if "error" in r:
                            continue
                        rows[str(r.get("lead_id") or r.get("linkedin_url") or len(rows))] = r
                    except ValueError:
                        pass
        except OSError:
            pass
        return list(rows.values())

    def start(self, what, work):
        with self.lock:
            if self.state["running"]:
                return False
            self.state = {"running": True, "what": what, "log": [], "error": ""}
        threading.Thread(target=self._guard, args=(work,), daemon=True).start()
        return True

    def _guard(self, work):
        try:
            work()
        except Exception as e:  # noqa: BLE001 - shown on the page
            self.state["error"] = str(e)[:500]
        finally:
            self.proc = None
            self.state["running"] = False

    def _say(self, line):
        secrets_ = [v for k, v in self.config().items() if k in HIDDEN and v]
        for s in secrets_:
            line = line.replace(s, "•••")
        self.state["log"] = [*self.state["log"], re.sub(r"\x1b\[[0-9;]*m", "", line).rstrip()[:400]][-60:]

    def _spawn(self, cmd, env, out=None):
        self.proc = subprocess.Popen(cmd, cwd=self.dir, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace")
        t = threading.Thread(target=lambda: [self._say(x) for x in self.proc.stderr], daemon=True)
        t.start()
        for line in self.proc.stdout:
            if out:
                out(line)
            else:
                self._say(line)
        code = self.proc.wait()
        t.join(5)
        return code

    def install(self):
        """Where it isn't built in (the demo): puts it in its own folder, about 1 GB."""
        def work():
            self.dir.mkdir(parents=True, exist_ok=True)
            env = {**os.environ}
            env.pop("SUITE_SECRET", None)
            if self._spawn([sys.executable, "-m", "venv", str(DATA / "venv")], env):
                raise RuntimeError("Python couldn't make a folder for it.")
            if self._spawn([str(DATA / "venv/bin/pip"), "install", "--no-input", "--disable-pip-version-check", "-r", str(HERE / "requirements.txt")], env):
                raise RuntimeError("It couldn't be downloaded. Is this computer online?")
        return self.start("install", work)

    def run(self, count, emails):
        c, program = self.config(), self.program()
        if not program:
            return "The finder isn't installed yet."
        missing = [k for k in NEEDED if not c.get(k)]
        if missing:
            return "Fill in the settings first."

        def work():
            env = {k: v for k, v in os.environ.items() if k in ("PATH", "LANG", "LC_ALL", "HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "SSL_CERT_FILE", "REQUESTS_CA_BUNDLE")}
            env.update(HOME=str(self.dir), NO_COLOR="1", PYTHONUNBUFFERED="1", OPENOUTFIND_DB=str(self.dir / "db.sqlite3"), OPENOUTFIND_OPERATOR_COUNTRY="SK")
            env.update({"OPENOUTFIND_" + k.upper(): c[k] for k in FIELDS if c.get(k)})
            with open(self.dir / "leads.jsonl", "a", encoding="utf-8") as f:
                def keep(line):
                    if line.lstrip().startswith("{"):
                        f.write(line)
                        f.flush()
                code = self._spawn([program, "find", str(count), *(["emails"] if emails else []), "--json", "--new"], env, keep)
            if code:
                said = [x for x in self.state["log"] if "error" in x.lower()]
                text = said[-1] if said else "It stopped before it was done. See its notes below."
                try:
                    text = json.loads(text)["error"]["message"]
                except (ValueError, KeyError, TypeError):
                    pass
                raise RuntimeError(text)
        return None if self.start("find", work) else "It's already running."

    def stop(self):
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()


class Desk:
    """One business's lead desk (desk/): contact forms, buying signals, offers, daily jobs, brands, email checks and big
    files. Each question is a program of its own in the business's folder, so nothing is shared between businesses."""

    def __init__(self, business):
        self.dir = DATA / business / "desk"
        self.lock = threading.Lock()
        self.going = {}

    def env(self):
        keep = ("PATH", "LANG", "LC_ALL", "HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "SSL_CERT_FILE", "REQUESTS_CA_BUNDLE", "LD_LIBRARY_PATH", "PYTHONPATH", "TZ",
                "BROWSER_PATH", "PLAYWRIGHT_BROWSERS_PATH", "PLAYWRIGHT_NODEJS_PATH", "FILES_DIR", "FILES_MEMORY", "CONTACT_PAUSE", "DESK_ALLOW_PRIVATE")
        return {**{k: v for k, v in os.environ.items() if k in keep}, "HOME": str(self.dir), "LS_DATA": str(self.dir), "PYTHONUNBUFFERED": "1", "PYTHONDONTWRITEBYTECODE": "1"}

    def program(self, *words):
        return [os.environ.get("DESK_PYTHON") or sys.executable, "-m", "desk.desk", *words]

    def call(self, action, raw):
        self.dir.mkdir(parents=True, exist_ok=True)
        try:
            done = subprocess.run(self.program("call", action), input=raw or b"{}", capture_output=True, cwd=HERE, env=self.env(), timeout=170)
            answer = json.loads(done.stdout)
        except subprocess.TimeoutExpired:
            return {"ok": False, "error": "That took too long. Ask for less at a time."}
        except ValueError:
            print("desk", action, done.stderr.decode("utf-8", "replace")[-2000:], file=sys.stderr, flush=True)
            return {"ok": False, "error": "The lead desk didn't answer. Try again."}
        if done.stderr and answer.get("error", "").startswith("Something went wrong"):
            print("desk", action, done.stderr.decode("utf-8", "replace")[-2000:], file=sys.stderr, flush=True)
        if answer.get("start"):
            answer["started"] = self.work(answer.pop("start"), answer.pop("arg", ""))
        return answer

    def work(self, kind, arg=""):
        """Starts something longer, once at a time for each kind."""
        name = kind + ("-" + arg if kind == "job" else "")
        with self.lock:
            if name in self.going and self.going[name].poll() is None:
                return False
            with open(self.dir / f"{kind}.log", "ab") as log:
                if log.tell() > 1_000_000:
                    log.truncate(0)
                self.going[name] = subprocess.Popen(self.program("work", kind, *([arg] if arg else [])), cwd=HERE, env=self.env(), stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True)
        return True

    def tick(self):
        try:
            due = json.loads(subprocess.run(self.program("tick"), capture_output=True, cwd=HERE, env=self.env(), timeout=60).stdout.splitlines()[-1])
        except (subprocess.TimeoutExpired, ValueError, IndexError):
            return
        if due["contact"]:
            self.work("contact")
        for key in due["jobs"][:1]:  # one after another: they share a store
            if not any(n.startswith("job-") and p.poll() is None for n, p in self.going.items()):
                self.work("job", key)

    def stop(self):
        for p in self.going.values():
            if p.poll() is None:
                try:
                    os.killpg(p.pid, signal.SIGTERM)
                except OSError:
                    pass


_desks = {}


def desk(business):
    with _finders_lock:
        return _desks.setdefault(business, Desk(business))


def every_minute():
    """What's due in each business: its morning jobs, and contact messages it approved."""
    while True:
        time.sleep(60)
        for folder in DATA.glob("*/desk/leadstudio.db"):
            try:
                desk(folder.parent.parent.name).tick()
            except Exception as e:  # noqa: BLE001 - one business's trouble isn't the next one's
                print("desk tick:", e, file=sys.stderr, flush=True)


_finders, _finders_lock = {}, threading.Lock()


def finder(business):
    with _finders_lock:
        return _finders.setdefault(business, Finder(business))


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "finder"
    sys_version = ""

    def log_message(self, *args):
        pass

    def json(self, data, code=200):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.json({"ok": self.path == "/health"}, 200 if self.path == "/health" else 404)

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            size = -1
        if not 0 <= size <= (LARGEST if "/desk/" in self.path else 200_000):
            self.close_connection = True
            return self.json({"ok": False, "error": "Too large."}, 413)
        raw = self.rfile.read(size)
        when, signature = self.headers.get("X-Suite-Time") or "", self.headers.get("X-Suite-Signature") or ""
        good = hmac.new(SECRET.encode(), f"finder.{when}.{self.path}.".encode() + raw, hashlib.sha256).hexdigest()
        if not when.isdigit() or abs(time.time() - int(when)) > 120 or not hmac.compare_digest(good.encode(), signature.encode()):
            return self.json({"ok": False, "error": "Not signed by this suite."}, 401)
        match = PATH.fullmatch(self.path)
        try:
            given = json.loads(raw or b"{}")
        except ValueError:
            given = None
        if not match or not isinstance(given, dict):
            return self.json({"ok": False, "error": "Not understood."}, 400)
        if match[2].startswith("desk/"):
            return self.json(desk(match[1]).call(match[2][5:], raw))
        f, what = finder(match[1]), match[2]
        if what == "state":
            return self.json({"ok": True, "config": f.public(), "installed": bool(f.program()), "state": f.state, "leads": f.leads()[-1000:]})
        if what == "save":
            f.save(given)
            return self.json({"ok": True})
        if what == "install":
            return self.json({"ok": f.install()})
        if what == "stop":
            f.stop()
            return self.json({"ok": True})
        if what == "forget":  # the people found, not the settings nor what it learned
            if f.state["running"]:
                return self.json({"ok": False, "error": "Stop it first."})
            (f.dir / "leads.jsonl").unlink(missing_ok=True)
            return self.json({"ok": True})
        count = given.get("count")
        if not isinstance(count, int) or isinstance(count, bool) or not 1 <= count <= 100:
            return self.json({"ok": False, "error": "Ask for 1 to 100 people at a time."})
        wrong = f.run(count, given.get("emails") is True)
        return self.json({"ok": not wrong, "error": wrong or ""})


def main():
    if len(SECRET) < 32:
        sys.exit("Set SUITE_SECRET (32 characters or more, the same as in AgentSDR).")
    os.umask(0o077)
    if os.environ.get("TZ_NAME"):
        os.environ["TZ"] = os.environ["TZ_NAME"]
    DATA.mkdir(parents=True, exist_ok=True)
    if ":" in os.environ.get("BIND", ""):  # "::" takes both kinds of address; Railway's private network can be IPv6 only
        ThreadingHTTPServer.address_family = socket.AF_INET6
    server = ThreadingHTTPServer((os.environ.get("BIND", "0.0.0.0"), int(os.environ.get("PORT", "8070"))), Handler)
    server.daemon_threads = True

    def leave(*_):
        threading.Thread(target=lambda: ([f.stop() for f in [*_finders.values(), *_desks.values()]], server.shutdown()), daemon=True).start()

    signal.signal(signal.SIGTERM, leave)
    signal.signal(signal.SIGINT, leave)
    threading.Thread(target=every_minute, daemon=True).start()
    print(f"Finder on port {server.server_port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
