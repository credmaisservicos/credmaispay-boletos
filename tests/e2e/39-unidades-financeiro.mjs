// Browser check of the network overview, team, advance clarity and new-unit prefill in the read-only demo.
// Usage: ENABLE_PRODUCTION_DEMO_PREVIEW=true pnpm dev -p 3107; node tests/e2e/39-unidades-financeiro.mjs [baseUrl]
// Database reads, actual unit changes and grants/revocations require real accounts in staging.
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
  await b.clickText("Resumo da rede", "a"); await pause(3000);
  ok("link opens the summary", await b.evaluate("location.pathname") === "/unidades/resumo");
  const text = await b.text("main");
  ok("summary lists both administered units", text.includes("Matriz") && text.includes("Shopping") && /Comparativo por unidade/i.test(text));
  ok("summary explains advance dates and separates proposals waiting for signature", /Antecipações creditadas pela data do crédito/.test(text) && /Aprovadas aguardando aceite/.test(text));
  ok("summary shows the totals of the 2 units", /Total das 2 unidades/.test(text));
  ok("filter shows the selected period as pressed", await b.evaluate(`document.querySelector('.unit-periods .unit-period[aria-current="true"]')?.textContent`) === "Este mês");

  // 2. Filters live in the URL and keep the state.
  await b.clickText("Mês passado", "a"); await pause(3000);
  const url = await b.evaluate("location.search");
  ok("period filter is in the address", /de=\d{4}-\d{2}-01&ate=\d{4}-\d{2}-\d{2}/.test(url), url);
  ok("period chip pressed after navigation", await b.evaluate(`document.querySelector('.unit-periods .unit-period[aria-current="true"]')?.textContent`) === "Mês passado");
  await b.open("/unidades/resumo?unidade=00000000-0000-4000-8000-0000000000b2&de=2026-10-01&ate=2026-10-31"); await pause(1500);
  ok("unit filter restored from the address", await b.evaluate(`document.getElementById("sum-unit").value`) === "00000000-0000-4000-8000-0000000000b2");
  ok("only the chosen unit is shown", await b.text("#network-total-title") === "Loja Exemplo · Shopping");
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
  const unitNotice = await b.text(".info-banner");
  ok("unit outside the network stops the query", /Unidade indisponível/.test(unitNotice) && !(await b.text("#network-total-title")), unitNotice);
  await b.open("/unidades/resumo?unidade=00000000-0000-4000-8000-0000000000b2");
  await b.clickText("Vendas pagas no balcão", "main dd a"); await pause(1000);
  const drilldown = new URLSearchParams(await b.evaluate("location.search"));
  ok("metric opens the filtered branch sale list", drilldown.get("categoria") === "balcao" &&
    drilldown.get("unidade") === "00000000-0000-4000-8000-0000000000b2");
  ok("branch sale retains exact cents and the intended operational unit", /125,01/.test(await b.text(".network-records")) &&
    await b.evaluate(`document.querySelector('.network-records input[name=unit_id]')?.value`) === drilldown.get("unidade"));
  await b.open("/unidades/financeiro?categoria=caixa&situacao=retail");
  ok("cash view keeps retail collections separate and shows their source store", /Pagamento direto à loja/.test(await b.text(".network-records")) &&
    /Shopping/.test(await b.text(".network-records")));

  // Report filters do not change the current operational choice in either browser tab.
  const otherTab = await b.send("Runtime.evaluate", { expression: `(() => {
    sessionStorage.setItem("cm_unit_tab", "matriz");
    window.qaNetworkTab = window.open("/unidades/resumo?unidade=00000000-0000-4000-8000-0000000000b2");
    return Boolean(window.qaNetworkTab);
  })()`, userGesture: true, returnByValue: true });
  try {
    if (otherTab.result.value) {
      await pause(1800);
      await b.evaluate(`window.qaNetworkTab.sessionStorage.setItem("cm_unit_tab", "filial"); window.qaNetworkTab.location.href = "/unidades/financeiro?categoria=caixa"; true`);
      await pause(1800);
    }
    ok("filter navigation preserves independent tab choices", otherTab.result.value && await b.evaluate(`
      sessionStorage.getItem("cm_unit_tab") === "matriz" && window.qaNetworkTab.sessionStorage.getItem("cm_unit_tab") === "filial"
    `));
  } finally {
    await b.evaluate(`window.qaNetworkTab?.close(); sessionStorage.removeItem("cm_unit_tab"); true`);
  }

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

  // 4. Team: network members, unit filter and an invitation pending acceptance.
  await b.viewport(1440); await b.open("/unidades/equipe?busca=exemplo"); await theme("light"); await pause(1500);
  const team = await b.text("main");
  ok("team displays active and pending status", /Ativo/.test(team) && /Pendente/.test(team));
  ok("read-only team preview hides mutation controls", !/Reenviar convite|Novo funcionário/.test(team));
  await b.open("/unidades/equipe?unidade=00000000-0000-4000-8000-0000000000b2");
  ok("team restores branch filter", await b.evaluate(`document.querySelector('select[name=unidade]')?.value`) === "00000000-0000-4000-8000-0000000000b2");
  for (const mode of ["light", "dark"]) for (const width of SIZES) {
    await front(); await b.viewport(width); await b.open("/unidades/equipe"); await theme(mode); await pause(700);
    ok(`team ${mode} ${width}: no horizontal scroll`, !(await overflow()));
  }

  // 5. Financeiro: advance next step and installments note.
  await b.viewport(1440); await b.open("/loja/repasses"); await theme("light"); await pause(1500);
  await b.clickText("Como o valor chega", "summary");
  const payouts = await b.text("main");
  ok("payouts identify confirmed credit as available", /Considere disponível o valor confirmado na conta/.test(payouts));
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

  await b.cookies([["cmp_preview_role", "store_staff"], ["cmp_preview_browser", "1"]]);
  await b.open("/unidades");
  ok("employee has no network consultation links", !(await b.evaluate(`document.querySelector('nav[aria-label="Rede de unidades"]')`)));
  await b.open("/unidades/financeiro");
  ok("employee is denied direct network finance URL", /Acesso restrito/.test(await b.text("main")) &&
    !(await b.evaluate(`Boolean(document.querySelector(".network-records"))`)));
} finally {
  await b.close();
}
const bad = failures();
console.log(`${bad.length} failure(s)`);
process.exit(bad.length ? 1 : 0);
