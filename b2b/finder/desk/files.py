"""Contact lists too big to upload: DuckDB, Parquet, CSV, JSON and SQLite files on this computer, or on Hugging Face.

DuckDB reads only the parts a search needs, so a file of many gigabytes is never loaded whole. It's opened read-only."""
import os
import re
import sqlite3
from pathlib import Path

from engine import config

ROOTS = [Path(p) for p in os.environ.get("FILES_DIR", "").split(os.pathsep) if p]
KINDS = {".duckdb": "duckdb", ".parquet": "parquet", ".csv": "csv", ".tsv": "csv", ".txt": "csv", ".jsonl": "json", ".json": "json", ".ndjson": "json", ".db": "sqlite", ".sqlite": "sqlite", ".sqlite3": "sqlite"}
MOST = 20_000


class Told(Exception):
    pass


def real(path):
    """The file, if it's one inside the folders this server was given."""
    asked = str(path or "").strip().strip('"')
    windows = re.match(r"^([a-z]):[\\/](.*)$", asked, re.I)
    if windows:  # C:\Users\… as the demo's Linux side sees it
        asked = "/mnt/%s/%s" % (windows.group(1).lower(), windows.group(2).replace("\\", "/"))
    try:
        found = Path(asked).resolve(strict=True)
    except (OSError, ValueError):
        raise Told("There's no file there. Copy its full address, such as C:\\Users\\you\\Desktop\\leads.duckdb.")
    if not any(found.is_relative_to(root.resolve()) for root in ROOTS):
        raise Told("That's outside the folders this server may read%s." % (": " + ", ".join(map(str, ROOTS)) if ROOTS else " (none are set)"))
    if found.is_file() and found.suffix.lower() not in KINDS:
        raise Told("That kind of file can't be read. It can be DuckDB, Parquet, CSV, JSON or SQLite.")
    return found


def quoted(name):
    return '"' + str(name).replace('"', '""') + '"'


def text(value):
    return "'" + str(value).replace("'", "''") + "'"


def connect(where):
    """(run a query, its tables). `where` is {"path"} or {"dataset", "file"}."""
    import duckdb
    db = duckdb.connect(config={"memory_limit": os.environ.get("FILES_MEMORY", "2GB"), "threads": "4", "temp_directory": str(Path(config.DATA_DIR) / "duck")})
    if where.get("dataset"):
        dataset, name = str(where["dataset"]).strip().strip("/"), str(where.get("file") or "").strip().strip("/")
        if not re.fullmatch(r"[\w.-]+/[\w.-]+", dataset) or not name or ".." in name:
            raise Told("Write the dataset as owner/name and choose its file.")
        load_httpfs(db)
        token = config.load_settings().get("hf_token")
        if token:
            db.execute("CREATE SECRET hf (TYPE huggingface, TOKEN %s)" % text(token))
        address, kind = "hf://datasets/%s/%s" % (dataset, name), KINDS.get(Path(name).suffix.lower())
    else:
        found = real(where.get("path"))
        address, kind = str(found), KINDS.get(found.suffix.lower())
    if kind == "sqlite" and where.get("dataset"):
        raise Told("A SQLite file can only be read from this computer. Choose a DuckDB, Parquet or CSV file.")
    if kind == "sqlite":
        lite = sqlite3.connect("file:%s?mode=ro" % address.replace("?", "%3f").replace("#", "%23"), uri=True)
        lite.create_function("has", 2, lambda value, word: value is not None and word in str(value).lower())
        names = [r[0] for r in lite.execute("SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name")]
        return lite, {n: quoted(n) for n in names}, "sqlite"
    if kind == "duckdb":
        db.execute("ATTACH %s AS f (READ_ONLY)" % text(address))
        names = [r[0] if r[1] == "main" else r[1] + "." + r[0] for r in db.execute("SELECT table_name, table_schema FROM information_schema.tables WHERE table_catalog='f' ORDER BY 1").fetchall()]
        tables = {n: "f." + ".".join(quoted(x) for x in (n.split(".", 1) if "." in n else ("main", n))) for n in names}
    elif kind == "parquet":
        tables = {"rows": "read_parquet(%s)" % text(address)}
    elif kind == "csv":
        tables = {"rows": "read_csv(%s, all_varchar=true, ignore_errors=true, header=true)" % text(address)}
    elif kind == "json":
        tables = {"rows": "read_json_auto(%s, ignore_errors=true)" % text(address)}
    else:
        raise Told("That kind of file can't be read. It can be DuckDB, Parquet, CSV or JSON.")
    return db, tables, "duckdb"


def load_httpfs(db):
    """DuckDB's part for reading from the web, from its own package rather than fetched when first needed."""
    import duckdb_extension_httpfs
    found = next(Path(duckdb_extension_httpfs.__path__[0]).rglob("httpfs.duckdb_extension"))
    db.execute("LOAD " + text(found))


def explain(exc):
    said = str(exc).split("\n")[0][:220]
    if re.search(r"401|403|[Uu]nauthor|[Ff]orbidden|restricted", said):
        return "Hugging Face won't open it without a token that may read it. Add one below."
    if "404" in said:
        return "Hugging Face has no such file."
    return "It couldn't be read: " + said


def columns_of(con, source, kind):
    if kind == "sqlite":
        return [r[0] for r in con.execute("SELECT * FROM %s LIMIT 0" % source).description]
    return [r[0] for r in con.execute("DESCRIBE SELECT * FROM %s" % source).fetchall()]


def guarded(work):
    def run(q):
        try:
            return work(q)
        except Told:
            raise
        except Exception as exc:  # noqa: BLE001 - DuckDB's own words say what's wrong with the file
            raise Told(explain(exc))
    return run


@guarded
def look(q):
    con, tables, kind = connect(q)
    out = []
    for name, source in list(tables.items())[:50]:
        try:
            out.append({"name": name, "columns": columns_of(con, source, kind)[:200]})
        except Exception:  # noqa: BLE001 - a broken view
            continue
    if not out:
        raise Told("There are no tables in it.")
    return {"tables": out}


@guarded
def search(q):
    """Rows where every filter is met. Values are always parameters; columns must be the table's own."""
    con, tables, kind = connect(q)
    source = tables.get(str(q.get("table")))
    if not source:
        raise Told("Choose a table.")
    known = columns_of(con, source, kind)
    shown = [c for c in q.get("columns") or known if c in known][:60] or known[:60]
    tests, given = [], []
    for f in (q.get("filters") or [])[:10]:
        column, how, value = f.get("column"), f.get("how"), str(f.get("value") or "").strip()
        if column not in known:
            continue
        cast = "CAST(%s AS VARCHAR)" % quoted(column)
        if how == "filled":
            tests.append("%s IS NOT NULL AND %s <> ''" % (cast, cast))
        elif value and how == "is":
            tests.append("lower(%s) = ?" % cast)
            given.append(value.lower())
        elif value:
            words = [w.strip().lower() for w in value.split(",") if w.strip()][:20]
            tests.append("(" + " OR ".join(["has(%s, ?)" % cast if kind == "sqlite" else "contains(lower(%s), ?)" % cast] * len(words)) + ")")
            given += words
    limit, offset = max(1, min(MOST, int(q.get("limit") or 100))), max(0, int(q.get("offset") or 0))
    rows = con.execute("SELECT %s FROM %s%s LIMIT %d OFFSET %d" % (", ".join(quoted(c) for c in shown), source, " WHERE " + " AND ".join(tests) if tests else "", limit, offset), given).fetchall()
    return {"columns": shown, "rows": [["" if v is None else str(v)[:2000] for v in row] for row in rows], "more": len(rows) == limit}


def here(_):
    """Whether files on this computer can be read, and Hugging Face without a token."""
    return {"roots": [str(r) for r in ROOTS], "hf_token": bool(config.load_settings().get("hf_token"))}


CALLS = {"here": here, "look": look, "search": search}
