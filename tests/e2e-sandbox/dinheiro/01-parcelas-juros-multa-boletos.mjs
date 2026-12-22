/**
 * Suíte 01 — Parcelas, Juros e Multa, Boletos (até a fronteira do Asaas)
 *
 * Pré-condições:
 * - Sandbox rodando (Supabase 54321, Postgres 54322, App Next.js 3100/3200).
 * - Asaas NÃO configurado no sandbox (`ASAAS_ENABLED !== 'true'`).
 *
 * Passos e resultados esperados:
 * 1. Criar venda R$ 1.000,00 (100000 centavos), entrada R$ 200,00 (20000), 4x R$ 200,00 (20000), taxa 0 bps.
 *    Esperado: total_installments_cents = 80000, 4 parcelas com status 'scheduled', soma = 80000.
 * 2. Ajustar vencimentos de 2 parcelas para datas vencidas (ex: -10 dias e -20 dias) e checar juros/multa:
 *    - Fórmula (src/lib/billing/late-charges.ts e private.late_charges_cents):
 *      multa = round(amount * late_fee_bps / 10000) + juros = round(amount * late_interest_monthly_bps * dias / 300000),
 *      considerando prorrogação de fim de semana e feriado para o próximo dia útil.
 *    - Conferir valor exato em centavos no Postgres (`private.late_charges_cents`) e nas telas
 *      `/operador/vencidas`, `/operador/cobranca-hoje`, `/operador/cobrancas`.
 * 3. Verificar bug de sobrescrita em `/operador/vencidas`: com 2 parcelas vencidas na MESMA venda,
 *    conferir se o drawer (`?abrir=<sale_id>`) exibe as 2 parcelas ou apenas 1 (src/app/operador/vencidas/page.tsx:49).
 * 4. Boletos manuais: `register_installment_boleto` (finance) muda status para 'issued', grava URL HTTPS e linha;
 *    rejeita URL HTTP não-HTTPS e rejeita perfil analyst/store_admin; `correct_open_boleto` corrige com auditoria.
 * 5. Fronteira do Asaas (BLOCKED esperado, nunca simulado):
 *    - `POST /api/cron/boletos` sem Authorization -> HTTP 401; com CRON_SECRET -> HTTP 503 com failed >= 1 (sem emitir boleto falso).
 *    - `POST /api/webhooks/asaas` -> HTTP 503 `not_configured`.
 *    - `POST /api/cliente/pix` e `POST /api/cliente/quitacao` com sessão de cliente -> HTTP 503 `not_configured` (ou 401 sem sessão).
 */
import {
  CRON_SECRET,
  appFetch,
  createHarness,
  dayBrazil,
  psql,
  rpc,
  service,
} from "./_sandbox.mjs";

const roundDiv = (num, den) => Math.floor((2 * num + den) / (2 * den));
const dayNum = (d) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) / 86_400_000;

function effectiveDue(dueOn, holidays = []) {
  const dt = new Date(dayNum(dueOn) * 86_400_000);
  let cur = dueOn;
  while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6 || holidays.includes(cur)) {
    dt.setUTCDate(dt.getUTCDate() + 1);
    cur = dt.toISOString().slice(0, 10);
  }
  return cur;
}

function expectedLateCents(amountCents, dueOn, onDay, feeBps, interestBps, holidays = []) {
  const days = dayNum(onDay) - dayNum(effectiveDue(dueOn, holidays));
  if (days <= 0) return 0;
  return roundDiv(amountCents * feeBps, 10_000) + roundDiv(amountCents * interestBps * days, 300_000);
}

const h = createHarness("01-parcelas-juros-multa-boletos");

try {
  const admin = await h.createTestUser("admin", { role: "operator", operator_role: "admin" });
  const finance = await h.createTestUser("fin", { role: "operator", operator_role: "finance" });
  const analyst = await h.createTestUser("an", { role: "operator", operator_role: "analyst" });
  const store = await h.createTestStore(admin.session, "parcelas");
  const storeUser = await h.createTestUser("loja", { role: "store_admin", store_id: store.id });

  // 1. Venda e parcelas em centavos exatos
  const { sale, installments, customer } = await h.createCompleteSale({
    adminSession: admin.session,
    storeUser,
    storeId: store.id,
    saleAmountCents: 100_000,
    entryCents: 20_000,
    installmentCount: 4,
    addonRateBps: 0,
    firstDueOn: dayBrazil(30),
    payoutModel: "installments",
  });

  const sumInst = installments.reduce((acc, row) => acc + Number(row.amount_cents), 0);
  h.record("01.01", {
    module: "parcelas",
    role: "store",
    description: "Venda gera 4 parcelas com soma exata em centavos (80000) e entrada (20000)",
    expected: "sale=100000, entry=20000, total_installments=80000, count=4, sum=80000, status=scheduled",
    actual: `sale=${sale.sale_amount_cents}, entry=${sale.entry_cents}, total_installments=${sale.total_installments_cents}, count=${installments.length}, sum=${sumInst}, statuses=${installments.map((i) => i.status).join(",")}`,
    ok:
      Number(sale.sale_amount_cents) === 100_000 &&
      Number(sale.entry_cents) === 20_000 &&
      Number(sale.total_installments_cents) === 80_000 &&
      installments.length === 4 &&
      sumInst === 80_000 &&
      installments.every((i) => Number(i.amount_cents) === 20_000 && i.status === "scheduled"),
    severity: "WRONG DATA",
    fileRef: "src/app/actions/applications.ts",
  });

  // 2. Juros e multa em centavos (incluindo dias úteis e feriados)
  const today = dayBrazil(0);
  const due1 = dayBrazil(-20);
  const due2 = dayBrazil(-10);
  await service("PATCH", `/rest/v1/installments?id=eq.${installments[0].id}`, { due_on: due1 }, { Prefer: "return=minimal" });
  await service("PATCH", `/rest/v1/installments?id=eq.${installments[1].id}`, { due_on: due2 }, { Prefer: "return=minimal" });

  const calRes = await rpc(finance.session, "collection_policy_calendar");
  const holidays = calRes.data?.holidays ?? [];
  const feeBps = Number(sale.late_fee_bps ?? calRes.data?.late_fee_bps ?? 200);
  const intBps = Number(sale.late_interest_monthly_bps ?? calRes.data?.late_interest_monthly_bps ?? 100);

  const expLate1 = expectedLateCents(20_000, due1, today, feeBps, intBps, holidays);
  const expLate2 = expectedLateCents(20_000, due2, today, feeBps, intBps, holidays);
  const dbLate1 = Number(psql(`select private.late_charges_cents('${sale.id}'::uuid, 20000::bigint, date '${due1}', date '${today}');`));
  const dbLate2 = Number(psql(`select private.late_charges_cents('${sale.id}'::uuid, 20000::bigint, date '${due2}', date '${today}');`));

  h.record("01.02", {
    module: "juros-multa",
    role: "operator",
    description: "Cálculo DB private.late_charges_cents coincide exatamente em centavos com a fórmula do frontend",
    expected: `p1=${expLate1}c, p2=${expLate2}c (fee=${feeBps}bps, int=${intBps}bps/mês)`,
    actual: `p1=${dbLate1}c, p2=${dbLate2}c`,
    ok: dbLate1 === expLate1 && dbLate2 === expLate2 && dbLate1 > 0 && dbLate2 > 0,
    severity: "WRONG DATA",
    fileRef: "src/lib/billing/late-charges.ts:23-27",
  });

  // 3. Tela /operador/vencidas com 2 parcelas vencidas na MESMA venda
  const vencidasRes = await appFetch(`/operador/vencidas?abrir=${sale.id}&q=${encodeURIComponent(customer.full_name)}`, {
    session: finance.session,
  });
  const hasP1 = vencidasRes.text.includes("Parcela 1");
  const hasP2 = vencidasRes.text.includes("Parcela 2");
  const hasDashAgreement = vencidasRes.text.includes("indisponível nesta fila");
  h.record("01.03", {
    module: "parcelas",
    role: "operator",
    description: "Tela /operador/vencidas exibe todas as parcelas vencidas da mesma venda no drawer (sem sobrescrever Map por sale_id)",
    expected: "HTTP 200 contendo Parcela 1 e Parcela 2 no drawer da venda",
    actual: `HTTP ${vencidasRes.status}, Parcela 1=${hasP1}, Parcela 2=${hasP2}`,
    ok: vencidasRes.status === 200 && hasP1 && hasP2,
    severity: "WRONG DATA",
    evidence: `status=${vencidasRes.status}, hasP1=${hasP1}, hasP2=${hasP2}`,
    fileRef: "src/app/operador/vencidas/page.tsx:49",
  });

  h.record("01.04", {
    module: "cobranca",
    role: "operator",
    description: "Cards 'Em acordo' e 'Perdas registradas' em /operador/vencidas mostram valores reais (não 'indisponível nesta fila')",
    expected: "Métricas populadas sem texto hardcoded 'indisponível nesta fila'",
    actual: hasDashAgreement ? "Exibe '— / indisponível nesta fila'" : "Métricas presentes",
    ok: vencidasRes.status === 200 && !hasDashAgreement,
    severity: "MISSING",
    fileRef: "src/app/operador/vencidas/page.tsx:76",
  });

  // 4. Boletos manuais: registro, guarda de papel, URL HTTPS e correção
  const inst3 = installments[2];
  const badUrl = await rpc(finance.session, "register_installment_boleto", {
    p_installment_id: inst3.id,
    p_boleto_url: "http://inseguro.example.com/boleto.pdf",
    p_digitable_line: "00190000090000000000000000000000000000000000000",
  });
  const analystReg = await rpc(analyst.session, "register_installment_boleto", {
    p_installment_id: inst3.id,
    p_boleto_url: "https://example.invalid/boleto-analyst.pdf",
    p_digitable_line: "00190000090000000000000000000000000000000000000",
  });
  const storeReg = await rpc(storeUser.session, "register_installment_boleto", {
    p_installment_id: inst3.id,
    p_boleto_url: "https://example.invalid/boleto-loja.pdf",
    p_digitable_line: "00190000090000000000000000000000000000000000000",
  }, { "x-active-store": store.id });

  h.record("01.05", {
    module: "boletos",
    role: "operator",
    description: "register_installment_boleto recusa HTTP não-HTTPS, analista e loja",
    expected: "badUrl=!ok, analyst=!ok, store=!ok",
    actual: `badUrl=${badUrl.status}, analyst=${analystReg.status}, store=${storeReg.status}`,
    ok: !badUrl.ok && !analystReg.ok && !storeReg.ok,
    severity: "BROKEN",
    fileRef: "supabase/migrations/202611160205_payment_creation_claims.sql:276",
  });

  const url1 = `https://example.invalid/boleto-${h.tag}-1.pdf`;
  const line1 = "00190000090000000000000000000000000000000000001";
  const okReg = await rpc(finance.session, "register_installment_boleto", {
    p_installment_id: inst3.id,
    p_boleto_url: url1,
    p_digitable_line: line1,
  });
  const afterReg = (await service("GET", `/rest/v1/installments?id=eq.${inst3.id}&select=status,boleto_url,digitable_line`)).data?.[0];
  h.record("01.06", {
    module: "boletos",
    role: "operator",
    description: "Financeiro registra boleto externo na parcela 3 e status muda para 'issued'",
    expected: `ok=true, status=issued, boleto_url=${url1}`,
    actual: `ok=${okReg.ok}, row=${JSON.stringify(afterReg)}`,
    ok: okReg.ok && afterReg?.status === "issued" && afterReg?.boleto_url === url1 && afterReg?.digitable_line === line1,
    severity: "BROKEN",
    fileRef: "supabase/migrations/202611160205_payment_creation_claims.sql:276",
  });

  const url2 = `https://example.invalid/boleto-${h.tag}-2.pdf`;
  const line2 = "00190000090000000000000000000000000000000000002";
  const corr = await rpc(finance.session, "correct_open_boleto", {
    p_kind: "installment",
    p_id: inst3.id,
    p_boleto_url: url2,
    p_digitable_line: line2,
    p_previous_url: url1,
    p_previous_line: line1,
    p_reason: "Correção de link QA sandbox",
  });
  const afterCorr = (await service("GET", `/rest/v1/installments?id=eq.${inst3.id}&select=status,boleto_url,digitable_line`)).data?.[0];
  h.record("01.07", {
    module: "boletos",
    role: "operator",
    description: "correct_open_boleto atualiza URL/linha digitável da parcela aberta com histórico",
    expected: `ok=true, boleto_url=${url2}, digitable_line=${line2}`,
    actual: `ok=${corr.ok}, row=${JSON.stringify(afterCorr)}`,
    ok: corr.ok && afterCorr?.boleto_url === url2 && afterCorr?.digitable_line === line2,
    severity: "BROKEN",
    fileRef: "src/app/actions/financial-management.ts:37-42",
  });

  // 5. Fronteira do Asaas (sem configuração no sandbox -> deve recusar limpo, nunca simular)
  const cronUnauth = await appFetch("/api/cron/boletos", { method: "POST" });
  h.record("01.08", {
    module: "boletos",
    role: "API client",
    description: "POST /api/cron/boletos sem Authorization é recusado com 401",
    expected: "HTTP 401",
    actual: `HTTP ${cronUnauth.status}`,
    ok: cronUnauth.status === 401,
    severity: "BROKEN",
    fileRef: "src/app/api/cron/boletos/route.ts:12",
  });

  if (CRON_SECRET) {
    const cronAuth = await appFetch("/api/cron/boletos", {
      method: "POST",
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    let cronBody = null;
    try { cronBody = JSON.parse(cronAuth.text); } catch { /* ignore */ }
    h.record("01.09", {
      module: "boletos",
      role: "API client",
      description: "Fronteira Asaas: POST /api/cron/boletos com Asaas desligado não simula emissão e reporta indisponibilidade",
      expected: "HTTP 503 com issued=0 e failed>=1 (Asaas não configurado)",
      actual: `HTTP ${cronAuth.status} body=${cronAuth.text.slice(0, 200)}`,
      ok: cronAuth.status === 503 && Number(cronBody?.issued) === 0 && Number(cronBody?.failed) >= 1,
      severity: "BLOCKED",
      evidence: `status=${cronAuth.status}`,
      fileRef: "src/lib/bank/boleto-charge.ts:86-92",
    });
  }

  const whAsaas = await appFetch("/api/webhooks/asaas", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: "evt_sandbox_test", event: "PAYMENT_RECEIVED", payment: { id: "pay_test" } }),
  });
  h.record("01.10", {
    module: "boletos",
    role: "API client",
    description: "Fronteira Asaas: POST /api/webhooks/asaas com Asaas desligado retorna 503 not_configured",
    expected: "HTTP 503 not_configured",
    actual: `HTTP ${whAsaas.status} body=${whAsaas.text.slice(0, 120)}`,
    ok: whAsaas.status === 503 && whAsaas.text.includes("not_configured"),
    severity: "BROKEN",
    fileRef: "src/app/api/webhooks/asaas/route.ts:10-11",
  });

  const clientePixNoSession = await appFetch("/api/cliente/pix", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: new URL(process.env.SANDBOX_APP_URL || "http://127.0.0.1:3100").origin },
    body: JSON.stringify({ sale_id: sale.id, number: 1 }),
  });
  h.record("01.11", {
    module: "boletos",
    role: "customer",
    description: "POST /api/cliente/pix sem sessão do cliente recusa com 401 (ou 403 se Origin divergente)",
    expected: "HTTP 401",
    actual: `HTTP ${clientePixNoSession.status}`,
    ok: clientePixNoSession.status === 401,
    severity: "BROKEN",
    fileRef: "src/app/api/cliente/pix/route.ts:10-11",
  });

  // 6. Tela /operador/cobrancas carrega sem erro e mostra a venda criada
  const cobrancasRes = await appFetch(`/operador/cobrancas?q=${encodeURIComponent(customer.full_name)}`, {
    session: finance.session,
  });
  h.record("01.12", {
    module: "parcelas",
    role: "operator",
    description: "Tela /operador/cobrancas carrega com 200 e lista o cliente da venda de teste",
    expected: "HTTP 200 contendo nome do cliente e botão de ação",
    actual: `HTTP ${cobrancasRes.status}, containsCustomer=${cobrancasRes.text.includes(customer.full_name)}`,
    ok: cobrancasRes.status === 200 && cobrancasRes.text.includes(customer.full_name),
    severity: "BROKEN",
    fileRef: "src/app/operador/cobrancas/page.tsx:18-70",
  });
} finally {
  await h.cleanup();
  const res = h.summary();
  if (res.failed > 0) process.exitCode = 1;
}
