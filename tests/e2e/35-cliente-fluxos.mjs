// Customer-facing flows in a real browser against the preview server (fictitious data, no real message, charge or acceptance):
// login by code/link (503/429/network/repeat), WhatsApp link (expired/unstable), service request form (big file, network error,
// kept values), install prompt (dismiss/retry, iPhone sheet). Endpoints are answered by controlled mocks (CDP Fetch);
// the components, CSS and routes are the real ones.
// Usage: node tests/e2e/35-cliente-fluxos.mjs [baseUrl]   (SHOTS=<dir> saves screenshots)
import { mkdtemp, open, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checker, launch, pause } from "./_cdp.mjs";

const base = process.argv[2] ?? "http://localhost:3000";
const t = checker();
const qa = await launch(base);
let installQa = null;
const waitFor = async (expression, ms = 6000) => { for (let i = 0; i < ms / 100; i++) { if (await qa.evaluate(expression).catch(() => false)) return true; await pause(100); } return false; };
const waitText = (selector, needle, ms) => waitFor(`(document.querySelector(${JSON.stringify(selector)})?.innerText ?? "").includes(${JSON.stringify(needle)})`, ms);
const dir = await mkdtemp(join(tmpdir(), "cmp-qa-files-"));
const big = join(dir, "grande.pdf"), small = join(dir, "pequeno.pdf");
{ const handle = await open(big, "w"); await handle.truncate(11 * 1024 * 1024); await handle.close(); }
await writeFile(small, "%PDF-1.4\n%%EOF\n");
const shot = async (name) => { if (process.env.SHOTS) await writeFile(join(process.env.SHOTS, `${name}.png`), Buffer.from((await qa.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
const noScroll = async (label) => t.ok(`${label}: no horizontal scroll`, (await qa.evaluate("document.documentElement.scrollWidth - innerWidth")) <= 1);
const CPF = "111.444.777-35";
const TOKEN = "A".repeat(43);

try {
  // ---------- Login: CPF -> code / WhatsApp link ----------
  for (const width of [320, 390]) {
    await qa.viewport(width);
    await qa.cookies([]);
    await qa.open("/cliente");
    let mode = "503";
    await qa.intercept("/api/cliente/", () => {
      if (mode === "503") return { status: 503, body: { ok: false, error: "delivery_unavailable" } };
      if (mode === "429") return { status: 429, body: { ok: false, error: "too_many" } };
      if (mode === "net") return "fail";
      if (mode === "slow") return { status: 200, body: { ok: true }, delay: 1500 };
      return { status: 200, body: { ok: true } };
    });
    await qa.type("#cliente-cpf", CPF);
    await qa.clickText("Receber link no WhatsApp");
    t.ok(`login ${width}px: link 503 shows retry message`, await waitText(".capp-form", "indisponível agora"), await qa.text(".capp-form"));
    t.ok(`login ${width}px: button enabled after failure`, await qa.evaluate(`!document.querySelector(".capp-form .capp-button[type=submit]").disabled`));
    t.ok(`login ${width}px: CPF kept after failure`, (await qa.evaluate(`document.querySelector("#cliente-cpf").value`)) === CPF);
    mode = "429"; await qa.clickText("Receber código");
    t.ok(`login ${width}px: code 429 message`, await waitText(".capp-form", "Limite de solicitações atingido"));
    mode = "net"; await qa.clickText("Receber código");
    t.ok(`login ${width}px: network failure message`, await waitText(".capp-form", "Sem conexão"));
    mode = "slow"; qa.requests.length = 0;
    await qa.clickText("Receber link no WhatsApp"); await qa.clickText("Receber link no WhatsApp").catch(() => undefined);
    await pause(300);
    t.ok(`login ${width}px: buttons locked while sending (1 request)`, qa.requests.filter((r) => r.url.includes("/api/cliente/link")).length === 1 && (await qa.evaluate(`[...document.querySelectorAll(".capp-form button")].every((b) => b.disabled)`)), JSON.stringify(qa.requests));
    t.ok(`login ${width}px: link accepted shows confirmation and resend countdown`, await waitFor(`(() => { const button = [...document.querySelectorAll(".capp-form button")].find((item) => /Reenviar link em \\d+ s/.test(item.textContent ?? "")); return !!button?.disabled; })()`), await qa.text(".capp-form"));
    await shot(`login-link-${width}`);
    await noScroll(`login ${width}px`);
    await qa.send("Fetch.disable");
  }

  // ---------- Link page: expired, unstable, repeated ----------
  await qa.cookies([]);
  // React Strict Mode (dev only) runs the mount effect twice; skip the first address-bar cleanup so the single production run is what is tested.
  await qa.send("Page.addScriptToEvaluateOnNewDocument", { source: "(() => { const r = history.replaceState.bind(history); let n = 0; history.replaceState = function (...a) { if (a[2] === '/cliente/link' && n++ === 0) return; return r(...a); }; })()" });
  let linkMode = "expired";
  await qa.intercept("/api/cliente/link", () => linkMode === "expired" ? { status: 410, body: { ok: false, error: "expired" } } : linkMode === "429" ? { status: 429, body: { ok: false, error: "too_many" } } : linkMode === "503" ? { status: 503, body: { ok: false, error: "unavailable" } } : { status: 200, body: { ok: true } });
  for (const width of [320, 390, 768, 1440]) {
    await qa.viewport(width);
    linkMode = "429";
    await qa.send("Page.navigate", { url: "about:blank" }); await qa.open(`/cliente/link#${TOKEN}`);
    t.ok(`link ${width}px: token leaves the address bar`, !(await qa.evaluate("location.href")).includes(TOKEN));
    await qa.clickText("Entrar");
    t.ok(`link ${width}px: 429 keeps the retry button and token`, (await waitText(".capp-form", "Muitas tentativas")) && (await qa.evaluate(`!!document.querySelector(".capp-form button.capp-button:not([disabled])")`)), await qa.text(".capp-form"));
    linkMode = "503"; await qa.clickText("Entrar");
    t.ok(`link ${width}px: 503 retry message`, await waitText(".capp-form", "instável"));
    linkMode = "expired"; await qa.clickText("Entrar");
    t.ok(`link ${width}px: expired offers a new link or code`, (await waitText(".capp-form", "venceu")) && (await qa.evaluate(`!!document.querySelector('.capp-form a[href="/cliente"]')`)), await qa.text(".capp-form"));
    await noScroll(`link ${width}px`);
    if (width === 390) await shot("link-expirado-390");
  }
  await qa.viewport(390);
  linkMode = "ok"; await qa.send("Page.navigate", { url: "about:blank" }); await qa.open(`/cliente/link#${TOKEN}`); await qa.click(".capp-form input[type=checkbox]"); await qa.clickText("Entrar");
  t.ok("link: success leaves the page", await waitFor(`location.pathname.startsWith("/cliente/") && location.pathname !== "/cliente/link"`, 10000), await qa.evaluate("location.pathname"));
  await qa.send("Fetch.disable");

  // ---------- Service request form ----------
  await qa.cookies([["cmp_cliente_demo", "1"]]);
  let step = "net";
  await qa.intercept("/api/cliente/pedido", () => step === "net" ? "fail" : step === "erro" ? { status: 200, body: { location: "/cliente/atendimento?erro=too_many" } } : { status: 200, body: { location: "/cliente/atendimento?enviado=1" } });
  for (const width of [320, 390, 768, 1440]) {
    await qa.viewport(width);
    await qa.open("/cliente/atendimento");
    step = "net";
    const MESSAGE = "Quero renegociar a parcela de dezembro em 2 vezes.";
    await qa.type("#req-message", MESSAGE);
    const kindValue = await qa.evaluate(`(() => { const s = document.querySelector("#req-kind"); s.value = s.options[s.options.length - 1].value; s.dispatchEvent(new Event("change", { bubbles: true })); return s.value; })()`);
    const saleValue = await qa.evaluate(`(() => { const s = document.querySelector("#req-sale"); if (s.options.length > 1) { s.value = s.options[1].value; s.dispatchEvent(new Event("change", { bubbles: true })); } return s.value; })()`);
    await qa.setFiles('input[name="file"]', [big]);
    qa.requests.length = 0;
    await qa.clickText("Enviar pedido");
    t.ok(`atendimento ${width}px: file over 10 MB refused without request`, (await waitText(".capp-request-form", "10 MB")) && qa.requests.length === 0, await qa.text(".capp-request-form"));
    await qa.setFiles('input[name="file"]', [small]);
    await qa.clickText("Enviar pedido");
    t.ok(`atendimento ${width}px: network error message`, await waitText(".capp-request-form", "Sem conexão"));
    const kept = await qa.evaluate(`({ message: document.querySelector("#req-message").value, kind: document.querySelector("#req-kind").value, sale: document.querySelector("#req-sale").value, files: document.querySelector('input[name=file]').files.length, busy: document.querySelector('.capp-request-form button[type=submit]').disabled })`);
    t.ok(`atendimento ${width}px: text, subject, purchase and file kept; button released`, kept.message === MESSAGE && kept.kind === kindValue && kept.sale === saleValue && kept.files === 1 && !kept.busy, JSON.stringify(kept));
    step = "erro"; await qa.clickText("Enviar pedido");
    t.ok(`atendimento ${width}px: server refusal message and values kept`, (await waitText(".capp-request-form", "Muitos pedidos")) && (await qa.evaluate(`document.querySelector("#req-message").value`)) === MESSAGE);
    await noScroll(`atendimento ${width}px`);
    if (width === 390) await shot("atendimento-erro-390");
  }
  await qa.send("Fetch.disable");

  // ---------- Install prompt ----------
  // Use a fresh browser profile and Android mode so a service worker or desktop help timer cannot alter the native-prompt case.
  installQa = await launch(base);
  await installQa.viewport(390);
  await installQa.cookies([["cmp_cliente_demo", "1"]]);
  await installQa.send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36" });
  // Edge fires its own beforeinstallprompt: only the synthetic events of this test reach the page.
  await installQa.send("Page.addScriptToEvaluateOnNewDocument", { source: "window.addEventListener('beforeinstallprompt', (e) => { if (e.isTrusted) e.stopImmediatePropagation(); })" });
  await installQa.open("/cliente/mais");
  await pause(300); // Let the client component subscribe before emitting the synthetic browser event.
  const fireInstall = () => installQa.evaluate(`(() => { window.__prompts = (window.__prompts ?? 0); const e = new Event("beforeinstallprompt", { cancelable: true }); e.prompt = async () => { window.__prompts++; }; e.userChoice = Promise.resolve({ outcome: "dismissed" }); window.dispatchEvent(e); return e.defaultPrevented; })()`);
  t.ok("install: invite hidden before the browser offers it", !(await installQa.evaluate(`!!document.querySelector(".capp-install")`)));
  const promptPrevented = await fireInstall(); await pause(300);
  const installState = await installQa.evaluate(`({ visible: !!document.querySelector(".capp-install"), prevented: ${promptPrevented}, modes: ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"].map((mode) => window.matchMedia("(display-mode: " + mode + ")").matches), standalone: navigator.standalone === true, referrer: document.referrer, userAgent: navigator.userAgent })`);
  t.ok("install: invite shown after beforeinstallprompt", installState.visible, JSON.stringify(installState));
  if (process.env.SHOTS) await writeFile(join(process.env.SHOTS, "instalar-convite-390.png"), Buffer.from((await installQa.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  await installQa.clickText("Instalar");
  await pause(300);
  t.ok("install: dismissed prompt hides the invite and called prompt() once", await installQa.evaluate(`!document.querySelector(".capp-install") && window.__prompts === 1`));
  await fireInstall(); await pause(300);
  t.ok("install: retry — a new browser event brings the invite back", await installQa.evaluate(`!!document.querySelector(".capp-install")`));
  // iPhone: help sheet with dialog semantics, keyboard and overlay dismissal
  await installQa.send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1" });
  await installQa.open("/cliente/mais");
  await pause(300);
  const waitInstall = async (expression, ms = 6000) => { for (let i = 0; i < ms / 100; i++) { if (await installQa.evaluate(expression).catch(() => false)) return true; await pause(100); } return false; };
  t.ok("install iPhone: invite shown", await waitInstall(`!!document.querySelector(".capp-install")`));
  await installQa.clickText("Instalar");
  const dialog = await installQa.evaluate(`(() => { const d = document.querySelector('[role=dialog]'); return d ? { modal: d.getAttribute("aria-modal"), label: d.getAttribute("aria-label"), focusInside: d.contains(document.activeElement) } : null; })()`);
  t.ok("install iPhone: sheet is a labelled modal dialog", dialog?.modal === "true" && Boolean(dialog.label), JSON.stringify(dialog));
  t.ok("install iPhone: focus moves into the sheet", dialog?.focusInside, JSON.stringify(dialog));
  if (process.env.SHOTS) await writeFile(join(process.env.SHOTS, "instalar-iphone-390.png"), Buffer.from((await installQa.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  await installQa.key("Escape", "Escape", 27); await pause(300);
  t.ok("install iPhone: Escape closes the sheet", !(await installQa.evaluate(`!!document.querySelector('[role=dialog]')`)));
  await installQa.clickText("Instalar"); await installQa.clickText("Entendi"); await pause(200);
  t.ok("install iPhone: Entendi closes the sheet", !(await installQa.evaluate(`!!document.querySelector('[role=dialog]')`)));
  await installQa.send("Emulation.setUserAgentOverride", { userAgent: "" });
  await installQa.close(); installQa = null;
} finally {
  if (installQa) await installQa.close();
  await qa.close();
}
const failed = t.failures();
console.log(`\n${t.count()} checks, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
