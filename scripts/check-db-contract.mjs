#!/usr/bin/env node
/*
 * Static front/back contract audit. It intentionally reads a schema snapshot;
 * credentials and database connections stay outside this script.
 */
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const ROOT = process.cwd();
const SOURCE_ROOT = path.join(ROOT, "src");

function lineAt(source, offset) {
  return source.slice(0, offset).split("\n").length;
}

function splitSelect(value) {
  const result = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (quote) {
      if (char === quote && value[index - 1] !== "\\") quote = null;
    } else if (char === "'" || char === '"' || char === "`") quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    else if (char === "," && depth === 0) {
      result.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }
  result.push(value.slice(start).trim());
  return result.filter(Boolean);
}

function topLevelKeys(value) {
  const keys = [];
  let depth = 0;
  let quote = null;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (quote) {
      if (char === quote && value[index - 1] !== "\\") quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      quote = char;
      continue;
    }
    if (char === "{" || char === "[") {
      depth += 1;
      continue;
    }
    if (char === "}" || char === "]") {
      depth -= 1;
      continue;
    }
    if (depth !== 0 || !/[A-Za-z_$]/.test(char) || (index > 0 && /[\w$]/.test(value[index - 1]))) continue;
    const before = value.slice(0, index).trimEnd().at(-1);
    if (before && before !== "," && before !== "{") continue;
    const match = value.slice(index).match(/^([A-Za-z_$][\w$]*)\s*:/);
    if (match) {
      keys.push(match[1]);
      index += match[0].length - 1;
    }
  }
  return keys;
}

function objectKeys(value) {
  return topLevelKeys(value);
}

function functionArgs(value) {
  return topLevelKeys(value);
}

function tableFields(chunk) {
  const fields = [];
  const embeds = [];
  const select = chunk.match(/\.select\(\s*["']([\s\S]*?)["']/);
  if (select) {
    for (const token of splitSelect(select[1])) {
      const clean = token.replace(/^\w+\s*:\s*/, "").trim();
      const embed = clean.match(/^([A-Za-z_][\w]*)(?:![^\s(]+)?\s*\((.*)\)$/);
      if (embed) {
        embeds.push(embed[1]);
        for (const nested of splitSelect(embed[2])) {
          const nestedField = nested.trim().split(/\s+/)[0];
          if (nestedField && nestedField !== "*") fields.push(`${embed[1]}.${nestedField}`);
        }
      }
      else if (clean !== "*" && clean !== "") fields.push(clean.split(" ")[0]);
    }
  }
  for (const match of chunk.matchAll(/\.(?:eq|neq|gt|gte|lt|lte|in|is|not|like|ilike|match|order)\(\s*["']([^"']+)["']/g)) fields.push(match[1]);
  for (const match of chunk.matchAll(/\.(?:insert|update|upsert)\(\s*\{([\s\S]{0,5000}?)\}/g)) fields.push(...objectKeys(match[1]));
  return { fields: [...new Set(fields)], embeds: [...new Set(embeds)] };
}

function expressionEnd(source, start) {
  const opening = { "(": ")", "[": "]", "{": "}" };
  const stack = [];
  let quote = null;
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (quote) {
      if (char === quote && source[index - 1] !== "\\") quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      quote = char;
      continue;
    }
    if (opening[char]) {
      stack.push(opening[char]);
      continue;
    }
    if (stack.length && char === stack.at(-1)) {
      stack.pop();
      continue;
    }
    if (!stack.length && (char === "," || char === ";" || char === ")")) return index;
  }
  return source.length;
}

export function extractContracts(source, file) {
  const calls = [];
  for (const match of source.matchAll(/\.rpc\(\s*["']([^"']+)["']\s*(?:,\s*(\{(?:[^{}]|\{[^{}]*\})*\}))?/g)) {
    const receiver = source.slice(Math.max(0, match.index - 100), match.index).match(/([A-Za-z_$][\w$]*)(?:!|\?)?\s*$/)?.[1] ?? "client";
    const argObject = match[2] ? match[2].slice(1, -1) : "";
    calls.push({ kind: "rpc", file, line: lineAt(source, match.index), name: match[1], args: functionArgs(argObject), receiver });
  }
  for (const match of source.matchAll(/(?:^|[^\w])(storage\.)?from\(\s*["']([^"']+)["']/g)) {
    const storage = Boolean(match[1]);
    const chunk = source.slice(match.index, expressionEnd(source, match.index));
    const { fields, embeds } = tableFields(chunk);
    calls.push({ kind: storage ? "bucket" : "table", file, line: lineAt(source, match.index), name: match[2], fields, embeds });
  }
  return calls;
}

async function filesUnder(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await filesUnder(full));
    else if (/\.(?:ts|tsx|js|jsx|mjs)$/.test(entry.name)) files.push(full);
  }
  return files;
}

function schemaMaps(snapshot) {
  const tables = new Map();
  for (const table of snapshot.tables ?? []) {
    tables.set(`${table.schema}.${table.name}`, table);
    if (table.schema === "public") tables.set(table.name, table);
  }
  const functions = new Map();
  for (const fn of snapshot.functions ?? []) {
    const key = `${fn.schema}.${fn.name}`;
    const list = functions.get(key) ?? [];
    list.push(fn);
    functions.set(key, list);
    if (fn.schema === "public") functions.set(fn.name, list);
  }
  return { tables, functions };
}

function finding(call, expected, actual, severity = "BROKEN") {
  return { file: call.file, line: call.line, kind: call.kind, name: call.name, expected, actual, severity };
}

export function auditContracts(calls, snapshot) {
  const { tables, functions } = schemaMaps(snapshot);
  const buckets = new Set(snapshot.buckets ?? []);
  const findings = [];
  for (const call of calls) {
    if (call.kind === "bucket") {
      if (!buckets.has(call.name)) findings.push(finding(call, `bucket storage.${call.name} deve existir`, "bucket inexistente"));
      continue;
    }
    if (call.kind === "rpc") {
      const list = functions.get(`public.${call.name}`) ?? functions.get(call.name);
      if (!list?.length) {
        findings.push(finding(call, `public.${call.name} deve existir`, "função inexistente"));
        continue;
      }
      const compatible = list.find((fn) => call.args.every((arg) => (fn.arguments ?? []).includes(arg)));
      if (!compatible) {
        findings.push(finding(call, `parâmetros ${call.args.join(", ") || "(nenhum)"} aceitos por ${call.name}`, list.map((fn) => fn.identity_arguments).join(" | ")));
        continue;
      }
      const authenticatedLikely = call.file.startsWith("src/app/") && !/^admin|service|createSupabaseAdmin/i.test(call.receiver ?? "");
      if (authenticatedLikely && compatible.authenticated_execute === false) {
        findings.push(finding(call, `authenticated deve ter EXECUTE em ${call.name}`, "authenticated sem EXECUTE", "SECURITY"));
      }
      if (compatible.volatility === "s" && /\b(?:insert|update|delete|merge)\b/i.test(compatible.definition ?? "")) {
        findings.push(finding(call, `${call.name} STABLE sem escrita`, "definição STABLE contém escrita", "BROKEN"));
      }
      continue;
    }
    const table = tables.get(call.name) ?? tables.get(`public.${call.name}`);
    if (!table) {
      findings.push(finding(call, `tabela/view public.${call.name} deve existir`, "relação inexistente"));
      continue;
    }
    const columns = new Set((table.columns ?? []).map((column) => column.name));
    for (const field of call.fields ?? []) {
      if (field.includes("(") || field.includes("->") || field === "*" || field.startsWith("count")) continue;
      if (columns.has(field)) continue;
      const dotted = field.match(/^([A-Za-z_][\w]*)\.([A-Za-z_][\w]*)$/);
      if (dotted) {
        const related = tables.get(dotted[1]) ?? tables.get(`public.${dotted[1]}`);
        if (related && (related.columns ?? []).some((column) => column.name === dotted[2])) continue;
      }
      findings.push(finding(call, `${call.name}.${field} deve existir`, "coluna inexistente"));
    }
    for (const embed of call.embeds ?? []) {
      if (!tables.has(embed) && !tables.has(`public.${embed}`)) findings.push(finding(call, `relação embed ${embed} deve existir`, "tabela/view do embed inexistente"));
    }
  }
  return findings;
}

async function main() {
  const args = process.argv.slice(2);
  const schemaArg = args[args.indexOf("--schema") + 1] ?? process.env.DB_CONTRACT_SCHEMA;
  if (!schemaArg) throw new Error("Uso: node scripts/check-db-contract.mjs --schema schema.json");
  const snapshot = JSON.parse(await fs.readFile(schemaArg, "utf8"));
  const files = await filesUnder(SOURCE_ROOT);
  const calls = [];
  for (const file of files) calls.push(...extractContracts(await fs.readFile(file, "utf8"), path.relative(ROOT, file).replaceAll(path.sep, "/")));
  const findings = auditContracts(calls, snapshot);
  const report = { generated_at: new Date().toISOString(), files: files.length, calls: calls.length, findings };
  if (args.includes("--json")) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`Checked ${files.length} source files and ${calls.length} database calls.`);
    if (!findings.length) console.log("No contract divergences found.");
    for (const item of findings) console.log(`${item.severity} ${item.file}:${item.line} ${item.kind} ${item.name} — esperado: ${item.expected}; banco: ${item.actual}`);
  }
  process.exitCode = findings.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]?.replaceAll("\\", "/")}`) await main();
