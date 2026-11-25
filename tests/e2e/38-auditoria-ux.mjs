// Browser check of the UX audit fixes that the fictitious demo can show (preview, read only): dark contrast of notices, deadline
// badges and skip link, Alt+Shift+F instead of "f", signup focus by keyboard and
// aligned/unclipped fields. Usage: ENABLE_PRODUCTION_DEMO_PREVIEW=true pnpm dev -p 3107; node tests/e2e/38-auditoria-ux.mjs [baseUrl]
// The copy button (no instance in the demo), multi-unit behaviour (UnitGuard, unit switch confirmation, team of an extra unit) needs real accounts and is not covered here.
import { AUDIT, checker, launch, pause } from "./_cdp.mjs";

const base = process.argv[2] ?? "http://localhost:3107";
let b = await launch(base);
const { ok, failures } = checker();
const waitFor = async (expression, ms = 5000) => { for (let i = 0; i < ms / 100; i++) { if (await b.evaluate(expression).catch(() => false)) return true; await pause(100); } return false; };
const theme = (name) => b.evaluate(`localStorage.setItem('cmp-theme','${name}');document.documentElement.dataset.theme='${name}';window.dispatchEvent(new Event('cmp-theme-change'))`);
const mine = (audit, ...parts) => audit.contrast.filter((row) => parts.some((part) => row.includes(part)));
const rgb = (value) => value.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
const lum = (c) => c.map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
try {
  await b.intercept("brasilapi", () => "fail");
  // 10: dark theme contrast of the notices, deadline badges and the focused skip link.
  await b.cookies([["cmp_preview_role", "operator"], ["cmp_preview_browser", "1"]]);
  for (const [route, parts, present] of [["/operador/analise", ["aw-signal", "cv-note"], ".aw-signal"], ["/operador/fila", ["qb-tag"], ".qb-tag.is-near, .qb-tag.is-late, .qb-tag.is-ok"]]) {
    for (const mode of ["dark", "light"]) {
      await b.viewport(1440); await b.open(route); await pause(2500); await theme(mode); await pause(800);
      ok(`${route} ${mode}: the checked elements are on the page`, await b.evaluate(`document.querySelectorAll(${JSON.stringify(present)}).length > 0`));
      const audit = await b.evaluate(AUDIT);
      ok(`${route} ${mode}: ${parts.join("/")} keep 4.5:1`, mine(audit, ...parts).length === 0, JSON.stringify(mine(audit, ...parts)));
    }
  }
  await b.open("/operador/fila"); await theme("dark"); await pause(500);
  await b.tab();
  const skip = await b.evaluate(`(() => { const el = document.activeElement; const s = getComputedStyle(el); return { cls: el.className, color: s.color, bg: s.backgroundColor, top: el.getBoundingClientRect().top }; })()`);
  ok("skip link is focused first and visible", String(skip.cls).includes("skip-link") && skip.top >= 0, JSON.stringify(skip));
  const [l1, l2] = [lum(rgb(skip.color)), lum(rgb(skip.bg))].sort((x, y) => y - x);
  ok("skip link dark contrast >= 4.5", (l1 + .05) / (l2 + .05) >= 4.5, `${((l1 + .05) / (l2 + .05)).toFixed(2)} ${skip.color} on ${skip.bg}`);

  // 08: "f" alone does nothing; Alt+Shift+F opens the queue; neither fires while a dialog is open.
  await b.open("/operador/clientes"); await theme("light");
  await b.key("f", "KeyF", 70); await pause(1200);
  ok("single f does not navigate", await b.evaluate("location.pathname") === "/operador/clientes");
  await b.evaluate(`(() => { const d = document.createElement("dialog"); d.id = "qa-dialog"; d.innerHTML = "<button>ok</button>"; document.body.appendChild(d); d.showModal(); })()`);
  await b.key("F", "KeyF", 70, 9); await pause(1200);
  ok("Alt+Shift+F ignored while a dialog is open", await b.evaluate("location.pathname") === "/operador/clientes");
  await b.evaluate(`document.getElementById("qa-dialog").close()`);
  await b.key("F", "KeyF", 70, 9); await pause(2500);
  ok("Alt+Shift+F opens the queue", await b.evaluate("location.pathname") === "/operador/fila", await b.evaluate("location.pathname"));

  // The preview role is an identity fixture. Start a clean browser for the store account instead of switching identities in place.
  await b.close();
  b = await launch(base);
  await b.cookies([["cmp_preview_role", "store_admin"], ["cmp_preview_browser", "1"]]);

  // 09 + 11: aligned inputs and unclipped labels at every width and theme, then signup by keyboard.
  await b.viewport(1440); await b.open("/unidades/nova");
  const signupReady = await waitFor(`(() => { const main = document.querySelector("main.units-main"); const button = document.querySelector(".signup-nav .button-primary"); return !!button && main?.getAttribute("aria-busy") !== "true" && button.getClientRects().length > 0 && Object.keys(button).some((key) => key.startsWith("__reactProps$")); })()`, 20000);
  ok("new unit form finishes loading and is interactive", signupReady);
  if (signupReady) for (const mode of ["light", "dark"]) {
    await theme(mode);
    for (const width of [320, 390, 768, 1440]) {
      await b.viewport(width); await pause(500);
      const layout = await b.evaluate(`(() => {
        const tops = ["reg-cnpj", "reg-name", "reg-legal_name", "reg-segment"].map((id) => document.getElementById(id)?.getBoundingClientRect());
        const labels = [...document.querySelectorAll(".signup-wizard section:not([hidden]) .form-field > label")].filter((l) => l.getClientRects().length);
        return { missing: tops.some((t) => !t), tops: tops.map((t) => t && Math.round(t.top)), clipped: labels.filter((l) => l.scrollWidth > l.clientWidth + 1 || l.scrollHeight > l.clientHeight + 1).map((l) => l.textContent), overflow: document.documentElement.scrollWidth > innerWidth };
      })()`);
      ok(`signup ${mode} ${width}: no overflow, no clipped label`, !layout.missing && !layout.overflow && layout.clipped.length === 0, JSON.stringify(layout));
      if (width === 1440) ok(`signup ${mode} 1440: inputs of one row aligned`, !layout.missing && layout.tops[0] === layout.tops[1] && layout.tops[2] === layout.tops[3], JSON.stringify(layout.tops));
    }
  }
  if (signupReady) {
  await b.viewport(1440); await theme("light");
  await b.evaluate(`(() => {
    const set = (id, value) => { const el = document.getElementById(id); const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })); };
    document.getElementById("reg-cnpj").setAttribute("data-lookup", "11222333000181");
    set("reg-cnpj", "11.222.333/0001-81"); set("reg-name", "Unidade QA"); set("reg-legal_name", "Unidade QA LTDA");
  })()`);
  ok("new unit segment stays fixed to optics", await b.evaluate(`document.getElementById("reg-segment")?.value === "Ótica" && document.querySelector('input[name="segment"]')?.value === "otica"`));
  await pause(300);
  await b.evaluate(`document.querySelector(".signup-nav .button-primary").focus()`);
  ok("Continuar receives keyboard focus", await b.evaluate(`document.activeElement === document.querySelector(".signup-nav .button-primary")`));
  await b.key("Enter", "Enter", 13);
  const advanced = await waitFor(`document.querySelector(".signup-steps p")?.innerText.startsWith("Passo 2 de")`);
  const step2 = await b.evaluate(`({ label: document.querySelector(".signup-steps p")?.innerText, text: document.activeElement.textContent, tag: document.activeElement.tagName })`);
  ok("keyboard Continuar moves focus to 'Passo 2 de'", advanced && /^Passo 2 de \d/.test(step2.text), JSON.stringify(step2));
  await b.tab();
  ok("next Tab reaches the first field of the new step", await b.evaluate("document.activeElement.id") === "reg-responsible_name", await b.evaluate("document.activeElement.id"));
  const backAvailable = await b.evaluate(`!!document.querySelector(".signup-nav .button-secondary")`);
  ok("back button is available on the next step", backAvailable);
  if (backAvailable) {
    await b.evaluate(`document.querySelector(".signup-nav .button-secondary").focus()`);
    await b.key("Enter", "Enter", 13);
    const returned = await waitFor(`document.querySelector(".signup-steps p")?.innerText.startsWith("Passo 1 de")`);
    ok("Voltar moves focus to 'Passo 1 de' and keeps values", returned && /^Passo 1 de/.test(await b.evaluate("document.activeElement.textContent")) && await b.evaluate(`document.getElementById("reg-name").value`) === "Unidade QA");
    await b.evaluate(`(() => { const el = document.getElementById("reg-name"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ""); document.querySelector(".signup-nav .button-primary").focus(); })()`);
    await b.key("Enter", "Enter", 13);
    await waitFor(`document.activeElement.id === "reg-name"`);
    ok("a validation error keeps focus on the first wrong field", await b.evaluate("document.activeElement.id") === "reg-name", await b.evaluate("document.activeElement.id"));
  }
  }
  ok("no script errors", b.errors.filter((e) => !/Failed to load resource|brasilapi|ERR_/.test(e)).length === 0, b.errors.join(" | "));
} finally { await b.close(); }
process.exit(failures().length ? 1 : 0);
