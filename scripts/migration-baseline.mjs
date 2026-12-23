// Consolidated schema for fresh databases: supabase/baseline/schema.sql is what all migrations up to the named one
// produce, written by pg_dump (so each function appears once, in its current version). Production and the sandbox
// keep applying supabase/migrations one by one; the baseline only speeds up and simplifies throwaway databases.
//
//   generate  replays every migration over the Supabase shim and writes the baseline
//   check     builds one database by replay and one from shim + baseline + newer migrations and compares full dumps
//
// Usage: PG_BIN=<folder with initdb, pg_ctl, pg_dump, pg_restore> PG_MODULES=<node_modules holding "pg"> node scripts/migration-baseline.mjs generate|check
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const mode = process.argv[2];
if (!["generate", "check"].includes(mode)) throw new Error("usage: migration-baseline.mjs generate|check");
const bin = process.env.PG_BIN, modules = process.env.PG_MODULES;
if (!bin || !modules) throw new Error("PG_BIN and PG_MODULES are required");
const { Client } = createRequire(join(resolve(modules), "noop.js"))("pg");
const root = resolve(import.meta.dirname, "..");
const exe = (name) => join(bin, process.platform === "win32" ? `${name}.exe` : name);
const baselinePath = join(root, "supabase/baseline/schema.sql");
const migrations = readdirSync(join(root, "supabase/migrations")).filter((name) => name.endsWith(".sql")).sort();
const shim = readFileSync(join(root, "tests/db/_supabase-shim/bootstrap.sql"), "utf8");

/** Version marker on the first line of the baseline: the last migration it contains. */
const baselineThrough = (text) => /^-- baseline-through: (\S+\.sql)$/m.exec(text)?.[1] ?? null;

async function cluster(port, build) {
  const data = mkdtempSync(join(tmpdir(), "cmp-base-"));
  execFileSync(exe("initdb"), ["-D", data, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--locale=C"], { stdio: "ignore" });
  execFileSync(exe("pg_ctl"), ["-D", data, "-l", join(data, "server.log"), "-o", `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories= -c fsync=off`, "-w", "start"], { stdio: "ignore" });
  const url = `postgresql://postgres@127.0.0.1:${port}/postgres`;
  const stop = () => { execFileSync(exe("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], { stdio: "ignore" }); rmSync(data, { recursive: true, force: true }); };
  const client = new Client({ connectionString: url });
  try {
    await client.connect();
    await build(client);
  } catch (error) { stop(); throw error; } finally { await client.end().catch(() => undefined); }
  return { url, data, stop };
}
const apply = async (client, name, sql) => {
  try { await client.query(`begin;\n${sql}\n;commit;`); }
  catch (error) { await client.query("rollback").catch(() => undefined); throw new Error(`${name}: ${error.message}`); }
};
const replay = (names) => async (client) => {
  await client.query(shim);
  for (const name of names) await apply(client, name, readFileSync(join(root, "supabase/migrations", name), "utf8"));
};
const dump = (url, ...args) =>
  execFileSync(exe("pg_dump"), ["--dbname", url, "--no-comments", ...args], { maxBuffer: 1 << 30 }).toString().replace(/^\\(un)?restrict .*\n/gm, "");

// TOC entries keyed without archive ids/oids: "TYPE schema name owner".
const tocKey = (line) => line.replace(/^\d+; \d+ \d+ /, "");
const toc = (file) => execFileSync(exe("pg_restore"), ["-l", file], { maxBuffer: 1 << 30 }).toString().split("\n").filter((line) => /^\d+;/.test(line));
const entrySql = (file, line, dir) => {
  const list = join(dir, "one.list");
  writeFileSync(list, `${line}\n`);
  const sql = execFileSync(exe("pg_restore"), ["-L", list, "-f", "-", file], { maxBuffer: 1 << 30 }).toString();
  // pg_restore comments carry archive ids; compare only the statements.
  return sql.split("\n").filter((l) => l && !l.startsWith("--") && !l.startsWith("\\")).join("\n");
};

async function generate() {
  const dir = mkdtempSync(join(tmpdir(), "cmp-toc-"));
  const full = await cluster(54341, replay(migrations));
  const bare = await cluster(54342, replay([])).catch((error) => { full.stop(); throw error; });
  try {
    const fullFile = join(dir, "full.dump"), bareFile = join(dir, "bare.dump");
    execFileSync(exe("pg_dump"), ["--dbname", full.url, "-Fc", "-f", fullFile]);
    execFileSync(exe("pg_dump"), ["--dbname", bare.url, "-Fc", "-f", bareFile]);
    const bareEntries = new Map(toc(bareFile).map((line) => [tocKey(line), line]));
    // Everything the migrations added, plus shim objects whose definition, grants or rows the migrations changed.
    const keep = toc(fullFile).filter((line) => {
      const twin = bareEntries.get(tocKey(line));
      return !twin || entrySql(fullFile, line, dir) !== entrySql(bareFile, twin, dir);
    });
    const changedShim = keep.filter((line) => bareEntries.has(tocKey(line)) && !/ (ACL|TABLE DATA|SEQUENCE SET|DEFAULT ACL) /.test(line));
    if (changedShim.length) throw new Error(`migrations redefine shim objects; handle them by hand:\n${changedShim.join("\n")}`);
    // Rows go in as INSERTs (pg_restore would write COPY ... FROM stdin, which only psql understands).
    const dataTables = keep.filter((line) => / TABLE DATA /.test(line)).map((line) => line.split(" ").slice(5, 7).join("."));
    const list = join(dir, "keep.list");
    writeFileSync(list, `${keep.filter((line) => !/ TABLE DATA /.test(line)).join("\n")}\n`);
    let schema = execFileSync(exe("pg_restore"), ["-L", list, "-f", "-", fullFile], { maxBuffer: 1 << 30 }).toString();
    // pg_dump writes grants relative to Postgres' built-in defaults, but Supabase (and the shim) add default
    // privileges for its API roles, so new objects start with extra grants the migrations had revoked. Clear the
    // API roles' grants on every object the baseline creates, before the dumped grants run.
    const created = keep.filter((line) => !bareEntries.has(tocKey(line))).map(tocKey);
    const revokes = created.flatMap((entry) => {
      const match = /^(TABLE|VIEW|MATERIALIZED VIEW|SEQUENCE|FUNCTION|PROCEDURE) (?!(?:ATTACH|DATA|SET|OWNED BY) )(\S+) (.+) \S+$/.exec(entry);
      if (!match) return [];
      const kind = { VIEW: "TABLE", "MATERIALIZED VIEW": "TABLE" }[match[1]] ?? match[1];
      return [`REVOKE ALL ON ${kind} ${match[2]}.${match[3]} FROM anon, authenticated, service_role;`];
    });
    // Same for default privileges the migrations narrowed: the dump only re-grants, so drop the shim's first.
    for (const entry of keep.filter((line) => bareEntries.has(tocKey(line))).map(tocKey)) {
      const match = /^DEFAULT ACL (\S+) DEFAULT PRIVILEGES FOR (\S+) (\S+)$/.exec(entry);
      if (match) revokes.push(`ALTER DEFAULT PRIVILEGES FOR ROLE ${match[3]}${match[1] === "-" ? "" : ` IN SCHEMA ${match[1]}`} REVOKE ALL ON ${match[2]} FROM anon, authenticated, service_role;`);
    }
    const firstAcl = schema.search(/^--\n-- Name: [^\n]*; Type: ACL;/m);
    if (firstAcl < 0) throw new Error("no ACL section in the dump");
    schema = `${schema.slice(0, firstAcl)}--\n-- API role grants are reset here; the grants below are the exact ones.\n--\n\n${revokes.join("\n")}\n\n${schema.slice(firstAcl)}`;
    const rows = dump(full.url, "--data-only", "--inserts", "--disable-triggers", ...dataTables.flatMap((table) => ["-t", table]));
    // psql-only guard lines carry a random key: not SQL, and they would change on every run.
    const body = `${schema}\n${rows}`.replace(/^-- Dumped (from|by) .*\n/gm, "").replace(/^\\(un)?restrict .*\n/gm, "");
    mkdirSync(join(root, "supabase/baseline"), { recursive: true });
    writeFileSync(baselinePath, `-- baseline-through: ${migrations.at(-1)}\n-- Generated by scripts/migration-baseline.mjs from ${migrations.length} migrations over tests/db/_supabase-shim. Do not edit: regenerate.\n${body}`);
    console.log(`baseline written: ${keep.length} entries through ${migrations.at(-1)}`);
  } finally { full.stop(); bare.stop(); rmSync(dir, { recursive: true, force: true }); }
}

async function check() {
  const text = readFileSync(baselinePath, "utf8");
  const through = baselineThrough(text);
  if (!through || !migrations.includes(through)) throw new Error(`baseline marker ${through} is not a migration`);
  const newer = migrations.filter((name) => name > through);
  const a = await cluster(54343, replay(migrations));
  const b = await cluster(54344, async (client) => {
    await client.query(shim);
    await apply(client, "baseline", text);
    for (const name of newer) await apply(client, name, readFileSync(join(root, "supabase/migrations", name), "utf8"));
  }).catch((error) => { a.stop(); throw error; });
  try {
    const counts = async ({ url }) => {
      const client = new Client({ connectionString: url });
      await client.connect();
      const { rows } = await client.query("select format('%I.%I', schemaname, relname) as t from pg_stat_user_tables order by 1");
      const out = [];
      for (const { t } of rows) out.push(`${t} ${(await client.query(`select count(*) from ${t}`)).rows[0].count}`);
      await client.end();
      return out.join("\n");
    };
    // Schema must match exactly; rows are compared by count (seeded keys and timestamps differ on every run).
    const [left, right] = await Promise.all([a, b].map(async (db) => `${dump(db.url, "--schema-only")}\n${await counts(db)}`));
    // Compared as a multiset of statements: pg_dump may order column grants differently, and Postgres re-deparses
    // a CHECK read back from a dump with other grouping parentheses ("(a AND b) AND c" vs "a AND b AND c").
    const statements = (text) =>
      text.split("\n").filter((line) => !line.startsWith("--")).join("\n").split(/\n{2,}/).map((s) => s.trim().replace(/[()]/g, "")).filter(Boolean);
    const tally = (list) => list.reduce((map, s) => map.set(s, (map.get(s) ?? 0) + 1), new Map());
    const [l, r] = [tally(statements(left)), tally(statements(right))];
    const onlyIn = (x, y) => [...x].filter(([s, n]) => (y.get(s) ?? 0) !== n).map(([s]) => s);
    const [replayOnly, baselineOnly] = [onlyIn(l, r), onlyIn(r, l)];
    if (!replayOnly.length && !baselineOnly.length) {
      console.log(`baseline matches the replay of ${migrations.length} migrations (${newer.length} after the baseline)`);
      return;
    }
    const show = (list) => list.slice(0, 8).map((s) => s.slice(0, 300)).join("\n  ");
    console.log(`MISMATCH\nonly in replay (${replayOnly.length}):\n  ${show(replayOnly)}\nonly in baseline (${baselineOnly.length}):\n  ${show(baselineOnly)}`);
    process.exitCode = 1;
  } finally { a.stop(); b.stop(); }
}

await (mode === "generate" ? generate() : check());
