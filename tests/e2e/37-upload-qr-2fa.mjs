// Phone upload page (/enviar/[token], opened from the QR code) and the two-step login page, real routes and components in a real browser.
// The server runs against a stand-in for the Supabase endpoints (_mock-supabase.mjs, fictitious data, nothing stored) and the upload route
// is answered by controlled mocks (CDP Fetch): no document, message or code is real. Start the server first:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54999 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=qa pnpm dev -p 3108
// Usage: node tests/e2e/37-upload-qr-2fa.mjs [baseUrl]   (SHOTS=<dir> saves screenshots)
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AUDIT, checker, launch, pause } from "./_cdp.mjs";
import { sessionCookie, startMockSupabase } from "./_mock-supabase.mjs";

const base = process.argv[2] ?? "http://localhost:3108";
const t = checker();
const mock = await startMockSupabase(54999, { challengeDelay: 1500 });
const qa = await launch(base);
const waitFor = async (expression, ms = 6000) => { for (let i = 0; i < ms / 100; i++) { if (await qa.evaluate(expression).catch(() => false)) return true; await pause(100); } return false; };
const dir = await mkdtemp(join(tmpdir(), "cmp-qa-up-"));
const photo = join(dir, "foto.png");
await writeFile(photo, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
const shot = async (name) => { if (process.env.SHOTS) await writeFile(join(process.env.SHOTS, `${name}.png`), Buffer.from((await qa.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
const noScroll = async (label) => t.ok(`${label}: no horizontal scroll`, (await qa.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")) <= 1);
const TOKEN = (letter) => letter.repeat(43);
const rows = `document.querySelectorAll(".phone-upload > ul:not(.doc-checklist) > li")`;
const doneRows = `[...${rows}].filter((li) => li.classList.contains("is-done")).length`;
const checklist = `[...document.querySelectorAll(".doc-checklist li")].map((li) => li.className.includes("is-done") ? "ok" : "falta")`;
const pick = async (row, kind = 0) => { await qa.setFiles(`.phone-upload > ul:not(.doc-checklist) > li:nth-child(${row}) .inline-actions > label:nth-child(${kind + 1}) input[type=file]`, [photo]); };

try {
  // ---------- Upload page ----------
  let answer = { status: 200, body: { ok: true } };
  await qa.cookies([]);
  await qa.viewport(390);
  await qa.open(`/enviar/${TOKEN("B")}`);
  t.ok("upload: expired/unknown link explains and offers no picker", (await qa.text("main")).includes("venceu") && !(await qa.evaluate(`!!document.querySelector("input[type=file]")`)));
  await qa.open(`/enviar/${TOKEN("C")}`);
  await qa.intercept("/api/enviar/", () => answer);
  t.ok("upload: session loaded with the already sent document", (await qa.evaluate(`${doneRows}`)) === 1, await qa.text(".phone-upload"));
  t.ok("upload: checklist incomplete (identity ok, the rest missing)", JSON.stringify(await qa.evaluate(checklist)) === JSON.stringify(["ok", "falta", "falta", "falta"]), JSON.stringify(await qa.evaluate(checklist)));
  await shot("upload-incompleto-390");

  // failures first: the message appears, the slot stays open, the control is released
  answer = { status: 413, body: { ok: false, error: "too_large" } };
  await pick(2);
  t.ok("upload: file too large message", await waitFor(`(document.querySelector(".form-error")?.innerText ?? "").includes("muito grande")`), await qa.text(".phone-upload"));
  t.ok("upload: failed slot stays open and picker released", (await qa.evaluate(`${doneRows}`)) === 1 && (await qa.evaluate(`![...document.querySelectorAll(".phone-upload input[type=file]")].some((el) => el.disabled)`)));
  answer = "fail"; await pick(2);
  t.ok("upload: network failure message", await waitFor(`(document.querySelector(".form-error")?.innerText ?? "").includes("Sem conexão")`), await qa.text(".phone-upload"));
  answer = { status: 200, body: { ok: false, error: "invalid_type" } }; await pick(2);
  t.ok("upload: wrong type message", await waitFor(`(document.querySelector(".form-error")?.innerText ?? "").includes("JPG/PNG")`));
  // repetition: the same slot after the failure succeeds and the message goes away
  answer = { status: 200, body: { ok: true } }; await pick(2);
  t.ok("upload: retry succeeds, error cleared, slot marked", (await waitFor(`${doneRows} === 2`)) && !(await qa.evaluate(`!!document.querySelector(".form-error")`)), await qa.text(".phone-upload"));
  // specific re-send: replacing an already sent document works and keeps the count
  await pick(2, 0); await pause(600);
  t.ok("upload: resending a sent slot keeps it marked", (await qa.evaluate(`${doneRows}`)) === 2);
  // complete the rest: checklist complete and final banner only when every row is done
  for (const row of [3, 4, 5]) { await pick(row); await pause(500); }
  t.ok("upload: no 'done' banner while a row is missing (payslip)", !(await qa.evaluate(`!!document.querySelector(".info-banner")`)));
  await pick(6);
  t.ok("upload: complete checklist and final banner", (await waitFor(`!!document.querySelector(".info-banner")`)) && (await qa.evaluate(checklist)).every((state) => state === "ok"), await qa.text(".phone-upload"));
  await shot("upload-completo-390");

  // specific re-send link (?pedidos=): only the requested rows, no checklist
  await qa.open(`/enviar/${TOKEN("C")}?pedidos=identity,payslip`);
  t.ok("upload ?pedidos: only the requested documents, no general checklist", (await qa.evaluate(`${rows}.length`)) === 2 && !(await qa.evaluate(`!!document.querySelector(".doc-checklist")`)));
  await pick(2);
  t.ok("upload ?pedidos: shows 'Pronto' only after both are sent", !(await qa.evaluate(`!!document.querySelector(".info-banner")`)) || (await qa.evaluate(`${doneRows}`)) === 2);
  await pick(1); await pause(500);
  t.ok("upload ?pedidos: final banner after the last requested document", await waitFor(`!!document.querySelector(".info-banner")`));

  // keyboard: Tab reaches the picker, focus is visible, Enter and Space open the chooser, the chosen file is sent
  await qa.open(`/enviar/${TOKEN("C")}`);
  await qa.send("Page.setInterceptFileChooserDialog", { enabled: true });
  let chooser = 0;
  qa.on(async (m) => { if (m.method === "Page.fileChooserOpened") { chooser++; await qa.send("DOM.setFileInputFiles", { files: [photo], backendNodeId: m.params.backendNodeId }).catch(() => undefined); } });
  await qa.evaluate(`document.body.focus()`);
  let reached = false;
  for (let i = 0; i < 12 && !reached; i++) { await qa.tab(); reached = await qa.evaluate(`document.activeElement?.matches?.(".phone-upload input[type=file]") ?? false`); }
  t.ok("upload keyboard: Tab reaches a real file control", reached);
  const ring = await qa.evaluate(`(() => { const label = document.activeElement.closest("label"); const cs = getComputedStyle(label); return { outline: cs.outlineStyle + " " + cs.outlineWidth, shadow: cs.boxShadow }; })()`);
  t.ok("upload keyboard: visible focus ring on the control", !ring.outline.startsWith("none") && !ring.outline.endsWith(" 0px") || ring.shadow !== "none", JSON.stringify(ring));
  await qa.key("Enter", "Enter", 13); await pause(600);
  const afterEnter = chooser;
  t.ok("upload keyboard: Enter opens the file chooser", afterEnter >= 1, `choosers=${chooser}`);
  await qa.key(" ", "Space", 32); await pause(600);
  t.ok("upload keyboard: Space also opens the chooser", chooser > afterEnter, `choosers=${chooser}`);
  await qa.send("Page.setInterceptFileChooserDialog", { enabled: false });

  // layout and readability on every width, with the failure message visible
  answer = { status: 413, body: { ok: false, error: "too_large" } };
  for (const screen of [{ label: "320", width: 320, scale: 1 }, { label: "390", width: 390, scale: 1 }, { label: "768", width: 768, scale: 1 }, { label: "1440", width: 1440, scale: 1 }, { label: "200% zoom (720)", width: 720, scale: 2 }]) {
    await qa.viewport(screen.width, 900, screen.scale);
    await qa.open(`/enviar/${TOKEN("C")}`);
    await pick(2); await waitFor(`!!document.querySelector(".form-error")`);
    await noScroll(`upload @${screen.label}`);
    const audit = await qa.evaluate(AUDIT);
    t.ok(`upload @${screen.label}: controls >= 24px and inside the page`, audit.small.length === 0 && audit.outside.length === 0, JSON.stringify([audit.small.slice(0, 3), audit.outside.slice(0, 3)]));
    t.ok(`upload @${screen.label}: text contrast`, audit.contrast.length === 0, audit.contrast.slice(0, 4).join(", "));
    if (screen.label === "320") await shot("upload-erro-320");
  }
  await qa.send("Fetch.disable");

  // ---------- Two-step login: a channel switch is blocked while the code is on its way ----------
  await qa.viewport(390);
  const [cookieName, cookieValue] = sessionCookie();
  await qa.cookies([[cookieName, cookieValue]]);
  await qa.open("/entrar/verificar");
  const channels = await qa.evaluate(`[...document.querySelectorAll(".verify-method strong")].map((b) => b.textContent.trim())`);
  t.ok("2FA: page offers available channels", JSON.stringify(channels) === JSON.stringify(["Aplicativo autenticador", "WhatsApp", "E-mail"]), JSON.stringify(channels));
  await qa.clickText("WhatsApp", ".verify-method");
  t.ok("2FA: WhatsApp chosen", await qa.evaluate(`document.querySelector('.verify-method[aria-pressed=true] strong').textContent === "WhatsApp"`));
  mock.calls.length = 0;
  await qa.clickText("Enviar código", "form button.button-primary");
  await pause(300);
  t.ok("2FA: while the code is requested every channel button is disabled", await qa.evaluate(`[...document.querySelectorAll(".verify-method")].filter((b) => b.disabled).length === 3`));
  await qa.evaluate(`document.querySelectorAll(".verify-method")[2].click()`); await pause(200);
  t.ok("2FA: clicking another channel while waiting changes nothing", await qa.evaluate(`document.querySelector('.verify-method[aria-pressed=true] strong').textContent === "WhatsApp"`));
  t.ok("2FA: a single challenge was requested", mock.calls.filter((c) => c.url.includes("/challenge")).length === 1, JSON.stringify(mock.calls.map((c) => c.url)));
  t.ok("2FA: code field appears after the answer", await waitFor(`!!document.querySelector("#code")`, 5000));
  t.ok("2FA: sending focuses the code field", await waitFor(`document.activeElement?.id === "code"`));
  await shot("2fa-codigo-390");
  t.ok("2FA: can paste a code with spaces", await qa.evaluate(`(() => {
    const input = document.querySelector("#code"), clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "123 456");
    input.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
    return input.value === "123456";
  })()`));
  await qa.clickText("Verificar e entrar");
  t.ok("2FA: wrong code shows the retry message and keeps the form", await waitFor(`(document.querySelector(".verify-feedback")?.innerText ?? "").includes("O código não confere")`) && (await qa.evaluate(`!!document.querySelector("#code")`)), await qa.text(".auth-card"));
  await qa.clickText("Trocar método", ".verify-actions button");
  await qa.clickText("E-mail", ".verify-method");
  t.ok("2FA: after the failure the e-mail channel shows the masked address and asks for a new code", await qa.evaluate(`!document.querySelector("#code") && document.querySelector('.verify-method[aria-pressed=true] strong').textContent === "E-mail" && document.querySelector("form button.button-primary")?.textContent.includes("Enviar código") && document.querySelector("#verification-destination").textContent.includes("••••@example.invalid") && !document.querySelector("#verification-destination").textContent.includes("qa@example.invalid")`));
  for (const width of [320, 390, 768, 1440]) {
    await qa.viewport(width);
    await qa.open("/entrar/verificar");
    await noScroll(`2FA @${width}`);
    t.ok(`2FA @${width}: centered in a white layout`, await qa.evaluate(`(() => {
      const page = document.querySelector(".auth-page");
      const card = page.querySelector(".auth-card").getBoundingClientRect();
      return getComputedStyle(page).backgroundColor === "rgb(255, 255, 255)" &&
        Math.abs(card.left + card.width / 2 - innerWidth / 2) < 1 &&
        Math.abs(card.top + card.height / 2 - innerHeight / 2) < 1;
    })()`));
    const audit = await qa.evaluate(AUDIT);
    t.ok(`2FA @${width}: controls and contrast`, audit.small.length === 0 && audit.outside.length === 0 && audit.contrast.length === 0, JSON.stringify([audit.small.slice(0, 3), audit.outside.slice(0, 3), audit.contrast.slice(0, 3)]));
  }
} finally {
  await qa.close();
  mock.close();
}
const failed = t.failures();
console.log(`\n${t.count()} checks, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
