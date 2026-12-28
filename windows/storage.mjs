/**
 * File storage for a copy that runs on one computer: the part of Supabase Storage's API the app
 * uses, with the files in a folder and who may read, add or remove one decided by the database's
 * own rules (storage.objects' policies), as on a real one. On a server, Supabase's own is used.
 *
 *   FILES_DIR   where files are kept    DB_URL   postgres://postgres:…   JWT_SECRET   PORT (18500)
 */
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import http from "node:http";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import postgres from "postgres";

const { FILES_DIR: DIR, DB_URL, JWT_SECRET: SECRET, PORT = "18500" } = process.env;
if (!DIR || !DB_URL || !SECRET) throw new Error("Set FILES_DIR, DB_URL and JWT_SECRET.");
const sql = postgres(DB_URL, { max: 6, onnotice: () => {} });

const b64 = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
const mac = (text) => createHmac("sha256", SECRET).update(text).digest("base64url");
const sign = (payload, seconds) => {
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ ...payload, iat: now, exp: now + seconds })}`;
  return `${head}.${mac(head)}`;
};
const verify = (token) => {
  const [h, p, s] = (token ?? "").split(".");
  if (!s) return null;
  const good = Buffer.from(mac(`${h}.${p}`));
  const given = Buffer.from(s);
  if (good.length !== given.length || !timingSafeEqual(good, given)) return null;
  try {
    const claims = JSON.parse(Buffer.from(p, "base64url"));
    return claims.exp && claims.exp * 1000 < Date.now() ? null : claims;
  } catch {
    return null;
  }
};

class Refused extends Error {
  constructor(code, error, message, status = 400) {
    super(message);
    Object.assign(this, { code, error, status });
  }
}
const missing = () => new Refused("404", "not_found", "Object not found");
const denied = () => new Refused("403", "Unauthorized", "new row violates row-level security policy");

/** Runs with the caller's own role and claims, so the database's rules decide. */
const as = (who, work) =>
  sql.begin(async (tx) => {
    await tx`select set_config('role', ${who.role}, true), set_config('request.jwt.claims', ${JSON.stringify(who)}, true)`;
    return work(tx);
  }).catch((e) => {
    if (e.code === "42501") throw denied();
    throw e;
  });

/** A file's place on disk, or refused for a name that could leave its folder. */
function place(bucket, name) {
  if (!/^[a-z0-9_-]+$/i.test(bucket) || !name || name.length > 1000 || name.includes("\0") || name.includes("\\") || name.split("/").some((s) => !s || s === "." || s === "..")) throw new Refused("400", "InvalidKey", "Invalid key");
  return join(DIR, bucket, name);
}
const find = async (tx, bucket, name) => (await tx`select id, name, metadata, created_at, updated_at from storage.objects where bucket_id = ${bucket} and name = ${name} limit 1`)[0];

async function store(who, bucket, name, req, upsert) {
  const path = place(bucket, name);
  const type = req.headers["content-type"] ?? "application/octet-stream";
  const temp = join(DIR, ".arriving", randomUUID());
  await mkdir(dirname(temp), { recursive: true });
  try {
    let mimetype = type;
    let cacheControl = req.headers["cache-control"] ?? "no-cache";
    if (type.startsWith("multipart/form-data")) {
      const form = await new Response(Readable.toWeb(req), { headers: { "content-type": type } }).formData();
      const file = [...form.values()].find((v) => typeof v !== "string");
      if (!file) throw new Refused("400", "invalid_request", "No file");
      mimetype = file.type || "application/octet-stream";
      if (typeof form.get("cacheControl") === "string") cacheControl = `max-age=${form.get("cacheControl")}`;
      await writeFile(temp, Buffer.from(await file.arrayBuffer()));
    } else await pipeline(req, createWriteStream(temp));
    const { size } = await stat(temp);
    const metadata = { size, mimetype, cacheControl, contentLength: size, httpStatusCode: 200, eTag: `"${randomUUID()}"`, lastModified: new Date().toISOString() };
    const id = await as(who, async (tx) => {
      // Asked with the server's own eyes: a name that's taken is taken even for someone who can't see it.
      const [there] = await sql`select id from storage.objects where bucket_id = ${bucket} and name = ${name} limit 1`;
      if (there && !upsert) throw new Refused("409", "Duplicate", "The resource already exists");
      if (there) {
        const done = await tx`update storage.objects set metadata = ${tx.json(metadata)}, updated_at = now() where id = ${there.id} returning id`;
        if (!done.length) throw denied();
        return there.id;
      }
      const made = randomUUID();
      // No "returning": reading it back can need a row (plan_files) that's only added after.
      await tx`insert into storage.objects (id, bucket_id, name, owner, metadata) values (${made}, ${bucket}, ${name}, ${who.sub ?? null}, ${tx.json(metadata)})`;
      return made;
    });
    await mkdir(dirname(path), { recursive: true });
    await rename(temp, path);
    return { Key: `${bucket}/${name}`, Id: id };
  } finally {
    await rm(temp, { force: true });
  }
}

async function give(req, res, bucket, name, row, download) {
  const path = place(bucket, name);
  const info = await stat(path).catch(() => null);
  if (!info) throw missing();
  const m = row.metadata ?? {};
  const head = { "Content-Type": m.mimetype ?? "application/octet-stream", "Cache-Control": m.cacheControl ?? "no-cache", ETag: m.eTag ?? `"${info.mtimeMs}"`, "Last-Modified": new Date(row.updated_at ?? info.mtime).toUTCString(), "Accept-Ranges": "bytes" };
  if (download !== null) head["Content-Disposition"] = `attachment${download ? `; filename*=UTF-8''${encodeURIComponent(download)}` : ""}`;
  if (req.headers["if-none-match"] === head.ETag) return void res.writeHead(304, head).end();
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  let from = 0;
  let to = info.size - 1;
  if (range && (range[1] || range[2])) {
    from = range[1] ? Number(range[1]) : Math.max(0, info.size - Number(range[2]));
    if (range[1] && range[2]) to = Math.min(to, Number(range[2]));
    if (from > to) return void res.writeHead(416, { "Content-Range": `bytes */${info.size}` }).end();
    head["Content-Range"] = `bytes ${from}-${to}/${info.size}`;
  }
  res.writeHead(range ? 206 : 200, { ...head, "Content-Length": Math.max(0, to - from + 1) });
  if (req.method === "HEAD" || !info.size) return void res.end();
  await pipeline(createReadStream(path, { start: from, end: to }), res).catch(() => {});
}

const body = async (req) => {
  const parts = [];
  for await (const c of req) parts.push(c);
  return parts.length ? JSON.parse(Buffer.concat(parts)) : {};
};
const seen = async (who, bucket, name) => {
  const row = await as(who, (tx) => find(tx, bucket, name));
  if (!row) throw missing();
  return row;
};
const signed = (bucket, name, seconds) => `/object/sign/${bucket}/${name.split("/").map(encodeURIComponent).join("/")}?token=${sign({ url: `${bucket}/${name}` }, seconds)}`;

async function answer(req, res) {
  const url = new URL(req.url, "http://storage");
  const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const json = (value, status = 200) => void res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
  const { method } = req;
  if (parts[0] === "status") return json({});

  // Links that carry their own permission.
  if (parts[0] === "object" && parts[1] === "sign" && (method === "GET" || method === "HEAD")) {
    const [bucket, ...rest] = parts.slice(2);
    const claims = verify(url.searchParams.get("token"));
    if (claims?.url !== `${bucket}/${rest.join("/")}`) throw new Refused("400", "InvalidJWT", "This link has expired or isn't valid");
    const row = await find(sql, bucket, rest.join("/"));
    if (!row) throw missing();
    return give(req, res, bucket, rest.join("/"), row, url.searchParams.get("download"));
  }
  if (parts[0] === "object" && parts[1] === "upload" && parts[2] === "sign" && method === "PUT") {
    const [bucket, ...rest] = parts.slice(3);
    const claims = verify(url.searchParams.get("token"));
    if (claims?.url !== `${bucket}/${rest.join("/")}` || !claims.upload) throw new Refused("400", "InvalidJWT", "This link has expired or isn't valid");
    return json(await store({ role: "service_role", sub: claims.owner }, bucket, rest.join("/"), req, claims.upsert === true));
  }

  const who = verify((req.headers.authorization ?? "").replace(/^Bearer /i, ""));
  if (!who || !["anon", "authenticated", "service_role"].includes(who.role)) throw new Refused("403", "Unauthorized", "Invalid Compact JWS");

  if (parts[0] === "bucket") {
    if (who.role !== "service_role") throw denied();
    if (method === "GET" && !parts[1]) return json(await sql`select * from storage.buckets order by id`);
    const b = method === "GET" ? {} : await body(req);
    const id = parts[1] ?? b.id ?? b.name;
    if (method === "POST") await sql`insert into storage.buckets (id, name, public, file_size_limit) values (${id}, ${b.name ?? id}, ${b.public === true}, ${Number(b.file_size_limit) || null}) on conflict (id) do nothing`;
    if (method === "PUT") await sql`update storage.buckets set public = ${b.public === true}, file_size_limit = ${Number(b.file_size_limit) || null} where id = ${id}`;
    const [row] = await sql`select * from storage.buckets where id = ${id}`;
    if (!row) throw new Refused("404", "Bucket not found", "Bucket not found");
    return json(method === "GET" ? row : { name: id, message: "Successfully updated" });
  }
  // The app sends a file in one go where there's no resumable upload.
  if (parts[0] !== "object") throw new Refused("404", "not_found", "Not found", 404);

  const [, verb, ...rest] = parts;
  if (verb === "sign" && method === "POST") {
    const b = await body(req);
    const seconds = Math.min(Math.max(Number(b.expiresIn) || 60, 1), 31_536_000);
    const [bucket, ...name] = rest;
    if (name.length) {
      await seen(who, bucket, name.join("/"));
      return json({ signedURL: signed(bucket, name.join("/"), seconds) });
    }
    const paths = (b.paths ?? []).slice(0, 1000);
    const rows = paths.length ? await as(who, (tx) => tx`select name from storage.objects where bucket_id = ${bucket} and name in ${tx(paths)}`) : [];
    const have = new Set(rows.map((r) => r.name));
    return json(paths.map((path) => (have.has(path) ? { path, error: null, signedURL: signed(bucket, path, seconds) } : { path, error: "Either the object does not exist or you do not have access to it", signedURL: null })));
  }
  if (verb === "upload" && rest[0] === "sign" && method === "POST") {
    const [, bucket, ...name] = rest;
    const path = name.join("/");
    place(bucket, path);
    // Whether they could add it themselves: tried, and undone.
    const ok = Symbol("ok");
    await as(who, async (tx) => {
      await tx`insert into storage.objects (bucket_id, name, owner) values (${bucket}, ${path}, ${who.sub ?? null})`;
      throw ok;
    }).catch((e) => { if (e !== ok) throw e; });
    const token = sign({ url: `${bucket}/${path}`, upload: true, owner: who.sub, upsert: req.headers["x-upsert"] === "true" }, 7200);
    return json({ url: `/object/upload/sign/${bucket}/${name.map(encodeURIComponent).join("/")}?token=${token}`, token });
  }
  if (verb === "list" && method === "POST") {
    const b = await body(req);
    const prefix = b.prefix ? `${String(b.prefix).replace(/\/+$/, "")}/` : "";
    const rows = await as(who, (tx) => tx`select id, name, metadata, created_at, updated_at from storage.objects where bucket_id = ${rest[0]} and starts_with(name, ${prefix}) order by name collate "C"`);
    const out = new Map();
    for (const r of rows) {
      const [first, more] = r.name.slice(prefix.length).split("/");
      if (b.search && !first.toLowerCase().includes(String(b.search).toLowerCase())) continue;
      if (!out.has(first)) out.set(first, more === undefined ? { ...r, name: first, last_accessed_at: r.updated_at } : { name: first, id: null, updated_at: null, created_at: null, last_accessed_at: null, metadata: null });
    }
    const list = [...out.values()];
    const by = b.sortBy?.column;
    if (by === "created_at" || by === "updated_at") list.sort((x, y) => new Date(x[by] ?? 0) - new Date(y[by] ?? 0));
    if (b.sortBy?.order === "desc") list.reverse();
    const at = Number(b.offset) || 0;
    return json(list.slice(at, at + (Number(b.limit) || 100)));
  }
  if ((verb === "copy" || verb === "move") && method === "POST") {
    const b = await body(req);
    const to = b.destinationBucket ?? b.bucketId;
    const [from, there] = [place(b.bucketId, b.sourceKey), place(to, b.destinationKey)];
    const row = await seen(who, b.bucketId, b.sourceKey);
    await as(who, async (tx) => {
      const [taken] = await sql`select 1 from storage.objects where bucket_id = ${to} and name = ${b.destinationKey}`;
      if (taken) throw new Refused("409", "Duplicate", "The resource already exists");
      if (verb === "copy") await tx`insert into storage.objects (bucket_id, name, owner, metadata) values (${to}, ${b.destinationKey}, ${who.sub ?? null}, ${tx.json(row.metadata ?? {})})`;
      else await tx`update storage.objects set bucket_id = ${to}, name = ${b.destinationKey}, updated_at = now() where id = ${row.id}`;
      await mkdir(dirname(there), { recursive: true });
      await (verb === "copy" ? copyFile(from, there) : rename(from, there));
    });
    return json(verb === "copy" ? { Key: `${to}/${b.destinationKey}`, path: b.destinationKey } : { message: "Successfully moved" });
  }
  if (method === "DELETE") {
    const name = rest.join("/");
    const names = name ? [name] : ((await body(req)).prefixes ?? []).slice(0, 1000);
    const gone = names.length ? await as(who, (tx) => tx`delete from storage.objects where bucket_id = ${verb} and name in ${tx(names)} returning id, name, bucket_id, metadata, created_at, updated_at`) : [];
    for (const r of gone) await rm(place(verb, r.name), { force: true });
    if (name && !gone.length) throw missing();
    return json(name ? { message: "Successfully deleted" } : gone);
  }
  if (method === "GET" || method === "HEAD") {
    const info = verb === "info";
    const p = info || verb === "authenticated" ? rest : [verb, ...rest];
    if (info && p[0] === "authenticated") p.shift();
    const [bucket, ...n] = p;
    const row = await seen(who, bucket, n.join("/"));
    if (!info) return give(req, res, bucket, n.join("/"), row, url.searchParams.get("download"));
    const m = row.metadata ?? {};
    return json({ id: row.id, name: row.name, bucket_id: bucket, size: m.size ?? 0, content_type: m.mimetype, cache_control: m.cacheControl, etag: m.eTag, metadata: m, created_at: row.created_at, last_modified: row.updated_at, version: "1" });
  }
  if (method === "POST" || method === "PUT") return json(await store(who, verb, rest.join("/"), req, method === "PUT" || req.headers["x-upsert"] === "true"));
  throw new Refused("404", "not_found", "Not found", 404);
}

await mkdir(DIR, { recursive: true });
await rm(join(DIR, ".arriving"), { recursive: true, force: true });
http
  .createServer((req, res) => {
    answer(req, res).catch((e) => {
      if (!(e instanceof Refused)) console.error(new Date().toISOString(), req.method, req.url?.split("?")[0], e);
      req.resume();
      if (res.headersSent) return res.destroy();
      const known = e instanceof Refused;
      res.writeHead(known ? e.status : 500, { "Content-Type": "application/json" }).end(JSON.stringify({ statusCode: known ? e.code : "500", error: known ? e.error : "Internal", message: known ? e.message : "The file couldn't be handled" }));
    });
  })
  .listen(Number(PORT), "127.0.0.1", () => console.log("Files are kept in", DIR));
