// PG_BIN and PG_MODULES point to the same native tools as run-sql-tests-local.mjs.
// No existing database can be selected. The benchmark owns a disposable loopback cluster.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { cpus, tmpdir, totalmem } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { benchmarkHttp, httpBenchmarkConfig } from "./load-benchmark-http.mjs";

const bin = process.env.PG_BIN;
const modules = process.env.PG_MODULES;
if (!bin || !modules) throw new Error("PG_BIN and PG_MODULES are required");
const args = process.argv.slice(2);
const modes = ["--http", "--explain-stores", "--diagnose-sales"];
if (new Set(args).size !== args.length || args.some((arg) => !["--smoke", ...modes, "--wait-for-measurements"].includes(arg))
  || modes.filter((mode) => args.includes(mode)).length > 1) {
  throw new Error("Usage: node scripts/run-load-benchmark-local.mjs [--smoke] [--http | --explain-stores | --diagnose-sales] [--wait-for-measurements]");
}
const httpConfig = args.includes("--http") ? httpBenchmarkConfig() : null;
const smoke = args.includes("--smoke");
const explainStores = args.includes("--explain-stores");
const diagnoseSales = args.includes("--diagnose-sales");
const waitForMeasurements = args.includes("--wait-for-measurements");
const divisor = smoke ? 100 : diagnoseSales ? 10 : 1;
const concurrency = smoke && !diagnoseSales ? 1 : 4;
const perWorker = smoke && !diagnoseSales ? 2 : 6;
const targetMs = 1500;
const stores = 3000 / divisor, customers = 300000 / divisor, sales = 100000 / divisor;
const queued = 24000 / divisor, events = 20000 / divisor;
const operator = "f9010000-0000-4000-8000-000000000001";
const { Client } = createRequire(join(resolve(modules), "noop.js"))("pg");
const root = resolve(import.meta.dirname, "..");
const port = 54332;
const host = "127.0.0.1";
const data = mkdtempSync(join(tmpdir(), "cmp-load-qa-"));
const exe = (name) => join(bin, process.platform === "win32" ? `${name}.exe` : name);
const migrations = readdirSync(join(root, "supabase/migrations")).filter((file) => file.endsWith(".sql")).sort();
const row = async (db, text, values) => (await db.query(text, values)).rows[0];
const elapsedMs = (start) => Math.round(performance.now() - start);
const storePage = "select id,name,slug,active,created_at,person_type,cnpj,owner_cpf,legal_name,segment,responsible_name,responsible_phone,whatsapp,phone,email,postal_code,address_line,address_number,city,state,payout_method,parent_store_id from public.stores order by name,id limit 1000 offset $1";
const storeMetrics = "select * from public.operator_store_directory_metrics($1::uuid[],$2::date) order by store_id";
const salesPage = "select public.operator_sales_page(p_today=>current_date,p_page=>1) result";
let monthlySeries = "select * from public.operator_monthly_series(12,null)";
const claimsFor = (role) => JSON.stringify({ sub: operator, role, aal: "aal2" });
let started = false;
let salesUsesRpc = false;
let storesUseSnapshot = false;

async function connect() {
  const db = new Client({ host, port, user: "postgres", database: "postgres", ssl: false, connectionTimeoutMillis: 7000 });
  await db.connect();
  const { current_setting: actual } = await row(db, "select current_setting('data_directory')");
  assert.equal(resolve(actual).toLowerCase(), resolve(data).toLowerCase(), "connected outside the benchmark cluster");
  await db.query("set timezone='America/Sao_Paulo'; set statement_timeout='90s'");
  return db;
}

async function awaitMeasurementSignal() {
  const releaseFile = join(data, "qa-start-measurements");
  const timeoutMs = 15 * 60_000;
  const deadline = performance.now() + timeoutMs;
  console.log(JSON.stringify({ stage: "waiting-for-measurements", releaseFile, timeoutMs }));
  while (!existsSync(releaseFile)) {
    if (performance.now() >= deadline) throw new Error("Timed out waiting to start measurements");
    await delay(250);
  }
  console.log(JSON.stringify({ stage: "measurements-released" }));
}

const scenarios = [
  ["lojas/lista-e-metricas", "authenticated", async (db) => {
    const ids = [];
    for (let offset = 0; ; offset += 1000) {
      const page = await db.query(storePage, [offset]);
      ids.push(...page.rows.map(({ id }) => id));
      if (page.rowCount < 1000) break;
    }
    assert.equal(ids.length, stores);
    if (storesUseSnapshot) {
      const { result } = await row(db, "select public.operator_store_directory_snapshot(current_date-30) result");
      assert.deepEqual(result.map((metric) => metric.store_id), ids.sort());
      return;
    }
    let metrics = 0;
    for (let i = 0; i < ids.length; i += 500) {
      metrics += (await db.query("select * from public.operator_store_directory_metrics($1::uuid[],current_date-30)", [ids.slice(i, i + 500)])).rowCount;
    }
    assert.equal(metrics, stores);
  }],
  ["clientes/lista-completa", "authenticated", async (db) => {
    const { result } = await row(db, "select public.operator_customer_list(null,null,50,0) result");
    assert.equal(result.total, customers);
    assert.equal(result.rows.length, 50);
  }],
  ["clientes/busca-exata", "authenticated", async (db) => {
    const customer = `Cliente Carga ${String(customers).padStart(6, "0")}`;
    const { result } = await row(db, "select public.operator_customer_list($1,null,50,0) result", [customer]);
    assert.ok(result.rows.some((item) => item.name === customer));
  }],
  ["vendas/pagina-e-agregados", "authenticated", async (db) => {
    if (salesUsesRpc) {
      const { result } = await row(db, salesPage);
      assert.equal(result.total, sales);
      assert.equal(result.rows.length, 50);
    } else {
      // Keep the original read shape when reproducing the baseline before sales paging shipped.
      const { total } = await row(db, "select count(*)::int total from public.sales");
      assert.equal(total, sales);
      const page = await db.query("select id,store_id,application_id,status,sale_amount_cents,entry_cents,installment_count,total_installments_cents,entry_status,created_at from public.sales order by created_at desc limit 50");
      assert.equal(page.rowCount, 50);
      const apps = await db.query("select id,protocol,customer_id from public.applications where id=any($1::uuid[])", [page.rows.map((item) => item.application_id)]);
      assert.equal(apps.rowCount, 50);
      const branches = await db.query("select id,name from public.stores where id=any($1::uuid[])", [page.rows.map((item) => item.store_id)]);
      assert.equal(branches.rowCount, Math.min(50, stores));
      const parts = await db.query("select sale_id,status,due_on,amount_cents from public.installments where sale_id=any($1::uuid[])", [page.rows.map((item) => item.id)]);
      assert.equal(parts.rowCount, 500);
      const buyers = await db.query("select id,full_name from public.customers where id=any($1::uuid[])", [apps.rows.map((item) => item.customer_id)]);
      assert.equal(buyers.rowCount, 50);
    }
    assert.equal((await db.query(monthlySeries)).rowCount, 12);
  }],
  ["fila/primeira-pagina", "authenticated", async (db) => {
    const { result } = await row(db, "select public.operator_analysis_queue(1,'todos') result");
    assert.equal(result.count, queued);
    assert.equal(result.items.length, 40);
  }],
  ["conciliacao/pagina-e-resumo", "authenticated", async (db) => {
    const { result } = await row(db, "select public.operator_reconciliation_page(null,1) result");
    assert.equal(result.count, events / 4 + events / 10);
    assert.equal(result.items.length, Math.min(100, result.count));
    const summary = await db.query("select * from public.operator_reconciliation_summary()");
    assert.equal(summary.rows.reduce((total, item) => total + Number(item.item_count), 0), result.count);
  }],
  ["cron/parcelas-candidatas-ao-carne", "service_role", async (db) => {
    assert.equal((await db.query("select * from public.carnet_installments_to_issue(current_date,24)")).rowCount, 24);
  }],
  ["cron/operacoes-incertas", "service_role", async (db) => {
    assert.equal((await db.query("select * from public.due_uncertain_asaas_charges('sandbox')")).rowCount, 5);
  }],
  ["cron/reserva-de-webhooks", "service_role", async (db) => {
    await db.query("begin");
    try {
      assert.equal((await db.query("select * from public.claim_asaas_webhooks('sandbox',4)")).rowCount, 4);
    } finally {
      await db.query("rollback");
    }
  }],
];

async function bench([name, role, run], workers) {
  for (const db of workers) {
    await db.query("reset role");
    await db.query("select set_config('request.jwt.claims',$1,false)", [claimsFor(role)]);
    await db.query(role === "authenticated" ? "set role authenticated" : "set role service_role");
  }
  await Promise.all(workers.map(run)); // one warm-up invocation per worker
  const groups = await Promise.all(workers.map(async (db) => {
    const times = [];
    for (let i = 0; i < perWorker; i++) {
      const before = performance.now();
      await run(db);
      times.push(performance.now() - before);
    }
    return times;
  }));
  const times = groups.flat().sort((a, b) => a - b);
  const rounded = (value) => Number(value.toFixed(1));
  const p95 = times[Math.ceil(times.length * 0.95) - 1];
  return {
    name, n: times.length, minMs: rounded(times[0]), p50Ms: rounded(times[Math.ceil(times.length * 0.50) - 1]),
    p95Ms: rounded(p95), maxMs: rounded(times.at(-1)), targetMet: p95 < targetMs,
  };
}

async function explainStoreMetrics(db) {
  await db.query("reset role");
  // Both variants use the same visibility map, so index-only scans can be compared.
  await db.query("vacuum (analyze) public.installments");
  await db.query("select set_config('request.jwt.claims',$1,false)", [claimsFor("authenticated")]);
  await db.query("set role authenticated");
  const firstPage = await db.query(storePage, [0]);
  const { since } = await row(db, "select (current_date-30)::text since");
  const params = [firstPage.rows.slice(0, 500).map(({ id }) => id), since];
  const { prosrc } = await row(db, "select prosrc from pg_proc where oid='public.operator_store_directory_metrics(uuid[],date)'::regprocedure");
  const inner = prosrc.match(/\breturn query\s+([\s\S]+);\s*end\s*;?\s*$/i)?.[1];
  assert.ok(inner, "metrics RPC should contain one RETURN QUERY for EXPLAIN");
  // Read the migrated query itself so the probe retains the current lateral aggregates and RLS.
  const sql = inner.replace(/\bp_stores\b/g, "$1::uuid[]").replace(/\bp_since\b/g, "$2::date");
  const inspect = async (name, query, values) => {
    await db.query(query, values);
    const result = await row(db, "explain (analyze,buffers,format json) " + query, values);
    console.log(JSON.stringify({ stage: "explain", name, plan: result["QUERY PLAN"][0] }));
  };
  const previous = await db.query(storeMetrics, params);
  await inspect("lojas/primeira-pagina", storePage, [0]);
  await inspect("lojas/metricas-atuais", sql, params);
  await db.query("reset role");
  await db.query("create index load_open_installments_cover_idx on public.installments (store_id) include (amount_cents,due_on) where status not in ('paid','cancelled')");
  await db.query("analyze public.installments");
  await db.query("set role authenticated");
  const candidate = await db.query(storeMetrics, params);
  assert.equal(candidate.rowCount, Math.min(stores, 500));
  assert.deepEqual(candidate.rows, previous.rows);
  await inspect("lojas/metricas-indice-cobertura", sql, params);
  console.log(JSON.stringify({ stage: "explain-store-results", stores: candidate.rowCount, resultsEqual: true }));
}

async function diagnoseSalesPlans() {
  assert.ok(salesUsesRpc, "sales diagnostics require the paginated RPC");
  for (const mode of ["auto", "force_custom_plan", "force_generic_plan"]) {
    const workers = [];
    try {
      for (let index = 0; index < concurrency; index++) {
        const db = await connect();
        workers.push(db);
        await db.query("select set_config('plan_cache_mode',$1,false),set_config('request.jwt.claims',$2,false)",
          [mode, claimsFor("authenticated")]);
        await db.query("set role authenticated");
      }
      const samples = await Promise.all(workers.map(async (db) => {
        const results = [];
        for (let call = 0; call <= perWorker; call++) {
          const beforePage = performance.now();
          const { result } = await row(db, salesPage);
          const pageMs = elapsedMs(beforePage);
          assert.equal(result.total, sales);
          assert.equal(result.rows.length, 50);
          const beforeMonthly = performance.now();
          assert.equal((await db.query(monthlySeries)).rowCount, 12);
          results.push({ call: call + 1, pageMs, monthlyMs: elapsedMs(beforeMonthly) });
        }
        return results;
      }));
      console.log(JSON.stringify({ stage: "diagnose-sales", mode, samples }));
    } finally {
      await Promise.all(workers.map((db) => db.end()));
    }
  }
}

try {
  execFileSync(exe("initdb"), ["-D", data, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--locale=C"], { stdio: "ignore" });
  execFileSync(exe("pg_ctl"), ["-D", data, "-l", join(data, "server.log"), "-o", `-p ${port} -c listen_addresses=${host} -c fsync=off`, "-w", "start"], { stdio: "ignore" });
  started = true;
  const admin = await connect();
  try {
    const { server_version: version } = await row(admin, "show server_version");
    const beforeMigrations = performance.now();
    await admin.query(readFileSync(join(root, "tests/db/_supabase-shim/bootstrap.sql"), "utf8"));
    for (const file of migrations) {
      try {
        await admin.query(`begin;\n${readFileSync(join(root, "supabase/migrations", file), "utf8")}\n;commit;`);
      } catch (cause) {
        throw new Error(`Migration failed: ${file}`, { cause });
      }
    }
    console.log(JSON.stringify({ stage: "migrations", n: migrations.length, ms: elapsedMs(beforeMigrations) }));
    ({ enabled: salesUsesRpc } = await row(admin, "select to_regprocedure('public.operator_sales_page(date,uuid,text,date,date,text,integer,boolean,timestamptz,uuid)') is not null enabled"));
    const { enabled: salesUsesMonthlyTotals } = await row(admin, "select to_regprocedure('public.operator_sales_monthly_totals(integer,uuid)') is not null enabled");
    if (salesUsesMonthlyTotals) monthlySeries = "select * from public.operator_sales_monthly_totals(12,null)";
    ({ enabled: storesUseSnapshot } = await row(admin, "select to_regprocedure('public.operator_store_directory_snapshot(date)') is not null enabled"));
    await admin.query("set statement_timeout='15min'; set synchronous_commit=off");
    await admin.query("select set_config('qa.load.divisor',$1,false)", [String(divisor)]);
    const beforeSeed = performance.now();
    const fixture = readFileSync(join(root, "scripts/load-benchmark-seed.sql"), "utf8").split(/^-- carga: (.+)$/m);
    const setup = fixture.shift();
    await admin.query(setup);
    const batchSizes = { clientes: customers, solicitacoes: sales + queued, vendas: sales, parcelas: sales };
    for (let i = 0; i < fixture.length; i += 2) {
      const name = fixture[i];
      const statement = fixture[i + 1];
      const beforePart = performance.now();
      if (name === "eventos") {
        await admin.query(statement);
      } else {
        assert.ok(Object.hasOwn(batchSizes, name), "unknown fixture phase");
        // Commits release the per-CPF advisory locks taken by the normal retention guard triggers.
        for (let first = 1; first <= batchSizes[name]; first += 1500) {
          await admin.query("select set_config('qa.load.first',$1,false),set_config('qa.load.last',$2,false)", [
            String(first), String(first + 1499),
          ]);
          await admin.query(statement);
        }
      }
      console.log(JSON.stringify({ stage: "seed-part", name, ms: elapsedMs(beforePart) }));
    }
    const volume = await row(admin, `
      select (select count(*)::int from public.stores) stores,
        (select count(*)::int from public.customers) customers,
        (select count(*)::int from public.installments) installments,
        (select count(*)::int from public.sales) sales,
        (select count(*)::int from public.applications where status in ('submitted','in_review','needs_information')) queued,
        (select count(*)::int from public.asaas_operations) operations,
        (select count(*)::int from public.provider_webhook_events) payment_events,
        (select count(*)::int from private.asaas_webhook_queue) webhook_queue
    `);
    assert.deepEqual(volume, { stores, customers, installments: sales * 10, sales, queued, operations: events, payment_events: events, webhook_queue: events });
    const objects = { stage: "seed", smoke, dbVersion: version, platform: process.platform, cpu: cpus()[0]?.model,
      cpuThreads: cpus().length, memoryGib: Number((totalmem() / 2 ** 30).toFixed(1)), concurrency, targetMs,
      salesUsesRpc, salesUsesMonthlyTotals, storesUseSnapshot, diagnoseSales, ms: elapsedMs(beforeSeed), volume };
    console.log(JSON.stringify(objects));
  } finally {
    await admin.end();
  }
  if (waitForMeasurements) await awaitMeasurementSignal();
  if (httpConfig) {
    await benchmarkHttp({ port, operator, concurrency, perWorker, targetMs, customers }, httpConfig);
  } else if (diagnoseSales) {
    await diagnoseSalesPlans();
  } else {
    const workers = [];
    try {
      for (let i = 0; i < concurrency; i++) workers.push(await connect());
      const exceeded = [];
      for (const scenario of scenarios) {
        const result = await bench(scenario, workers);
        console.log(JSON.stringify(result));
        if (!result.targetMet) exceeded.push(result.name);
      }
      if (explainStores) await explainStoreMetrics(workers[0]);
      console.log(JSON.stringify({ stage: "complete", exceeded }));
      if (exceeded.length) process.exitCode = 2;
    } finally {
      await Promise.all(workers.map((db) => db.end()));
    }
  }
} finally {
  if (started) execFileSync(exe("pg_ctl"), ["-D", data, "-m", "fast", "-w", "stop"], { stdio: "ignore" });
  rmSync(data, { recursive: true, force: true });
}
