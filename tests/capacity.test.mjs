import assert from "node:assert/strict";
import test from "node:test";
import { analyzeCapacity, reviewGroups, checkSchedule, detectCadence, monthlyEquivalent, normalizeGroupKey, scheduleDueDates } from "../src/lib/capacity/analyze.ts";

let seq = 0;
const line = (occurredOn, amountCents, direction, counterparty, description = counterparty) => ({ id: `l${seq++}`, documentId: "d1", page: 1, occurredOn, amountCents, direction, counterparty, description });
const base = (lines, extra = {}) => ({
  lines, statementMonths: ["2026-08-01", "2026-09-01", "2026-10-01"], declaredIncomeCents: null, declaredExpenses: [], internalMonthlyCents: 0,
  customerName: "Maria Souza Lima", adjustments: [], proposal: null, extractionPending: false, extractionTruncated: false, ...extra,
});
const months = ["2026-08", "2026-09", "2026-10"];
const salary = (cents = 500000) => months.map((m) => line(`${m}-05`, cents, "in", "EMPRESA ABC LTDA", "PAGTO SALARIO"));
const rent = (cents) => months.map((m) => line(`${m}-10`, cents, "out", "IMOBILIARIA SOL", "ALUGUEL"));

test("exemplo obrigatório: renda 5000, despesas 4000, sobra 1000, teto 300", () => {
  const result = analyzeCapacity(base([...salary(), ...rent(400000)]));
  assert.equal(result.incomeCents, 500000);
  assert.equal(result.expensesCents, 400000);
  assert.equal(result.surplusCents, 100000);
  assert.equal(result.capCents, 30000);
  assert.equal(result.status, "ready");
});

test("sobra negativa dá teto zero e renda ausente deixa a análise incompleta, sem teto", () => {
  assert.equal(analyzeCapacity(base([...salary(300000), ...rent(400000)])).capCents, 0);
  const noIncome = analyzeCapacity(base(rent(100000), { declaredIncomeCents: 500000 }));
  assert.equal(noIncome.status, "incomplete");
  assert.equal(noIncome.capCents, null);
  assert.equal(noIncome.incomeSource, "declarado");
});

test("valores inválidos são ignorados e o teto é sempre inteiro", () => {
  const result = analyzeCapacity(base([...salary(100001), line("2026-08-10", -5, "out", "X"), line("2026-08-10", 1.5, "out", "Y"), line("data ruim", 100, "out", "Z")]));
  assert.equal(result.capCents, Math.floor(100001 * 3000 / 10000));
  assert.ok(Number.isInteger(result.capCents));
  assert.equal(result.lines.length, 3);
});

test("empréstimo recebido, saldo e transferência própria não são renda nem despesa", () => {
  const lines = [...salary(), ...rent(400000),
    line("2026-09-01", 900000, "in", "BANCO X", "CREDITO EMPRESTIMO PESSOAL"), line("2026-09-02", 12345, "in", "SALDO ANTERIOR"),
    line("2026-09-03", 200000, "in", "MARIA SOUZA LIMA", "PIX RECEBIDO"), line("2026-09-04", 200000, "out", "MARIA SOUZA LIMA", "PIX ENVIADO")];
  const result = analyzeCapacity(base(lines));
  assert.equal(result.incomeCents, 500000);
  assert.equal(result.expensesCents, 400000);
});

test("consignado descontado em folha e compra no crédito não duplicam; fatura conta uma vez", () => {
  const lines = [...salary(), ...months.map((m) => line(`${m}-06`, 30000, "out", "BANCO Y", "DESCONTO CONSIGNADO EM FOLHA")),
    ...months.map((m) => line(`${m}-12`, 80000, "out", "BANCO Z", "PAGTO FATURA CARTAO")), line("2026-09-20", 50000, "out", "LOJA", "COMPRA NO CREDITO")];
  const result = analyzeCapacity(base(lines));
  assert.equal(result.expensesCents, 80000);
  assert.equal(result.lines.find((item) => item.kind === "consigned_discounted").treatment, "excluded");
});

test("consignado pago pela conta conta como compromisso", () => {
  const result = analyzeCapacity(base([...salary(), ...months.map((m) => line(`${m}-06`, 30000, "out", "BANCO Y", "DEBITO CONSIGNADO"))]));
  assert.equal(result.categories.find((row) => row.category === "emprestimos").usedCents, 30000);
});

test("dívida interna da CredMais soma uma vez e a baixa bancária dela é ignorada", () => {
  const lines = [...salary(), ...months.map((m) => line(`${m}-15`, 20000, "out", "CREDMAISPAY BOLETO"))];
  const result = analyzeCapacity(base(lines, { internalMonthlyCents: 20000 }));
  assert.equal(result.expensesCents, 20000);
});

test("por categoria vale o maior entre extrato e declarado, sem somar os dois", () => {
  const result = analyzeCapacity(base([...salary(), ...rent(100000)], { declaredExpenses: [{ category: "moradia", monthlyCents: 120000 }, { category: "alimentacao", monthlyCents: 50000 }] }));
  assert.equal(result.expensesCents, 170000);
  assert.equal(result.categories.find((row) => row.category === "moradia").source, "declarado");
});

test("ajuste humano reclassifica e a última decisão prevalece; renda manual substitui o extrato", () => {
  const lines = [...salary(), ...rent(400000)];
  const target = lines.find((item) => item.description === "ALUGUEL").id;
  const exclude = { targetType: "line", targetKey: target, category: "exclude", monthlyCents: null, reason: "contrato antigo", createdAt: "2026-11-01T10:00:00Z" };
  assert.equal(analyzeCapacity(base(lines, { adjustments: [exclude] })).expensesCents, 266667);
  const revert = { ...exclude, category: "auto", createdAt: "2026-11-01T11:00:00Z" };
  assert.equal(analyzeCapacity(base(lines, { adjustments: [exclude, revert] })).expensesCents, 400000);
  const income = { targetType: "income", targetKey: "renda", category: "income", monthlyCents: 600000, reason: "holerite", createdAt: "2026-11-01T12:00:00Z" };
  const result = analyzeCapacity(base(lines, { adjustments: [income] }));
  assert.equal(result.incomeSource, "ajuste");
  assert.equal(result.capCents, 60000);
});

test("cobertura parcial, leitura cortada e lançamento incerto deixam a análise parcial", () => {
  const partial = analyzeCapacity(base([...salary().slice(0, 1), ...rent(100000).slice(0, 1)]));
  assert.equal(partial.status, "partial");
  assert.ok(partial.pendingReasons.some((text) => text.includes("1 de 3")));
  assert.equal(analyzeCapacity(base(salary(), { extractionTruncated: true })).status, "partial");
  assert.equal(analyzeCapacity(base([...salary(), line("2026-08-20", 1000, "in", "FULANO")])).status, "partial");
});

test("recorrências diária, semanal, quinzenal e mensal; avulso fica sem cadência", () => {
  const every = (start, step, n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${start}T00:00:00Z`) + i * step * 86_400_000).toISOString().slice(0, 10));
  assert.equal(detectCadence(every("2026-08-01", 1, 20)), "daily");
  assert.equal(detectCadence(every("2026-08-01", 7, 8)), "weekly");
  assert.equal(detectCadence(every("2026-08-01", 15, 5)), "fortnightly");
  assert.equal(detectCadence(["2026-08-05", "2026-09-05", "2026-10-05"]), "monthly");
  assert.equal(detectCadence(["2026-08-05", "2026-08-30", "2026-10-21"]), "none");
});

test("apostas e intermediadoras são indícios sinalizados com a ressalva", () => {
  const lines = [...salary(), ...months.map((m) => line(`${m}-08`, 5000, "out", "BETANO PIX")), ...months.map((m) => line(`${m}-09`, 7000, "out", "PAGSEGURO INTERNET"))];
  const result = analyzeCapacity(base(lines));
  const bet = result.groups.find((group) => group.label.includes("BETANO"));
  assert.ok(bet.flags.includes("possible_betting") && bet.flags.includes("same_payee") && bet.uncertain);
  assert.ok(result.groups.find((group) => group.label.includes("PAGSEGURO")).flags.includes("intermediary"));
});

test("calendário real: teto mensal não autoriza a mesma parcela toda semana", () => {
  assert.equal(monthlyEquivalent(30000, "weekly"), 130000);
  assert.equal(monthlyEquivalent(30000, "fortnightly"), 65000);
  const weekly = checkSchedule({ firstDueOn: "2026-12-01", frequency: "weekly", count: 8, installmentCents: 30000 }, 30000);
  assert.equal(weekly.maxMonth, "2026-12");
  assert.equal(weekly.maxMonthCents, 150000);
  assert.equal(weekly.withinCap, false);
  assert.equal(weekly.maxInstallmentCents, 6000);
  const monthly = checkSchedule({ firstDueOn: "2026-01-31", frequency: "monthly", count: 3, installmentCents: 30000 }, 30000);
  assert.equal(monthly.withinCap, true);
  assert.deepEqual(scheduleDueDates({ firstDueOn: "2026-01-31", frequency: "monthly", count: 3, installmentCents: 1 }), ["2026-01-31", "2026-02-28", "2026-03-31"]);
  assert.equal(checkSchedule({ firstDueOn: "2026-12-01", frequency: "weekly", count: 2, installmentCents: 100 }, null).withinCap, null);
});

test("análise parcial não conclui que a proposta excede o teto", () => {
  const proposal = { firstDueOn: "2026-11-01", frequency: "monthly", count: 6, installmentCents: 40000 };
  const partial = analyzeCapacity(base([...salary(), ...rent(400000)], { proposal, extractionTruncated: true }));
  const ready = analyzeCapacity(base([...salary(), ...rent(400000)], { proposal }));
  assert.equal(partial.status, "partial");
  assert.equal(partial.capCents, 30000);
  assert.equal(partial.schedule.withinCap, null);
  assert.equal(partial.schedule.maxInstallmentCents, null);
  assert.equal(ready.status, "ready");
  assert.equal(ready.schedule.withinCap, false);
  assert.equal(ready.schedule.maxInstallmentCents, 30000);
});

test("sobrenome em comum não prova titularidade: Pix a outra pessoa conta como despesa", () => {
  const pix = months.map((m) => line(`${m}-10`, 400000, "out", "JOAO SOUZA LIMA", "PIX ENVIADO"));
  const result = analyzeCapacity(base([...salary(), ...pix]));
  assert.equal(result.expensesCents, 400000);
  assert.equal(result.capCents, 30000);
  // O nome completo do titular continua sendo transferência própria, mas fica visível como incerto.
  const own = analyzeCapacity(base([...salary(), ...months.map((m) => line(`${m}-10`, 100000, "out", "MARIA SOUZA LIMA", "PIX ENVIADO"))]));
  assert.equal(own.expensesCents, 0);
  assert.ok(own.uncertainCount > 0 && own.status === "partial");
});

test("nome comercial com INVESTIMENTO não vira transferência própria", () => {
  const pix = months.map((m) => line(`${m}-10`, 400000, "out", "INVESTIMENTO NOVO LTDA", "PIX ENVIADO"));
  const result = analyzeCapacity(base([...salary(), ...pix]));
  assert.equal(result.expensesCents, 400000);
  assert.equal(result.capCents, 30000);
});

test("chaves mascaradas distintas não se fundem e identificador vazio é sinalizado", () => {
  assert.notEqual(normalizeGroupKey("***1234", "PIX ENVIADO"), normalizeGroupKey("***9876", "PIX ENVIADO"));
  const result = analyzeCapacity(base([...salary(), ...months.map((m) => line(`${m}-10`, 1000, "out", "", "PIX ENVIADO"))]));
  assert.ok(result.groups.find((group) => group.direction === "out").flags.includes("unidentified"));
});

test("revisão: dúvida excluída ou contada como renda aparece para o analista; certeza excluída não", () => {
  const lines = [...salary(), ...months.map((m) => line(`${m}-10`, 100000, "out", "MARIA SOUZA LIMA", "PIX ENVIADO")),
    ...months.map((m) => line(`${m}-11`, 5000, "in", "FULANO", "PIX RECEBIDO")), ...months.map((m) => line(`${m}-12`, 9000, "out", "BANCO", "ENTRE CONTAS MESMA TITULARIDADE"))];
  const shown = reviewGroups(analyzeCapacity(base(lines)).groups).map((group) => `${group.direction}:${group.label}:${group.treatment}`);
  assert.ok(shown.includes("out:MARIA SOUZA LIMA:excluded"), "excluído incerto some dos alertas");
  assert.ok(shown.includes("in:FULANO:income"), "entrada incerta some dos alertas");
  assert.ok(!shown.some((item) => item.includes("BANCO")), "exclusão certa não precisa de revisão");
});

test("ajuste de grupo afeta só o destinatário escolhido", () => {
  const a = months.map((m) => line(`${m}-10`, 10000, "out", "***1234", "PIX ENVIADO"));
  const b = months.map((m) => line(`${m}-10`, 20000, "out", "***9876", "PIX ENVIADO"));
  const adjustment = { targetType: "group", targetKey: normalizeGroupKey("***1234", "PIX ENVIADO"), category: "exclude", monthlyCents: null, reason: "conferido", createdAt: "2026-11-01T10:00:00Z" };
  assert.equal(analyzeCapacity(base([...salary(), ...a, ...b], { adjustments: [adjustment] })).expensesCents, 20000);
});
