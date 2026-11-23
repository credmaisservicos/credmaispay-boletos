// Customer app screens in a real browser (preview server, fictitious data): at 320/390/768/1440 px and at 200% zoom
// (720 px wide at 2x) every screen must have no JavaScript error, no horizontal scroll, no hidden/clipped interactive control
// (below 24x24 px or outside the page), a visible keyboard focus on the first controls and text contrast of 4.5:1 (3:1 for large text).
// The contrast reading skips text over images/gradients (reported as "not measured"). Usage: node tests/e2e/36-cliente-telas.mjs [baseUrl] [page]
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { AUDIT, checker, launch, pause } from "./_cdp.mjs";

const base = process.argv[2] ?? "http://localhost:3000";
const PAGES = process.argv[3] ? [process.argv[3]] : ["/cliente", "/cliente/link", ...["ajuda", "atendimento", "avisos", "compras", "documentos", "financas", "historico", "inicio", "lojas", "mais", "negociar", "oportunidades", "pagamentos", "pos-venda", "seguranca", "simular"].map((name) => `/cliente/${name}`)];
const SCREENS = [{ label: "320", width: 320, scale: 1 }, { label: "390", width: 390, scale: 1 }, { label: "768", width: 768, scale: 1 }, { label: "1440", width: 1440, scale: 1 }, { label: "200% zoom (720)", width: 720, scale: 2 }];
const t = checker();
const qa = await launch(base);

const FOCUS = `(() => {
  const items = [...document.querySelectorAll("a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), select, textarea, summary")].filter((el) => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden").slice(0, 8);
  const sig = (el) => { const cs = getComputedStyle(el); return [cs.outlineStyle, cs.outlineWidth, cs.boxShadow, cs.borderColor, cs.backgroundColor, cs.color].join("|"); };
  window.__focusBefore = new Map(items.map((el) => [el, sig(el)]));
  window.__focusSig = sig;
  return items.length;
})()`;

const unique = (list) => [...new Set(list)];
try {
  for (const page of PAGES) {
    const issues = [];
    for (const screen of SCREENS) {
      await qa.viewport(screen.width, 900, screen.scale);
      await qa.cookies(page === "/cliente" || page === "/cliente/link" ? [] : [["cmp_cliente_demo", "1"]]);
      await qa.open(page);
      const label = `${page} @${screen.label}`;
      const path = await qa.evaluate("location.pathname");
      if (!path.startsWith(page)) { issues.push(`${label}: redirected to ${path}`); continue; }
      if (qa.errors.length) issues.push(`${label}: errors ${qa.errors.slice(0, 2).join(" | ")}`);
      const overflow = await qa.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth");
      if (overflow > 1) issues.push(`${label}: horizontal scroll ${overflow}px`);
      const audit = await qa.evaluate(AUDIT);
      if (audit.small.length) issues.push(`${label}: controls under 24px ${unique(audit.small).slice(0, 4).join(", ")}`);
      if (audit.outside.length) issues.push(`${label}: controls outside the page ${unique(audit.outside).slice(0, 3).join(", ")}`);
      if (audit.contrast.length) issues.push(`${label}: low contrast ${unique(audit.contrast).slice(0, 4).join(", ")}`);
      if (screen.label === "390" || screen.label === "1440") {
        const count = await qa.evaluate(FOCUS);
        const lacking = [];
        for (let i = 0; i < Math.min(count, 8); i++) {
          await qa.tab(); await pause(60);
          const same = await qa.evaluate(`(() => { const el = document.activeElement; if (!el || !window.__focusBefore.has(el)) return null; return window.__focusBefore.get(el) === window.__focusSig(el) ? (el.tagName.toLowerCase() + (el.className ? "." + String(el.className).split(" ")[0] : "")) : ""; })()`);
          if (same) lacking.push(same);
        }
        if (lacking.length) issues.push(`${label}: focus not visible on ${unique(lacking).join(", ")}`);
      }
      if (process.env.SHOTS && (screen.label === "390" || screen.label === "200% zoom (720)")) await writeFile(join(process.env.SHOTS, `tela-${page.replaceAll("/", "_")}-${screen.label.replace(/\W+/g, "")}.png`), Buffer.from((await qa.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    }
    t.ok(`${page}: ${SCREENS.length} screens`, issues.length === 0, issues.join("\n      "));
  }
} finally {
  await qa.close();
}
const failed = t.failures();
console.log(`\n${t.count()} pages, ${failed.length} with findings`);
process.exit(failed.length ? 1 : 0);
