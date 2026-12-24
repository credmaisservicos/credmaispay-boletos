// Writes docs/arquitetura/funcoes-sql.md: every SQL function of supabase/baseline/schema.sql grouped by domain, with
// the app files that call it through .rpc("name") and the last migration that (re)defined it.
// Usage: node scripts/sql-function-index.mjs   (light: reads files only; rerun after regenerating the baseline)
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const baseline = readFileSync(join(root, "supabase/baseline/schema.sql"), "utf8");
const through = /^-- baseline-through: (\S+)$/m.exec(baseline)?.[1] ?? "?";

// Domain is chosen by the first keyword found in the function name (order matters: specific before generic).
const DOMAINS = [
  ["Segurança, acesso e auditoria", /(^|_)(auth|mfa|access|permission|role|operator_can|store_can|session|audit|security|step_up|factor|password|login|lgpd|consent|privacy|retention|anonymi)/],
  ["Antecipações e repasses", /(payout|advance|transfer|repasse|antecip)/],
  ["Cobrança, boletos e Pix", /(boleto|pix|charge|installment|payment|payoff|agreement|renegot|writeoff|write_off|collection|billing|late_|overdue|dunning|receivable|asaas|webhook|refund)/],
  ["Crédito e análise", /(application|decision|credit|capacity|bureau|consultation|restriction|cpf|similarity|statement|precheck|ai_review|document|identity|biometr|preapprov|limit|second_review|review)/],
  ["Vendas, contratos e catálogo", /(sale|contract|product|catalog|stock|variant|quotation|price|commission|cash_register|nfe|aftersale|repurchase)/],
  ["Clientes e atendimento", /(customer|request|support|ticket|reply|message|chat|notification|notice|announcement|rating|evolution|whatsapp|email|push|contact)/],
  ["Lojas, unidades e rede", /(store|unit|branch|network|matrix|signup|membership|team|staff|fee|tariff|terms|visit|field|prospect|goal)/],
  ["Relatórios e indicadores", /(report|dashboard|insight|metric|summary|series|cohort|portfolio|funnel|benchmark|health|kpi|export|indicator|ranking)/],
  ["Plataforma, filas e rotinas", /(cron|job|queue|claim|heartbeat|setting|platform|holiday|calendar|import|api_|rate|bucket|feature|flag|migration|maintenance|cleanup|purge)/],
];
const domainOf = (name) => DOMAINS.find(([, re]) => re.test(name))?.[0] ?? "Outros";

const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx|mjs)$/.test(name)) out.push(path);
  }
  return out;
};
const callers = new Map();
for (const file of walk(join(root, "src"))) {
  for (const [, name] of readFileSync(file, "utf8").matchAll(/\.rpc\(\s*["'`]([a-z0-9_]+)["'`]/g)) {
    const rel = relative(root, file).replaceAll("\\", "/");
    callers.set(name, new Set([...(callers.get(name) ?? []), rel]));
  }
}

const migrations = readdirSync(join(root, "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort();
const lastDefined = new Map(), definitions = new Map();
for (const file of migrations) {
  const text = readFileSync(join(root, "supabase/migrations", file), "utf8").toLowerCase();
  for (const [, schema, name] of text.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(?:"?([a-z_]+)"?\.)?"?([a-z0-9_]+)"?\s*\(/g)) {
    const key = `${schema ?? "public"}.${name}`;
    lastDefined.set(key, file);
    definitions.set(key, (definitions.get(key) ?? 0) + 1);
  }
}

const functions = [...baseline.matchAll(/^CREATE FUNCTION ([a-z_]+)\.([a-z0-9_]+)\(/gm)].map(([, schema, name]) => ({ schema, name }));
const unique = [...new Map(functions.map((f) => [`${f.schema}.${f.name}`, f])).values()];
const groups = new Map();
for (const f of unique) {
  const domain = domainOf(f.name);
  groups.set(domain, [...(groups.get(domain) ?? []), f]);
}
const order = [...DOMAINS.map(([d]) => d), "Outros"].filter((d) => groups.has(d));

const short = (file) => file.replace(/^src\//, "");
let md = `# Funções SQL por domínio\n\n`;
md += `Gerado por \`node scripts/sql-function-index.mjs\` a partir de \`supabase/baseline/schema.sql\` (até \`${through}\`). Não edite à mão.\n\n`;
md += `- **Definição vigente:** o link de cada função abre \`supabase/sql-functions/<schema>/<nome>.sql\`. Para alterar, edite o arquivo e gere a migration com \`node scripts/sql-function-files.mjs migration <nome> <schema.função>\`.\n`;
md += `- **Chamada pelo app:** arquivos de \`src/\` que usam \`.rpc("nome")\`. Vazio = chamada só pelo banco (gatilho, outra função, cron SQL) ou por \`/api/v1\` via outra função.\n`;
md += `- **Última migration:** a mais recente que contém \`create or replace function\` dela; **versões** = quantas migrations a definiram.\n`;
md += `- O domínio vem do nome da função (heurística); confira o corpo antes de concluir.\n\n`;
md += `| Domínio | Funções | Chamadas pelo app |\n|---|---:|---:|\n`;
for (const d of order) md += `| [${d}](#${d.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 -]/g, "").replace(/ /g, "-")}) | ${groups.get(d).length} | ${groups.get(d).filter((f) => callers.has(f.name)).length} |\n`;
md += `| **Total** | **${unique.length}** | **${unique.filter((f) => callers.has(f.name)).length}** |\n`;
for (const d of order) {
  md += `\n## ${d}\n\n| Função | Versões | Última migration | Chamada pelo app |\n|---|---:|---|---|\n`;
  for (const f of groups.get(d).sort((a, b) => `${a.schema}.${a.name}`.localeCompare(`${b.schema}.${b.name}`))) {
    const key = `${f.schema}.${f.name}`;
    const used = [...(callers.get(f.name) ?? [])].sort();
    const shown = used.slice(0, 3).map((u) => `\`${short(u)}\``).join(", ") + (used.length > 3 ? ` +${used.length - 3}` : "");
    md += `| [\`${key}\`](../../supabase/sql-functions/${f.schema}/${f.name}.sql) | ${definitions.get(key) ?? "—"} | ${lastDefined.get(key) ? `\`${lastDefined.get(key).replace(/\.sql$/, "")}\`` : "—"} | ${shown || "—"} |\n`;
  }
}
writeFileSync(join(root, "docs/arquitetura/funcoes-sql.md"), md);
console.log(`${unique.length} functions in ${order.length} domains; ${unique.filter((f) => callers.has(f.name)).length} called by the app`);
