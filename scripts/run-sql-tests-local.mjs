// Local alternative to scripts/run-sql-tests.sh when Docker (and so `supabase start`) is not available: creates a
// throwaway native Postgres in a temporary folder, loads tests/db/_supabase-shim/bootstrap.sql (auth, storage, roles),
// applies supabase/baseline/schema.sql plus the newer migrations (REPLAY=1: every migration, each in its own
// transaction) and runs each tests/db/*.sql (with its "-- requires:" fixtures)
// inside a transaction that is always rolled back. The cluster is deleted at the end. Never points at a real database.
//
// Usage: PG_BIN=<folder with initdb.exe/pg_ctl.exe> PG_MODULES=<node_modules holding "pg"> node scripts/run-sql-tests-local.mjs [filter ...]
// Example binaries: npm i --ignore-scripts @embedded-postgres/windows-x64@17 pg@8 in a scratch folder.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const bin = process.env.PG_BIN, modules = process.env.PG_MODULES;
if (!bin || !modules) throw new Error("PG_BIN and PG_MODULES are required");
const { Client } = createRequire(join(resolve(modules), "noop.js"))("pg");
const root = resolve(import.meta.dirname, "..");
const filters = process.argv.slice(2);
const port = 54329;
const data = mkdtempSync(join(tmpdir(), "cmp-pg-"));
const exe = (name) => join(bin, process.platform === "win32" ? `${name}.exe` : name);
const url = `postgresql://postgres@127.0.0.1:${port}/postgres`;

const connect = async () => { const client = new Client({ connectionString: url }); await client.connect(); return client; };
const describe = (error) => [error.message, error.where?.split("\n")[0], error.position && `position ${error.position}`].filter(Boolean).join(" · ");

function fixtures(file, state = new Map(), out = []) {
  if (state.get(file) === "done") return out;
  if (state.get(file) === "visiting") throw new Error(`SQL fixture dependency cycle at ${file}`);
  if (!existsSync(file)) throw new Error(`SQL fixture dependency not found: ${file}`);
  state.set(file, "visiting");
  const text = readFileSync(file, "utf8");
  for (const [, dep] of text.matchAll(/^-- requires: (.+?)\r?$/gm)) {
    if (!/^[A-Za-z0-9_-]+\.sql$/.test(dep)) throw new Error(`invalid SQL fixture dependency: ${dep}`);
    fixtures(join(root, "tests/db", dep), state, out);
  }
  out.push(text);
  state.set(file, "done");
  return out;
}

let failed = 0;
const started = Date.now();
try {
  execFileSync(exe("initdb"), ["-D", data, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--locale=C"], { stdio: "ignore" });
  execFileSync(exe("pg_ctl"), ["-D", data, "-l", join(data, "server.log"), "-o", `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories= -c fsync=off`, "-w", "start"], { stdio: "ignore" });
  const admin = await connect();
  await admin.query(readFileSync(join(root, "tests/db/_supabase-shim/bootstrap.sql"), "utf8"));
  let migrations = readdirSync(join(root, "supabase/migrations")).filter((name) => name.endsWith(".sql")).sort();
  const baselinePath = join(root, "supabase/baseline/schema.sql");
  const apply = async (name, sql) => {
    try { await admin.query(`begin;\n${sql}\n;commit;`); }
    catch (error) { await admin.query("rollback").catch(() => undefined); console.log(`FAIL migration ${name}: ${describe(error)}`); process.exitCode = 1; throw error; }
  };
  // The consolidated baseline stands in for the migrations it contains; REPLAY=1 applies the whole history instead.
  if (process.env.REPLAY !== "1" && existsSync(baselinePath)) {
    const baseline = readFileSync(baselinePath, "utf8");
    const through = /^-- baseline-through: (\S+\.sql)$/m.exec(baseline)?.[1];
    if (!through || !migrations.includes(through)) throw new Error(`supabase/baseline/schema.sql names an unknown migration: ${through}`);
    await apply("supabase/baseline/schema.sql", baseline);
    migrations = migrations.filter((name) => name > through);
    console.log(`baseline through ${through} applied`);
  }
  for (const name of migrations) await apply(name, readFileSync(join(root, "supabase/migrations", name), "utf8"));
  console.log(`${migrations.length} migrations applied`);
  await admin.end();
  const tests = readdirSync(join(root, "tests/db")).filter((name) => name.endsWith(".sql") && (!filters.length || filters.some((filter) => name.includes(filter)))).sort();
  for (const name of tests) {
    const client = await connect();
    try {
      await client.query("begin");
      for (const text of fixtures(join(root, "tests/db", name))) await client.query(text);
      console.log(`ok   tests/db/${name}`);
    } catch (error) { failed++; console.log(`FAIL tests/db/${name}: ${describe(error)}`); }
    finally { await client.query("rollback").catch(() => undefined); await client.end().catch(() => undefined); }
  }
  console.log(`${tests.length - failed}/${tests.length} SQL test files passed · ${Math.round((Date.now() - started) / 1000)}s`);
} finally {
  try { execFileSync(exe("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], { stdio: "ignore" }); } catch { /* not started */ }
  rmSync(data, { recursive: true, force: true });
}
if (failed) process.exitCode = 1;
