// Browser check of the unit overview, team per unit, advance clarity and new-unit prefill, in the fictitious demo (read only).
// Usage: ENABLE_PRODUCTION_DEMO_PREVIEW=true pnpm dev -p 3107; node tests/e2e/39-unidades-financeiro.mjs [baseUrl]
// Not covered here (needs real accounts): the database answers, two tabs on different units, granting/revoking on real links.
import { AUDIT, checker, launch, pause } from "./_cdp.mjs";

const b = await launch(process.argv[2] ?? "http://localhost:3107");
const { ok, failures } = checker();
const theme = (name) => b.evaluate(`localStorage.setItem('cmp-theme','${name}');document.documentElement.dataset.theme='${name}';window.dispatchEvent(new Event('cmp-theme-change'))`);
const front = () => b.send("Page.bringToFront");
const overflow = () => b.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth + 1");
const SIZES = [320, 390, 768, 1440];
try {
  await b.cookies([["cmp_preview_role", "store_admin"], ["cmp_preview_browser", "1"]]);
  await front();

  // 1. Minhas unidades leads to the summary.
  await b.viewport(1440); await b.open("/unidades"); await pause(1500);
  ok("Minhas unidades has the summary link", await b.evaluate(`!!document.querySelector('a[href="/unidades/resumo"]')`));
  await b.clickText("Ver resumo de todas as unidades", "a"); await pause(3000);
  ok("link opens the summary", await b.evaluate("location.pathname") === "/unidades/resumo");
  const text = await b.text("main");
  ok("summary lists both administered units", text.includes("Loja Exemplo · Shopping") && /Por unidade/.test(text));
  ok("summary explains what each number counts", /O que cada número conta/.test(text) && /situação de agora/.test(text));
  ok("summary shows the totals of the 2 units", /Total das 2 unidades/.test(text));
  ok("filter shows the selected period as pressed", await b.evaluate(`document.querySelector('.unit-period[aria-current="true"]')?.textContent`) === "Este mês");

  // 2. Filters live in the URL and keep the state.
  await b.clickText("Mês passado", "a"); await pause(3000);
  const url = await b.evaluate("location.search");
  ok("period filter is in the address", /de=\d{4}-\d{2}-01&ate=\d{4}-\d{2}-\d{2}/.test(url), url);
  ok("period chip pressed after navigation", await b.evaluate(`document.querySelector('.unit-period[aria-current="true"]')?.textContent`) === "Mês passado");
  await b.open("/unidades/resumo?unidade=00000000-0000-4000-8000-0000000000b2&de=2026-10-01&ate=2026-10-31"); await pause(1500);
  ok("unit filter restored from the address", await b.evaluate(`document.getElementById("sum-unit").value`) === "00000000-0000-4000-8000-0000000000b2");
  ok("only the chosen unit is shown", await b.evaluate(`document.querySelectorAll(".units-grid .unit-card").length`) === 1);
  ok("scope line names the period in Brasilia", /1 de out\. de 2026 a 31 de out\. de 2026 \(horário de Brasília\)/.test(await b.text(".unit-scope")));
  await b.open("/unidades/resumo?de=2026-02-30&ate=2026-03-01");
  let invalidNotice = "";
  for (let attempt = 0; attempt < 20; attempt++) {
    invalidNotice = await b.text(".info-banner");
    if (/Data inválida/.test(invalidNotice)) break;
    await pause(150);
  }
  ok("invalid date warns instead of silently changing", /Data inválida/.test(invalidNotice), invalidNotice);
  await b.open("/unidades/resumo?unidade=11111111-1111-4111-8111-111111111111"); await pause(2500);
  const unitNotice = (await b.text(".info-banner")).normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  ok("unit outside the administered ones is ignored with a notice", unitNotice.includes("essa unidade nao esta entre as que voce administra") && unitNotice.includes("mostrando todas."), unitNotice);

  // 3. Layout, contrast and focus on every size and theme.
  for (const mode of ["light", "dark"]) for (const width of SIZES) {
    await front(); await b.viewport(width); await b.open("/unidades/resumo"); await theme(mode); await pause(700);
    ok(`summary ${mode} ${width}: no horizontal scroll`, !(await overflow()));
    const audit = await b.evaluate(AUDIT);
    ok(`summary ${mode} ${width}: contrast and targets`, audit.contrast.length === 0 && audit.outside.length === 0, JSON.stringify({ c: audit.contrast.slice(0, 3), o: audit.outside.slice(0, 3) }));
  }
  await b.viewport(1440); await b.open("/unidades/resumo"); await theme("light");
  await b.tab(); await b.tab();
  ok("keyboard reaches the page controls with a visible focus", await b.evaluate(`(() => { const el = document.activeElement; return el && el !== document.body && getComputedStyle(el).outlineStyle !== "none" || el?.matches("a,button,input,select"); })()`));

  // 4. Team: grant section, linked person with profile and "remover desta unidade".
  await b.viewport(1440); await b.open("/loja/equipe"); await theme("light"); await pause(1500);
  const team = await b.text("main");
  ok("team offers access for people of another unit", /Dar acesso a quem já é de outra unidade/.test(team));
  ok("linked person explains the profile is per unit", /o perfil vale só nesta unidade/.test(team));
  ok("linked staff has Perfil nesta unidade", await b.evaluate(`[...document.querySelectorAll("button, summary, a")].some((el) => el.textContent.includes("Perfil nesta unidade"))`));
  await b.evaluate(`document.querySelector(".store-team-list .action-menu summary, .store-team-list details > summary")?.click()`); await pause(500);
  ok("Remover desta unidade is offered for the linked person", await b.evaluate(`document.body.innerText.includes("Remover desta unidade")`));
  for (const mode of ["light", "dark"]) for (const width of SIZES) {
    await front(); await b.viewport(width); await b.open("/loja/equipe"); await theme(mode); await pause(700);
    ok(`team ${mode} ${width}: no horizontal scroll`, !(await overflow()));
  }
  // The confirmation dialog states the consequences and cancels without a request.
  await b.viewport(1440); await b.open("/loja/equipe"); await theme("light");
  await b.clickText("Dar acesso a uma pessoa", "button"); await pause(800);
  const dialog = await b.evaluate(`document.querySelector("dialog[open]")?.innerText ?? ""`);
  ok("grant confirmation explains the consequences", /só com o perfil escolhido/.test(dialog) && /Cada mudança fica registrada/.test(dialog), dialog.slice(0, 120));
  await b.key("Escape", "Escape", 27); await pause(500);
  ok("Escape cancels the confirmation", await b.evaluate(`!document.querySelector("dialog[open]")`));

  // 5. Financeiro: advance next step and installments note.
  await b.viewport(1440); await b.open("/loja/repasses"); await theme("light"); await pause(1500);
  const payouts = await b.text("main");
  ok("payouts say the values are expected, not balance", /não são saldo disponível/.test(payouts));
  ok("payouts separate customer installments from the advance", /não atrasam a antecipação/.test(payouts));
  for (const mode of ["light", "dark"]) for (const width of SIZES) {
    await front(); await b.viewport(width); await b.open("/loja/repasses"); await theme(mode); await pause(700);
    ok(`payouts ${mode} ${width}: no horizontal scroll`, !(await overflow()));
  }

  // 6. New unit: suggestion is labelled; account e-mail read only; terms untouched.
  await b.viewport(390); await b.open("/unidades/nova"); await theme("light"); await pause(1500);
  ok("new unit page opens (administrator of the active unit)", await b.evaluate("location.pathname") === "/unidades/nova");
  ok("e-mail is the account's and read only", await b.evaluate(`document.getElementById("reg-responsible_email")?.readOnly ?? true`));
  ok("terms are not pre-accepted", await b.evaluate(`!document.querySelector('input[name="terms"]')?.checked`));
  ok("no JavaScript errors on the visited pages", b.errors.length === 0, JSON.stringify(b.errors.slice(0, 3)));
} finally {
  await b.close();
}
const bad = failures();
console.log(`${bad.length} failure(s)`);
process.exit(bad.length ? 1 : 0);
