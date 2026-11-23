// Minimal Chrome DevTools Protocol driver for the browser QA suites (no extra dependency). Works with Edge or Chrome.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function launch(base) {
  const profile = await mkdtemp(join(tmpdir(), "cmp-qa-"));
  const port = 9400 + Math.floor(Math.random() * 90);
  const browser = spawn(process.env.CHROME_PATH ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "about:blank"], { stdio: "ignore" });
  let targets;
  for (let i = 0; i < 60 && !targets; i++) { await pause(250); targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => null); }
  if (!targets) throw new Error("Browser did not start");
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve) => { ws.onopen = resolve; });
  let sequence = 0;
  const pending = new Map(), listeners = [];
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id && pending.has(m.id)) { const t = pending.get(m.id); pending.delete(m.id); m.error ? t.reject(new Error(`${m.error.message}`)) : t.resolve(m.result); } else for (const fn of listeners) fn(m);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++sequence; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable"); await send("DOM.enable");
  const api = {
    base, send, evaluate, pause, requests: [], errors: [],
    on: (fn) => listeners.push(fn),
    viewport: (width, height = 900, scale = 1) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: width < 700 }),
    cookies: async (list) => { await send("Network.clearBrowserCookies"); for (const [name, value] of list) await send("Network.setCookie", { name, value, url: base }); },
    async open(path) {
      api.errors = [];
      await send("Page.navigate", { url: base + path });
      for (let i = 0; i < 200 && (await evaluate("document.readyState")) !== "complete"; i++) await pause(100);
      await pause(1500);
    },
    /** Answers every request whose URL contains `match` with handler(request) = { status, body, delay } | "fail" | undefined (continue). */
    async intercept(match, handler) {
      await send("Fetch.enable", { patterns: [{ urlPattern: `*${match}*` }] });
      if (api.fetchListener) listeners.splice(listeners.indexOf(api.fetchListener), 1);
      api.fetchListener = async (m) => {
        if (m.method !== "Fetch.requestPaused") return;
        const { requestId, request } = m.params;
        api.requests.push({ url: request.url, method: request.method });
        const answer = await handler(request);
        if (answer === "fail") return send("Fetch.failRequest", { requestId, errorReason: "InternetDisconnected" }).catch(() => undefined);
        if (!answer) return send("Fetch.continueRequest", { requestId }).catch(() => undefined);
        if (answer.delay) await pause(answer.delay);
        return send("Fetch.fulfillRequest", { requestId, responseCode: answer.status ?? 200, responseHeaders: [{ name: "Content-Type", value: "application/json" }], body: Buffer.from(JSON.stringify(answer.body ?? {})).toString("base64") }).catch(() => undefined);
      };
      listeners.push(api.fetchListener);
    },
    async click(selector) {
      const box = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      if (!box) throw new Error(`click: ${selector} not found`);
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x: box.x, y: box.y, button: "left", clickCount: 1 });
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box.x, y: box.y, button: "left", clickCount: 1 });
    },
    async clickText(text, tag = "button") {
      const found = await evaluate(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(tag)})].find((node) => node.textContent.includes(${JSON.stringify(text)}) && node.getClientRects().length); if (!el) return false; el.setAttribute("data-qa-click", "1"); return true; })()`);
      if (!found) throw new Error(`clickText: "${text}" not found`);
      await api.click("[data-qa-click]"); await evaluate(`document.querySelector("[data-qa-click]")?.removeAttribute("data-qa-click")`);
    },
    async type(selector, text) { await api.click(selector); await evaluate(`document.querySelector(${JSON.stringify(selector)}).select?.()`); await send("Input.insertText", { text }); },
    async key(key, code = key, vk = 0, modifiers = 0) { const text = key === "Enter" ? "\r" : undefined; await send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk, modifiers, ...(text ? { text } : {}) }); await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk, modifiers }); },
    tab: (shift = false) => api.key("Tab", "Tab", 9, shift ? 8 : 0),
    text: (selector = "body") => evaluate(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? ""`),
    async setFiles(selector, files) {
      const { root } = await send("DOM.getDocument", { depth: 1 });
      const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector });
      if (!nodeId) throw new Error(`setFiles: ${selector} not found`);
      await send("DOM.setFileInputFiles", { files, nodeId });
    },
    async close() { try { ws.close(); } catch { /* already closed */ } browser.kill(); await pause(300); await rm(profile, { recursive: true, force: true }).catch(() => undefined); },
  };
  listeners.push((m) => {
    if (m.method === "Runtime.exceptionThrown") api.errors.push(m.params.exceptionDetails.exception?.description?.split("\n")[0] ?? m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") api.errors.push(m.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 200));
  });
  return api;
}

export function checker() {
  const results = [];
  return { ok: (name, pass, detail = "") => { results.push({ name, pass: Boolean(pass), detail }); console.log(`${pass ? "ok  " : "FAIL"} ${name}${pass || !detail ? "" : ` -> ${detail}`}`); }, failures: () => results.filter((r) => !r.pass), count: () => results.length };
}

/** In-page audit: controls under 24x24 px or outside the page, and text contrast (4.5:1, 3:1 for large text; text over images/gradients is skipped). */
export const AUDIT = `(() => {
  // The canvas turns any computed color syntax (rgb, color(srgb ...), color-mix results) into 8-bit RGBA.
  const ctx = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  const parse = (value) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = "#000"; ctx.fillStyle = value; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 }; };
  const lum = ({ r, g, b }) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const blend = (top, bottom) => ({ r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1 });
  const backgroundOf = (el) => { const layers = []; for (let node = el; node; node = node.parentElement) { const cs = getComputedStyle(node); if (cs.backgroundImage !== "none") return null; const c = parse(cs.backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } } let result = { r: 255, g: 255, b: 255, a: 1 }; for (const layer of layers.reverse()) result = blend(layer, result); return result; };
  const name = (el) => el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\\s+/)[0] : "");
  document.head.appendChild(Object.assign(document.createElement("style"), { textContent: "*, *::before, *::after { animation: none !important; transition: none !important; }" }));
  const scrolls = (el) => { for (let n = el.parentElement; n; n = n.parentElement) { const o = getComputedStyle(n).overflowX; if ((o === "auto" || o === "scroll") && n.scrollWidth > n.clientWidth) return true; } return false; };
  const out = { small: [], outside: [], contrast: [], skipped: 0, noFocus: [] };
  const vw = document.documentElement.clientWidth;
  for (const el of document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button]")) {
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    if (!r.width || !r.height || cs.visibility === "hidden" || cs.display === "none") continue;
    if (el.closest("label") && el.matches("input[type=checkbox], input[type=radio], input[type=file]")) continue;
    if (el.closest("[class*=screen-reader-only], .sr-only") ) continue;
    if ((r.right > vw + 1 || r.left < -1) && !scrolls(el)) out.outside.push(name(el) + " " + Math.round(r.left) + ".." + Math.round(r.right));
    if ((r.width < 24 || r.height < 24) && !(el.tagName === "A" && el.closest("p, li, small, span, label") && el.textContent.trim().length > 0 && r.height >= 14 && getComputedStyle(el).display === "inline")) out.small.push(name(el) + " " + Math.round(r.width) + "x" + Math.round(r.height));
  }
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.nodeValue.trim()) continue;
    const el = node.parentElement; if (!el || seen.has(el)) continue; seen.add(el);
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    if (cs.visibility === "hidden" || cs.display === "none" || !r.width || !r.height || el.closest("script, style, noscript, [aria-hidden=true]") || el.closest("[class*=screen-reader-only], .sr-only")) continue;
    if (el.closest("[disabled], :disabled")) continue;
    const bg = backgroundOf(el); const fg = parse(cs.color);
    if (!bg || !fg) { out.skipped++; continue; }
    if (fg.a === 0) continue;
    let opacity = 1; for (let n = el; n; n = n.parentElement) opacity *= +getComputedStyle(n).opacity;
    const color = blend({ ...fg, a: fg.a * opacity }, bg);
    const l1 = lum(color), l2 = lum(bg); const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const px = parseFloat(cs.fontSize), large = px >= 24 || (px >= 18.66 && +cs.fontWeight >= 700);
    if (ratio < (large ? 3 : 4.5)) out.contrast.push(name(el) + " " + ratio.toFixed(2) + " \\"" + node.nodeValue.trim().slice(0, 24) + "\\"");
  }
  return out;
})()`;
