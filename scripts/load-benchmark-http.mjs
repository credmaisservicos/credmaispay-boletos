import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { delimiter, dirname, join, resolve } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

export function httpBenchmarkConfig(env = process.env) {
  const { POSTGREST_BIN, CM_NEXT_STANDALONE_SERVER, CM_LOAD_AUTH_COOKIE } = env;
  if (!POSTGREST_BIN || !CM_NEXT_STANDALONE_SERVER) {
    throw new Error("Informe POSTGREST_BIN e CM_NEXT_STANDALONE_SERVER para medir HTTP.");
  }
  const postgrest = resolve(POSTGREST_BIN);
  const next = resolve(CM_NEXT_STANDALONE_SERVER);
  const buildId = join(dirname(next), ".next", "BUILD_ID");
  if (!existsSync(postgrest) || !existsSync(next) || !existsSync(buildId)) {
    throw new Error("Verifique o executável do PostgREST e o build standalone do app.");
  }
  if (CM_LOAD_AUTH_COOKIE && !/^sb-[a-z0-9-]+-auth-token$/.test(CM_LOAD_AUTH_COOKIE)) {
    throw new Error("CM_LOAD_AUTH_COOKIE deve ser o nome do cookie gerado pelo cliente Supabase no build.");
  }
  return {
    postgrest, next, buildId: readFileSync(buildId, "utf8").trim(),
    cookieNames: [...new Set(["sb-127-auth-token", CM_LOAD_AUTH_COOKIE].filter(Boolean))],
  };
}

export async function benchmarkHttp({ port, operator, concurrency, perWorker, targetMs, customers }, config) {
  const rest = "http://127.0.0.1:54336";
  const auth = "http://127.0.0.1:54337";
  const app = "http://127.0.0.1:54338";
  const secret = randomBytes(40).toString("hex");
  const expiry = Math.floor(Date.now() / 1000) + 3600;
  const b64 = (item) => Buffer.from(JSON.stringify(item)).toString("base64url");
  const token = (role) => {
    const unsigned = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: operator, role, aal: "aal2", exp: expiry });
    return unsigned + "." + createHmac("sha256", secret).update(unsigned).digest("base64url");
  };
  const user = {
    id: operator, aud: "authenticated", role: "authenticated", email: "operador-carga@example.invalid",
    app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z",
    factors: [{ id: "benchmark-factor", factor_type: "totp", status: "verified", friendly_name: "Aplicativo" }],
  };
  const operatorToken = token("authenticated");
  const serviceToken = token("service_role");
  const session = b64({ access_token: operatorToken, refresh_token: "qa-refresh", expires_in: 3600, expires_at: expiry, token_type: "bearer", user });
  const pathName = process.platform === "win32" ? "Path" : "PATH";
  const osEnv = { [pathName]: process.env[pathName] ?? process.env.PATH };
  if (process.platform === "win32") osEnv.SystemRoot = process.env.SystemRoot;
  const env = {
    ...osEnv, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_SUPABASE_URL: auth, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "local-test-key", SUPABASE_SECRET_KEY: secret,
    SUPABASE_INTERNAL_URL: auth, SUPABASE_REST_INTERNAL_URL: rest, SUPABASE_AUTH_INTERNAL_URL: auth,
    HOSTNAME: "127.0.0.1", PORT: "54338", APP_URL: app, TZ: "America/Sao_Paulo",
  };
  const gateway = createServer((request, response) => {
    if (!["/user", "/auth/v1/user"].includes(request.url) || request.headers.authorization !== "Bearer " + operatorToken) {
      response.writeHead(401).end();
      return;
    }
    response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(user));
  });
  const processes = [];
  const logs = new Map();
  function start(name, command, args, options) {
    const child = spawn(command, args, { ...options, windowsHide: true });
    processes.push(child);
    logs.set(name, "");
    child.on("error", error => logs.set(name, error.message));
    for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => logs.set(name, (logs.get(name) + chunk).slice(-1500)));
  }
  async function listen(url, path) {
    for (let attempt = 0; attempt < 80; attempt++) {
      const status = await fetch(url + path, { signal: AbortSignal.timeout(1500) }).then(async r => {
        await r.body?.cancel();
        return r.status;
      }).catch(() => 0);
      if (status === 200) return;
      await delay(250);
    }
    throw new Error("HTTP service not ready " + url + path + " " + JSON.stringify(Object.fromEntries(logs)));
  }
  try {
    await new Promise((done, fail) => gateway.once("error", fail).listen(54337, "127.0.0.1", done));
    start("PostgREST", config.postgrest, [], { env: {
      ...osEnv, [pathName]: [process.env.PG_BIN, osEnv[pathName]].join(delimiter),
      PGRST_DB_URI: "postgresql://authenticator@127.0.0.1:" + port + "/postgres",
      PGRST_DB_SCHEMAS: "public", PGRST_DB_ANON_ROLE: "anon", PGRST_DB_POOL: "10",
      PGRST_SERVER_HOST: "127.0.0.1", PGRST_SERVER_PORT: "54336", PGRST_DB_MAX_ROWS: "1000",
      PGRST_JWT_SECRET: secret, PGRST_DB_TX_END: "rollback", PGRST_LOG_LEVEL: "error",
    } });
    await listen(rest, "/");
    start("Next", process.execPath, [config.next], { cwd: dirname(config.next), env });
    await listen(app, "/entrar");
    console.log(JSON.stringify({ stage: "http-ready", buildId: config.buildId, auth: "synthetic", writes: "rollback" }));
    const customerName = "Cliente Carga " + String(customers).padStart(6, "0");
    const pages = [
      ["lojas/lista-e-metricas", "/operador/lojas", /<h1>Lojas<\/h1>/],
      ["clientes/lista-completa", "/operador/clientes", new RegExp("<span>" + customers + " clientes</span>")],
      ["clientes/busca-exata", "/operador/clientes?q=" + encodeURIComponent(customerName), new RegExp("<(?:a|strong)\\b[^>]*>" + customerName + "</(?:a|strong)>")],
      ["vendas/pagina-e-agregados", "/operador/vendas", /<h1>Vendas<\/h1>/],
      ["fila/primeira-pagina", "/operador/fila", /Cliente Carga/],
      ["conciliacao/pagina-e-resumo", "/operador/conciliacao", /<h1>Conciliação<\/h1>/],
    ];
    const requests = pages.map(([name, path, marker]) => [name, async () => {
      const response = await fetch(app + path, {
        headers: {
          accept: "text/html",
          cookie: config.cookieNames.map(name => name + "=base64-" + session).join("; "),
        },
        redirect: "manual", signal: AbortSignal.timeout(30_000),
      });
      assert.equal(response.status, 200, name + " " + (response.headers.get("location") ?? ""));
      const html = await response.text();
      const heading = html.match(/<h1[^>]*>([^<]*)<\/h1>/)?.[1] ?? "";
      assert.ok(marker.test(html.replace(/<!--[\s\S]*?-->/g, "")), name + " " + heading);
      assert.ok(!/Não foi possível carregar (?:os clientes|a fila|as vendas|a conciliação|todos os indicadores da rede)/.test(html), name + " " + heading);
    }]);
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
    for (const [name, rpc, body, count] of [
      ["cron/parcelas-candidatas-ao-carne", "carnet_installments_to_issue", { p_today: today, p_limit: 24 }, 24],
      ["cron/operacoes-incertas", "due_uncertain_asaas_charges", { p_environment: "sandbox" }, 5],
      ["cron/reserva-de-webhooks", "claim_asaas_webhooks", { p_environment: "sandbox", p_limit: 4 }, 4],
    ]) {
      requests.push([name, async () => {
        const response = await fetch(rest + "/rpc/" + rpc, {
          method: "POST", body: JSON.stringify(body),
          headers: { authorization: "Bearer " + serviceToken, "content-type": "application/json" },
          signal: AbortSignal.timeout(30_000),
        });
        assert.equal(response.status, 200, name);
        assert.equal((await response.json()).length, count, name);
      }]);
    }
    const workers = Array.from({ length: concurrency });
    const exceeded = [];
    const failed = [];
    const settle = async (results) => {
      const settled = await Promise.allSettled(results);
      const error = settled.find(item => item.status === "rejected");
      if (error) throw error.reason;
      return settled.map(item => item.value);
    };
    for (const [name, run] of requests) {
      try {
        await settle(workers.map(run));
        const groups = await settle(workers.map(async () => {
          const times = [];
          for (let i = 0; i < perWorker; i++) {
            const before = performance.now();
            await run();
            times.push(performance.now() - before);
          }
          return times;
        }));
        const times = groups.flat().sort((a, b) => a - b);
        const result = {
          name, n: times.length, p50Ms: Number(times[Math.ceil(times.length * 0.5) - 1].toFixed(1)),
          p95Ms: Number(times[Math.ceil(times.length * 0.95) - 1].toFixed(1)), maxMs: Number(times.at(-1).toFixed(1)),
        };
        console.log(JSON.stringify(result));
        if (result.p95Ms >= targetMs) exceeded.push(name);
      } catch (error) {
        failed.push(name);
        console.log(JSON.stringify({ name, error: error.message }));
      }
    }
    console.log(JSON.stringify({ stage: "http-complete", exceeded, failed }));
    if (failed.length) process.exitCode = 1;
    else if (exceeded.length) process.exitCode = 2;
  } finally {
    for (const child of processes) child.kill();
    gateway.closeAllConnections();
    await new Promise(resolve => gateway.close(resolve));
  }
}
