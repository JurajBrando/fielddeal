/**
 * Makes room in this database for the apps beside this one, when their passwords are set: a role and a schema of its
 * own for the ERP (ERP_DB_PASSWORD) and for the B2B tools (B2B_DB_PASSWORD). Run by migrate.mjs on every start, after
 * the migrations. The two wait for theirs, then set up their own tables in it. What the three share is in `suite`
 * (whitelabel/README.md, "One database").
 */
const APPS = [
  { env: "ERP_DB_PASSWORD", role: "erp", schema: "erp" },
  { env: "B2B_DB_PASSWORD", role: "agentsdr", schema: "b2b" },
];

/** For the first start of a new instance, or one that a setting was added to. Safe to run again. */
export async function suiteDatabase(sql, env = process.env) {
  for (const { env: name, role, schema } of APPS) {
    const password = env[name];
    if (!password) continue;
    if (!/^[A-Za-z0-9_-]{16,}$/.test(password)) throw new Error(`${name} needs 16 or more letters and digits (openssl rand -hex 32).`);
    await sql.begin(async (tx) => {
      const one = async (text) => (await tx.unsafe(text))[0];
      if (!(await one(`select 1 as is from pg_roles where rolname = '${role}'`))) await tx.unsafe(`create role ${role} login`);
      await tx.unsafe(`alter role ${role} login password '${password}'`);
      const { me, all, db } = await one("select current_user as me, rolsuper as all, current_database() as db from pg_roles where rolname = current_user");
      // The shared functions run as this role and read the others' tables, so it has their rights.
      if (!all) await tx.unsafe(`grant ${role} to "${me}" with inherit true, set true`);
      await tx.unsafe(`create schema if not exists ${schema} authorization ${role}`);
      await tx.unsafe(`alter role ${role} in database "${db}" set search_path = ${schema}${role === "erp" ? ", extensions" : ""}`);
      if (role === "erp") {
        await tx.unsafe("grant usage on schema suite to erp");
        await tx.unsafe("grant select, insert, update, delete on suite.changes to erp");
        // It writes here as this app's own server does, and only when it says so.
        await tx.unsafe("grant service_role to erp with inherit false, set true");
        // Its search indexes use pg_trgm. On Supabase's image that schema isn't this role's to give, and anon has it.
        await tx.unsafe("grant anon to erp with inherit true, set false");
      } else {
        await tx.unsafe("grant usage on schema suite to agentsdr");
        await tx.unsafe("grant execute on function suite.join_me(uuid) to agentsdr");
      }
    });
    console.log(`migrate: ${schema} is ready for the ${role === "erp" ? "ERP" : "B2B tools"}.`);
  }
}
