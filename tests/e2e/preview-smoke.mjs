// Browser smoke test of every static page of the four panels, in preview mode (fictitious data, read only).
// Fails on an HTTP error of the main document, a JavaScript or hydration error, an unexpected redirect, a load
// timeout or a horizontal page scroll at phone width. Iframe documents are checked and reported on their own line.
// Usage: node tests/e2e/preview-smoke.mjs [baseUrl] [width]
//   CHROME_PATH overrides the browser (default: Edge on Windows, google-chrome elsewhere).
//   SMOKE_AREAS=loja,operador limits the panels. The customer area needs ENABLE_PRODUCTION_DEMO_PREVIEW=true
//   in the dev server process (local preview only); without it its pages are reported as skipped, not passed.
import { spawn } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classifyVisit } from "./smoke-classify.mjs";

const base = process.argv[2] ?? "http://localhost:3000";
const width = Number(process.argv[3] ?? 390);
const AREAS = [
  { role: "store_admin", dir: "loja" },
  { role: "operator", dir: "operador" },
  { role: "field_agent", dir: "rua" },
  { role: "store_admin", dir: "cliente/(app)", prefix: "cliente", customer: true },
].filter((area) => !process.env.SMOKE_AREAS || process.env.SMOKE_AREAS.split(",").includes(area.dir.split("/")[0]));
// Pages that need a link, a code or a real session even in preview; their routes are covered by unit tests.
const SKIP = new Map([
  ["/operador/demonstracao", "gera link assinado; exige sessão real"],
  ["/loja/tv", "tela de TV com código de pareamento"],
]);
// Redirects that are part of the page's contract in preview.
const EXPECTED_REDIRECTS = new Map([["/operador", "/operador/caixa"], ["/cliente", "/cliente/inicio"],
  ["/operador/configuracoes/contratos-loja/filiais", "/operador/configuracoes/contratos-loja"],
  ["/cliente/indique", "/cliente/mais"], // the demo has no customer session, so no referral program
  ["/loja/recebiveis", "/loja/repasses"], ["/operador/feriados", "/operador/configuracoes/feriados"], // saved-link aliases
]);
const EXPECTED_DENIALS = new Map([["/operador/funcoes", "/acesso-negado"]]);
const TIMEOUT_MS = 20_000;

async function staticPages(dir, prefix = dir) {
  const pages = [];
  const walk = async (folder, path) => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (!entry.isDirectory()) { if (entry.name === "page.tsx") pages.push(path || `/${prefix}`); continue; }
      if (entry.name.startsWith("[") || entry.name.startsWith("_") || entry.name.startsWith("@")) continue;
      const segment = entry.name.startsWith("(") ? "" : `/${entry.name}`;
      await walk(join(folder, entry.name), path ? path + segment : `/${prefix}${segment}`);
    }
  };
  await walk(join("src/app", dir), "");
  return [...new Set(pages)].sort();
}

const profile = await mkdtemp(join(tmpdir(), "cmp-smoke-"));
const port = 9333;
const chromeArgs = ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "about:blank"];
if (process.platform !== "win32") chromeArgs.splice(-1, 0, "--no-sandbox");
const browserPath = process.env.CHROME_PATH ?? (process.platform === "win32" ? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" : "google-chrome");
const chrome = spawn(browserPath, chromeArgs, { stdio: "ignore" });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let targets;
for (let i = 0; i < 50 && !targets; i++) { await pause(200); targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => null); }
if (!targets) throw new Error("Chrome did not start");
const ws = new WebSocket(targets.find((target) => target.type === "page").webSocketDebuggerUrl);
await new Promise((resolve) => { ws.onopen = resolve; });
let sequence = 0, mainFrameId = null;
let visit = { errors: [], mainStatus: 0, iframes: [], loaded: false };
const pending = new Map();
ws.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  if (message.method === "Page.loadEventFired") visit.loaded = true;
  if (message.method === "Runtime.exceptionThrown") visit.errors.push(message.params.exceptionDetails.exception?.description?.split("\n")[0] ?? message.params.exceptionDetails.text);
  if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") visit.errors.push(message.params.args.map((arg) => arg.value ?? arg.description ?? "").join(" ").slice(0, 200));
  if (message.method === "Network.responseReceived" && message.params.type === "Document") {
    const { frameId, response } = message.params;
    if (frameId === mainFrameId) visit.mainStatus = response.status;
    else visit.iframes.push({ status: response.status, path: new URL(response.url).pathname });
  }
  if (message.id && pending.has(message.id)) { const task = pending.get(message.id); pending.delete(message.id); if (message.error) task.reject(new Error(message.error.message)); else task.resolve(message.result); }
};
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++sequence; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true })).result.value;
await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
mainFrameId = (await send("Page.getFrameTree")).frameTree.frame.id;
await send("Network.setBypassServiceWorker", { bypass: true });
await send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width < 700 });

const results = { passed: [], failed: [], skipped: [], denied: [], iframe: [] };
const started = Date.now();
for (const area of AREAS) {
  await send("Network.clearBrowserCookies");
  // The customer demo is its own cookie; a panel preview role would (correctly) keep /cliente closed in production mode.
  const cookies = area.customer ? [["cmp_cliente_demo", "1"]] : [["cmp_preview_role", area.role], ["cmp_preview_browser", "1"]];
  for (const [name, value] of cookies) await send("Network.setCookie", { name, value, url: base });
  for (const page of await staticPages(area.dir, area.prefix)) {
    if (SKIP.has(page)) { results.skipped.push(`${page}: ${SKIP.get(page)}`); continue; }
    visit = { errors: [], mainStatus: 0, iframes: [], loaded: false };
    const t0 = Date.now();
    await send("Page.navigate", { url: base + page });
    let ready = false;
    while (Date.now() - t0 < TIMEOUT_MS) { if (visit.loaded && (await evaluate("document.readyState").catch(() => "")) === "complete") { ready = true; break; } await pause(100); }
    await pause(400);
    const finalPath = await evaluate("location.pathname").catch(() => "");
    const overflow = ready ? await evaluate("document.documentElement.scrollWidth - innerWidth") : 0;
    const { loaded: _loaded, ...seen } = visit;
    const outcome = classifyVisit({ page, ready, finalPath, overflow, ...seen, expectedRedirect: EXPECTED_REDIRECTS.get(page) === finalPath,
      expectedDenialPath: EXPECTED_DENIALS.get(page), customer: area.customer });
    const ms = Date.now() - t0;
    if (outcome.skipped) results.skipped.push(`${page}: ${outcome.skipped}`);
    else if (outcome.problems.length) results.failed.push(`${page}: ${outcome.problems.join(" | ")}`);
    else if (outcome.denied) results.denied.push(`${page}: perfil do operador legado sem acesso`);
    else results.passed.push(`${page} (${ms} ms)`);
    for (const frame of outcome.iframeProblems) results.iframe.push(`${page}: ${frame}`);
  }
}
ws.close(); chrome.kill();
await rm(profile, { recursive: true, force: true }).catch(() => undefined);
console.log(`width ${width}px · ${results.passed.length} passed, ${results.failed.length} failed, ${results.denied.length} expected denials, ${results.skipped.length} skipped, ${results.iframe.length} iframe problems · ${Math.round((Date.now() - started) / 1000)}s`);
for (const line of results.failed) console.log(`FAIL ${line}`);
for (const line of results.iframe) console.log(`IFRAME ${line}`);
for (const line of results.skipped) console.log(`SKIP ${line}`);
for (const line of results.denied) console.log(`DENY ${line}`);
if (process.env.SMOKE_VERBOSE) for (const line of results.passed) console.log(`ok   ${line}`);
process.exit(results.failed.length || results.iframe.length ? 1 : 0);
