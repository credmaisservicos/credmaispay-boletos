// One file per SQL function with its current definition: supabase/sql-functions/<schema>/<name>.sql (all overloads of
// the name, in baseline order, as CREATE OR REPLACE FUNCTION). Light: reads and writes files only.
//
//   node scripts/sql-function-files.mjs extract                      rewrite every file from supabase/baseline/schema.sql
//   node scripts/sql-function-files.mjs migration <name> <schema.fn>... new migration with those files' definitions
//   node scripts/sql-function-files.mjs check                        files match baseline + newer migrations (also a test)
//
// To change a function: edit its file, run `migration`, add grants/drops by hand when the signature changes. A migration
// that drops one overload of a name must also carry the file's block (run `migration` for it) so the others stay checked.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(import.meta.dirname, "..");
const dir = join(root, "supabase/sql-functions");
const migrationsDir = join(root, "supabase/migrations");

/** Definitions per "schema.name" from a pg_dump of the baseline (statement text up to the closing `;`). */
export function baselineFunctions(text) {
  const out = new Map();
  for (const match of text.matchAll(/^CREATE FUNCTION ([a-z_]+)\.([a-z0-9_]+)\(/gm)) {
    // pg_dump writes each function as: CREATE FUNCTION ...;  <blank lines>  ALTER FUNCTION ... OWNER TO ...;
    const end = text.indexOf("\nALTER FUNCTION ", match.index);
    if (end < 0) throw new Error(`no ALTER FUNCTION after ${match[1]}.${match[2]}`);
    const statement = text
      .slice(match.index, end)
      .replace(/\s+$/, "")
      .replace(/^CREATE FUNCTION /, "CREATE OR REPLACE FUNCTION ");
    const key = `${match[1]}.${match[2]}`;
    out.set(key, [...(out.get(key) ?? []), statement]);
  }
  return new Map([...out].map(([key, statements]) => [key, `${statements.join("\n\n")}\n`]));
}

const fileOf = (key) => join(dir, ...key.split(".").map((part, i) => (i ? `${part}.sql` : part)));
const rel = (path) => relative(root, path).replaceAll("\\", "/");
const keyOf = (spec) => (spec.includes(".") ? spec : `public.${spec}`);
const migrations = () => readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
const readBaseline = () => readFileSync(join(root, "supabase/baseline/schema.sql"), "utf8");
const BLOCK = /^-- function: ([a-z_]+\.[a-z0-9_]+)\n([\s\S]*?)^-- end function: \1$/gm;

export function filesOnDisk() {
  const out = new Map();
  if (!existsSync(dir)) return out;
  for (const schema of readdirSync(dir)) {
    for (const name of readdirSync(join(dir, schema))) {
      if (name.endsWith(".sql")) out.set(`${schema}.${name.slice(0, -4)}`, readFileSync(join(dir, schema, name), "utf8"));
    }
  }
  return out;
}

/** Keep only handwritten definitions that have not been superseded by a later generated block. */
export function unresolvedHandwrittenDefinitions(events) {
  const unresolved = new Map();
  for (const event of events) {
    if (event.type === "handwritten") unresolved.set(event.key, event.file);
    else unresolved.delete(event.key);
  }
  return unresolved;
}

export function blockDefinesFunction(body, key) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^\\s*create\\s+(?:or\\s+replace\\s+)?function\\s+${escapedKey}\\s*\\(`, "im").test(body);
}

/** Problems between the files and the database definition (baseline, then the migrations newer than it). */
export function check() {
  const baseline = readBaseline();
  const through = /^-- baseline-through: (\S+)$/m.exec(baseline)?.[1];
  const expected = baselineFunctions(baseline);
  const problems = [];
  const handwrittenEvents = [];
  for (const file of migrations().filter((f) => f > through)) {
    const text = readFileSync(join(migrationsDir, file), "utf8").replace(/\r\n/g, "\n");
    const generated = new Set();
    const events = [];
    for (const [, key, body] of text.matchAll(BLOCK)) {
      if (!blockDefinesFunction(body, key)) {
        problems.push(`${file}: generated block for ${key} does not define that function`);
        continue;
      }
      expected.set(key, body);
      generated.add(key);
      events.push({ index: text.indexOf(`-- function: ${key}`), type: "generated", key, file });
    }
    for (const [, schema, name] of text.matchAll(/^\s*drop\s+function\s+(?:if\s+exists\s+)?([a-z_]+)\.([a-z0-9_]+)\b/gim)) {
      const key = `${schema.toLowerCase()}.${name.toLowerCase()}`;
      if (!generated.has(key)) expected.delete(key);
    }
    const outside = text.replace(BLOCK, "");
    for (const [, schema, name] of outside.matchAll(/^\s*create\s+(?:or\s+replace\s+)?function\s+([a-z_]+)\.([a-z0-9_]+)\s*\(/gim)) {
      const key = `${schema.toLowerCase()}.${name.toLowerCase()}`;
      // Conservatively treat a handwritten definition as later than generated blocks in
      // the same migration. A generated block in a subsequent migration can supersede it.
      events.push({ index: Number.MAX_SAFE_INTEGER, type: "handwritten", key, file });
    }
    handwrittenEvents.push(...events.sort((a, b) => a.index - b.index));
  }
  for (const [key, file] of unresolvedHandwrittenDefinitions(handwrittenEvents)) {
    problems.push(`${file}: ${key} is defined by hand; edit ${rel(fileOf(key))} and generate the migration with scripts/sql-function-files.mjs`);
  }
  const files = filesOnDisk();
  const norm = (s) => s.replace(/\r\n/g, "\n");
  for (const [key, body] of expected) {
    if (!files.has(key)) problems.push(`missing supabase/sql-functions file for ${key} (run: node scripts/sql-function-files.mjs extract)`);
    else if (norm(files.get(key)) !== norm(body)) problems.push(`${key}: file differs from the database definition; generate a migration for it`);
  }
  for (const key of files.keys()) if (!expected.has(key)) problems.push(`${key}: file has no function in the database; generate its migration or delete the file`);
  return problems;
}

function extract() {
  const functions = baselineFunctions(readBaseline());
  rmSync(dir, { recursive: true, force: true });
  for (const [key, body] of functions) {
    mkdirSync(join(dir, key.split(".")[0]), { recursive: true });
    // Files keep LF like the rest of the repo; check() compares without CR.
    writeFileSync(fileOf(key), body.replace(/\r\n/g, "\n"));
  }
  console.log(`${functions.size} function files in supabase/sql-functions`);
}

function migration(name, specs) {
  if (!/^[a-z0-9_]+$/.test(name ?? "") || !specs.length) throw new Error("usage: migration <snake_case_name> <schema.fn>...");
  const last = migrations().at(-1);
  const day = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const sequence = String(Number(last.slice(8, 12)) + 1).padStart(4, "0");
  const target = join(migrationsDir, `${day}${sequence}_${name}.sql`);
  const blocks = specs.map(keyOf).map((key) => {
    if (!existsSync(fileOf(key))) throw new Error(`no file for ${key}`);
    return `-- function: ${key}\n${readFileSync(fileOf(key), "utf8").replace(/\r\n/g, "\n")}-- end function: ${key}\n`;
  });
  writeFileSync(target, `-- Generated from supabase/sql-functions by scripts/sql-function-files.mjs. Grants and drops go below by hand.\n\n${blocks.join("\n")}`);
  console.log(rel(target));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  if (command === "extract") extract();
  else if (command === "migration") migration(args[0], args.slice(1));
  else if (command === "check") {
    const problems = check();
    problems.forEach((p) => console.log(p));
    console.log(problems.length ? `${problems.length} problem(s)` : "sql-functions in sync");
    process.exitCode = problems.length ? 1 : 0;
  } else {
    console.log("usage: node scripts/sql-function-files.mjs extract | migration <name> <schema.fn>... | check");
    process.exitCode = 1;
  }
}
