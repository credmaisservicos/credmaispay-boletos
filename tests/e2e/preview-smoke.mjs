// Browser smoke test of every static page of the four panels, in preview mode (fictitious data, read only).
// Fails on an HTTP error, a JavaScript or hydration error, or a horizontal page scroll at phone width.
// Usage: node tests/e2e/preview-smoke.mjs [baseUrl]   (CHROME_PATH overrides the browser; default google-chrome)
import { spawn } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const base = process.argv[2] ?? "http://localhost:3000";
const AREAS = [
  { role: "store_admin", dir: "loja" },
  { role: "operator", dir: "operador" },
  { role: "field_agent", dir: "rua" },
  { role: "store_admin", dir: "cliente/(app)", prefix: "cliente" },
];
// Pages that need a link, a code or a real session even in preview; their routes are covered by unit tests.
const SKIP = new Set(["/operador/demonstracao", "/loja/tv"]);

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
  return [...new Set(pages)].filter((page) => !SKIP.has(page)).sort();
}

const profile = await mkdtemp(join(tmpdir(), "cmp-smoke-"));
const chromeArgs = ["--headless=new", "--remote-debugging-port=9333", `--user-data-dir=${profile}`, "--no-first-run", "about:blank"];
if (process.platform !== "win32") chromeArgs.splice(-1, 0, "--no-sandbox");
const chrome = spawn(process.env.CHROME_PATH ?? "google-chrome", chromeArgs, { stdio: "ignore" });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let targets;
for (let i = 0; i < 50 && !targets; i++) { await pause(200); targets = await fetch("http://127.0.0.1:9333/json/list").then((r) => r.json()).catch(() => null); }
if (!targets) throw new Error("Chrome did not start");
const ws = new WebSocket(targets.find((target) => target.type === "page").webSocketDebuggerUrl);
await new Promise((resolve) => { ws.onopen = resolve; });
let sequence = 0, errors = [], documentStatus = 0;
const pending = new Map();
ws.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.exception?.description?.split("\n")[0] ?? message.params.exceptionDetails.text);
  if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") errors.push(message.params.args.map((arg) => arg.value ?? arg.description ?? "").join(" ").slice(0, 200));
  if (message.method === "Network.responseReceived" && message.params.type === "Document") documentStatus = message.params.response.status;
  if (message.id && pending.has(message.id)) { const task = pending.get(message.id); pending.delete(message.id); if (message.error) task.reject(new Error(message.error.message)); else task.resolve(message.result); }
};
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++sequence; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true })).result.value;
await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
await send("Network.setBypassServiceWorker", { bypass: true });
await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });

const failures = [];
let visited = 0;
for (const area of AREAS) {
  await send("Network.clearBrowserCookies");
  for (const [name, value] of [["cmp_preview_role", area.role], ["cmp_preview_browser", "1"], ["cmp_cliente_demo", "1"]]) await send("Network.setCookie", { name, value, url: base });
  for (const page of await staticPages(area.dir, area.prefix)) {
    errors = []; documentStatus = 0;
    await send("Page.navigate", { url: base + page });
    for (let i = 0; i < 100 && (await evaluate("document.readyState")) !== "complete"; i++) await pause(100);
    await pause(400);
    const overflow = await evaluate("document.documentElement.scrollWidth - innerWidth");
    const problems = [documentStatus >= 400 && `HTTP ${documentStatus}`, overflow > 1 && `horizontal scroll ${overflow}px`, ...errors].filter(Boolean);
    visited++;
    if (problems.length) failures.push(`${page}: ${problems.join(" | ")}`);
  }
}
ws.close(); chrome.kill();
await rm(profile, { recursive: true, force: true }).catch(() => undefined);
console.log(`${visited} pages, ${failures.length} with problems`);
for (const failure of failures) console.log(`FAIL ${failure}`);
process.exit(failures.length ? 1 : 0);
