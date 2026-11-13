// Browser check of the search fields in the fictitious demo (preview, read only): at every width the field keeps a usable size,
// takes focus and typing (name, CPF, protocol) and Enter searches by GET. Usage: node tests/e2e/34-busca-previa.mjs [baseUrl]
// (CHROME_PATH overrides the browser). SHOTS=<dir> saves screenshots. PROD_FORM=1 gives each form the production markup (POST, no GET
// attribute) before measuring and typing: the preview server always sets the demo marker, and a real production form needs Supabase, so Enter
// is not pressed there; term sealing in the URL is covered by tests/frontend-audit-regressions.test.mjs.
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const base = process.argv[2] ?? "http://localhost:3000";
const PAGES = [
  { role: "store_admin", path: "/loja/clientes" }, { role: "store_admin", path: "/loja/fichas" }, { role: "store_admin", path: "/loja/solicitacoes" },
  { role: "operator", path: "/operador/clientes" }, { role: "operator", path: "/operador/atendimentos" }, { role: "operator", path: "/operador/fila" },
  { role: "operator", path: "/operador/pendencias" }, { role: "operator", path: "/operador/caixa" },
];
const TERMS = [["name", "Maria Souza"], ["cpf", "52998224725"], ["protocol", "CP-2026-0001"]];
const WIDTHS = [320, 390, 768, 1440];

const profile = await mkdtemp(join(tmpdir(), "cmp-busca-"));
const port = 9340 + Math.floor(Math.random() * 50);
const browser = spawn(process.env.CHROME_PATH ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "about:blank"], { stdio: "ignore" });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let targets;
for (let i = 0; i < 60 && !targets; i++) { await pause(250); targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => null); }
if (!targets) throw new Error("Browser did not start");
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((resolve) => { ws.onopen = resolve; });
let sequence = 0;
const pending = new Map();
ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id && pending.has(m.id)) { const t = pending.get(m.id); pending.delete(m.id); m.error ? t.reject(new Error(m.error.message)) : t.resolve(m.result); } };
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++sequence; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
await send("Page.enable"); await send("Runtime.enable");

const failures = []; let checks = 0;
for (const width of WIDTHS) {
  await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
  for (const { role, path } of PAGES) {
    await send("Network.clearBrowserCookies");
    for (const [name, value] of [["cmp_preview_role", role], ["cmp_preview_browser", "1"]]) await send("Network.setCookie", { name, value, url: base });
    for (const [kind, term] of TERMS) {
      await send("Page.navigate", { url: base + path });
      for (let i = 0; i < 150 && (await evaluate("document.readyState")) !== "complete"; i++) await pause(100);
      await pause(1200);
      if (process.env.PROD_FORM) await evaluate(`document.querySelectorAll('.page-content form').forEach((f) => { f.setAttribute("method", "post"); f.removeAttribute("action"); })`);
      const box = await evaluate(`(() => { const el = document.querySelector('.page-content input[type="search"], .page-content input[name="q"]:not([type="hidden"])'); if (!el) return null; el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, form: el.form?.method ?? "", name: el.name }; })()`);
      if (!box) { failures.push(`${width} ${path}: no search field`); continue; }
      checks++;
      if (box.w < 96 || box.h < 24) failures.push(`${width} ${path}: field too small ${Math.round(box.w)}x${Math.round(box.h)}`);
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x: box.x, y: box.y, button: "left", clickCount: 1 });
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box.x, y: box.y, button: "left", clickCount: 1 });
      await send("Input.insertText", { text: term });
      const typed = await evaluate("document.activeElement?.value ?? ''");
      if (typed !== term) failures.push(`${width} ${path} ${kind}: typed "${typed}"`);
      if (process.env.SHOTS && kind === "name") await writeFile(join(process.env.SHOTS, `busca-${width}-${path.replaceAll("/", "_")}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
      if (process.env.PROD_FORM) continue;
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      await pause(1500);
      const url = await evaluate("location.pathname + location.search");
      if (!url.startsWith(path) || !url.includes(`${box.name}=`)) failures.push(`${width} ${path} ${kind}: Enter did not search (${url})`);
    }
  }
}
ws.close(); browser.kill();
await rm(profile, { recursive: true, force: true }).catch(() => undefined);
console.log(`${checks} searches at ${WIDTHS.join("/")}px, ${failures.length} failures`);
for (const f of failures) console.log(`FAIL ${f}`);
process.exit(failures.length ? 1 : 0);
