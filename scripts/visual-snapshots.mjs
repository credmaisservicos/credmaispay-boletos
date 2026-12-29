#!/usr/bin/env node
// Visual regression for the panels. Runs against a local build in demo mode (no real data):
//   ENABLE_PRODUCTION_DEMO_PREVIEW=true pnpm build && ENABLE_PRODUCTION_DEMO_PREVIEW=true npx next start -p 3918
//   node scripts/visual-snapshots.mjs capture .visual/antes
//   ... change the styles, rebuild and restart ...
//   node scripts/visual-snapshots.mjs capture .visual/depois
//   node scripts/visual-snapshots.mjs compare .visual/antes .visual/depois
// For a sandbox with separate canonical hosts, set STORE_BASE and ADMIN_BASE to those hosts.
// Desktop (1920 x 1080) is the main target; 390 x 844 checks the phone layout. A screen whose differing pixels pass
// VISUAL_THRESHOLD (percent, default 0.5) is listed with a red diff image next to it, and the command exits with 1.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const SCREENS = {
  store: ["/loja", "/loja/solicitacoes", "/loja/clientes", "/loja/produtos", "/loja/financeiro", "/loja/repasses", "/loja/ajuda",
    "/loja/suporte", "/loja/conta", "/loja/integracoes", "/loja/fichas", "/loja/divulgacao", "/loja/tutorial"],
  operator: ["/operador", "/operador/fila", "/operador/lojas", "/operador/cobrancas", "/operador/financeiro", "/operador/repasses",
    "/operador/configuracoes", "/operador/suporte", "/operador/clientes", "/operador/relatorios", "/operador/vendas", "/operador/whatsapp", "/operador/conta"],
  customer: ["/cliente/inicio", "/cliente/pagamentos", "/cliente/compras", "/cliente/avisos", "/cliente/mais", "/cliente/ajuda",
    "/cliente/atendimento", "/cliente/documentos", "/cliente/financas", "/cliente/historico", "/cliente/indique", "/cliente/lojas",
    "/cliente/negociar", "/cliente/oportunidades", "/cliente/pos-venda", "/cliente/seguranca", "/cliente/simular"],
};
const SIZES = [{ tag: "desk", width: 1920, height: 1080, mobile: false }, { tag: "mob", width: 390, height: 844, mobile: true }];
const BASE = process.env.BASE ?? "http://localhost:3918";
const BASES = { store: process.env.STORE_BASE ?? BASE, operator: process.env.ADMIN_BASE ?? BASE, customer: process.env.CUSTOMER_BASE };
const PREVIEW_PATHS = { store: "/previa?papel=loja", operator: "/previa?papel=operador", customer: "/cliente/demonstracao" };
const PREVIEW_HOMES = { store: "/loja", operator: "/operador/fila", customer: "/cliente/inicio" };
const ROLE_PREFIXES = { store: "/loja", operator: "/operador", customer: "/cliente/" };
const ROLE_FILTER = process.env.VISUAL_ROLES?.split(",").map((role) => role.trim()).filter(Boolean);
const PATH_FILTER = process.env.VISUAL_PATHS?.split(",").map((path) => path.trim()).filter(Boolean);
const BROWSER = process.env.BROWSER ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const PORT = Number(process.env.CDP_PORT ?? 9340);
// Clocks and relative times change between runs; they are hidden so they never count as a difference.
const FREEZE = `nextjs-portal { display: none !important; } time, .om-live, [data-visual-ignore] { visibility: hidden !important; } *, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function capture(out) {
  mkdirSync(out, { recursive: true });
  const browser = spawn(BROWSER, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${resolve(out, ".browser")}`, "--no-first-run", "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
  try {
    let target;
    for (let attempt = 0; attempt < 40 && !target; attempt++) {
      await sleep(500);
      try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((item) => item.type === "page"); } catch { /* starting */ }
    }
    if (!target) throw new Error("browser did not start");
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve) => { socket.onopen = resolve; });
    let id = 0;
    const pending = new Map();
    socket.onmessage = (event) => { const message = JSON.parse(event.data); pending.get(message.id)?.(message); pending.delete(message.id); };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const n = ++id;
      const timer = setTimeout(() => { pending.delete(n); reject(new Error(`${method}: timed out`)); }, 15_000);
      pending.set(n, (message) => {
        clearTimeout(timer);
        if (message.error) reject(new Error(`${method}: ${message.error.message}`));
        else resolve(message.result);
      });
      socket.send(JSON.stringify({ id: n, method, params }));
    });
    const open = async (url) => {
      await send("Page.navigate", { url });
      await sleep(Number(process.env.WAIT ?? 4000));
      const navigation = await send("Runtime.evaluate", {
        expression: "({ status: performance.getEntriesByType('navigation')[0]?.responseStatus, pathname: location.pathname })",
        returnByValue: true,
      });
      const { status, pathname } = navigation.result?.value ?? {};
      if (typeof status === "number" && status >= 400) throw new Error(`HTTP ${status}: ${url}`);
      return pathname;
    };
    await send("Page.enable");
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    for (const [role, allPaths] of Object.entries(SCREENS)) {
      if (ROLE_FILTER?.length && !ROLE_FILTER.includes(role)) continue;
      if (role === "customer" && !BASES.customer) {
        if (ROLE_FILTER?.includes(role)) throw new Error("Set CUSTOMER_BASE to capture the customer panel.");
        continue;
      }
      const paths = PATH_FILTER?.length ? allPaths.filter((path) => PATH_FILTER.includes(path)) : allPaths;
      if (!paths.length) continue;
      const base = BASES[role];
      const previewHome = await open(`${base}${PREVIEW_PATHS[role]}`);
      if (previewHome !== PREVIEW_HOMES[role]) throw new Error(`${role} preview unavailable: expected ${PREVIEW_HOMES[role]}, got ${previewHome}`);
      const sizes = role === "customer" ? [...SIZES, { tag: "compact", width: 360, height: 800, mobile: true }] : SIZES;
      for (const size of sizes) {
        await send("Emulation.setDeviceMetricsOverride", { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: size.mobile });
        for (const path of paths) {
          const pathname = await open(base + path);
          if (!pathname?.startsWith(ROLE_PREFIXES[role])) throw new Error(`${role} route redirected outside its panel: ${path} -> ${pathname}`);
          await send("Runtime.evaluate", { expression: `document.head.insertAdjacentHTML("beforeend", ${JSON.stringify(`<style>${FREEZE}</style>`)})` });
          await sleep(300);
          const shot = size.mobile
            ? await send("Page.captureScreenshot", { format: "png" })
            : await send("Page.captureScreenshot", {
              format: "png",
              captureBeyondViewport: true,
              clip: { x: 0, y: 0, width: size.width, height: Math.min(4000, (await send("Runtime.evaluate", { expression: "document.documentElement.scrollHeight", returnByValue: true })).result.value), scale: 1 },
            });
          const name = `${role}${path.replace(/[^a-z0-9]+/gi, "_")}-${size.tag}.png`;
          writeFileSync(join(out, name), Buffer.from(shot.data, "base64"));
          console.log(`captured ${name}`);
        }
      }
    }
    socket.close();
  } finally {
    browser.kill();
  }
}

async function compare(before, after) {
  const sharp = createRequire(createRequire(import.meta.url).resolve("next"))("sharp");
  const threshold = Number(process.env.VISUAL_THRESHOLD ?? 0.5);
  const report = [];
  for (const name of readdirSync(before).filter((file) => file.endsWith(".png") && !file.endsWith(".diff.png"))) {
    if (!existsSync(join(after, name))) { report.push({ name, changed: 100, note: "missing" }); continue; }
    const [a, b] = await Promise.all([join(before, name), join(after, name)].map((file) => sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })));
    const width = Math.min(a.info.width, b.info.width), height = Math.max(a.info.height, b.info.height);
    const diff = Buffer.alloc(width * height * 4);
    let changed = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4, ia = (y * a.info.width + x) * 4, ib = (y * b.info.width + x) * 4;
      const inA = y < a.info.height, inB = y < b.info.height;
      const different = inA !== inB || Math.abs(a.data[ia] - b.data[ib]) + Math.abs(a.data[ia + 1] - b.data[ib + 1]) + Math.abs(a.data[ia + 2] - b.data[ib + 2]) > 48;
      if (different) { changed++; diff[i] = 230; diff[i + 3] = 255; } else { const gray = inB ? b.data[ib] : 255; diff[i] = diff[i + 1] = diff[i + 2] = gray; diff[i + 3] = 70; }
    }
    const percent = Math.round((changed / (width * height)) * 10000) / 100;
    report.push({ name, changed: percent, height: [a.info.height, b.info.height] });
    if (percent > threshold) await sharp(diff, { raw: { width, height, channels: 4 } }).png().toFile(join(after, name.replace(/\.png$/, ".diff.png")));
  }
  report.sort((x, y) => y.changed - x.changed);
  writeFileSync(join(after, "report.json"), JSON.stringify(report, null, 2));
  const failed = report.filter((item) => item.changed > threshold);
  for (const item of failed) console.log(`${item.changed.toFixed(2).padStart(6)}%  ${item.name}${item.note ? ` (${item.note})` : ""}`);
  console.log(`${report.length} screens compared, ${failed.length} above ${threshold}%`);
  process.exitCode = failed.length ? 1 : 0;
}

const [command, first, second] = process.argv.slice(2);
if (command === "capture" && first) await capture(first);
else if (command === "compare" && first && second) await compare(first, second);
else { console.error("usage: visual-snapshots.mjs capture <dir> | compare <before> <after>"); process.exitCode = 2; }
