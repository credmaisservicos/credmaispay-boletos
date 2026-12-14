/**
 * Payment capacity from bank statement lines, declared expenses and human adjustments. Pure and deterministic:
 * money is integer cents, the share is in basis points, and nothing here approves, refuses or blocks a proposal.
 * Policy (also shown to the analyst): see CAPACITY_POLICY_TEXT.
 */
export const CAPACITY_POLICY = { version: "2026-11-13.1", shareBps: 3000, monthsExpected: 3 } as const;

export const CAPACITY_POLICY_TEXT = [
  "Teto = 30% da sobra (renda menos todas as despesas e compromissos, essenciais inclusos).",
  "Renda recorrente = média mensal dos meses com extrato; renda variável entra só pelo menor mês.",
  "Despesas = média mensal das saídas dos extratos; por categoria vale o maior entre o extrato e o declarado.",
  "Fora da conta: crédito de empréstimo, saldo, transferência própria, compra no crédito (já está na fatura) e dívida interna (somada à parte).",
  "Classificação por palavras é indício, não prova: o analista corrige com justificativa.",
] as const;

export type Frequency = "monthly" | "weekly" | "fortnightly";
export const EXPENSE_CATEGORIES = {
  moradia: "Moradia", alimentacao: "Alimentação", servicos: "Água, luz, internet e telefone", transporte: "Transporte",
  saude: "Saúde", educacao: "Educação", pensao: "Pensão", cartoes: "Cartões", emprestimos: "Empréstimos e consignados",
  boletos: "Boletos sem origem clara", apostas: "Possíveis apostas", outros: "Outras despesas",
} as const;
export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES;
export const isExpenseCategory = (value: unknown): value is ExpenseCategory => typeof value === "string" && value in EXPENSE_CATEGORIES;

export type StatementLine = { id: string; documentId: string; page: number | null; occurredOn: string; amountCents: number; direction: "in" | "out"; counterparty: string; description: string };
export type DeclaredExpense = { category: ExpenseCategory; monthlyCents: number };
export type Adjustment = {
  targetType: "line" | "group" | "income" | "declared" | "extra"; targetKey: string;
  /** exclude | income | auto (reverts) | an expense category */
  category: string | null; monthlyCents: number | null; reason: string; createdAt: string;
};
export type Proposal = { firstDueOn: string; frequency: Frequency; count: number; installmentCents: number };
export type CapacityInput = {
  lines: StatementLine[];
  /** First day (YYYY-MM-01) of each statement month the documents claim to cover. */
  statementMonths: string[];
  declaredIncomeCents: number | null;
  declaredExpenses: DeclaredExpense[];
  /** Monthly equivalent of active CredMaisPay installments, from the system (not from the bank lines). */
  internalMonthlyCents: number;
  customerName: string;
  adjustments: Adjustment[];
  proposal: Proposal | null;
  /** Statements still being read, or cut off: the result cannot be complete. */
  extractionPending: boolean;
  extractionTruncated: boolean;
};

type Kind = "salary" | "income_other" | "own_transfer" | "loan_credit" | "balance" | "internal" | "card_purchase" | "consigned_discounted" | "expense";
export type Cadence = "daily" | "weekly" | "fortnightly" | "monthly" | "none";
export type Flag = "possible_betting" | "intermediary" | "possible_loan" | "consigned" | "boleto" | "same_payee" | "unidentified";
export const FLAG_TEXT: Record<Flag, string> = {
  possible_betting: "Indício de casa de apostas pelo nome; não comprova apostas.",
  intermediary: "Intermediadora de pagamento: não diz o destino final do dinheiro.",
  possible_loan: "Parece parcela de empréstimo; recorrência sozinha não comprova.",
  consigned: "Consignado: confira se já foi descontado do salário líquido.",
  boleto: "Pagamento de boleto; o beneficiário pode não aparecer no extrato.",
  unidentified: "Destinatário não identificado no extrato: não dá para separar pagamentos de pessoas diferentes.",
  same_payee: "Três ou mais pagamentos à mesma pessoa ou chave.",
};
export const CADENCE_TEXT: Record<Cadence, string> = { daily: "diária", weekly: "semanal", fortnightly: "quinzenal", monthly: "mensal", none: "avulsa" };

export type ClassifiedLine = StatementLine & { kind: Kind; treatment: "income" | "expense" | "excluded"; category: ExpenseCategory | null; uncertain: boolean; reason: string; adjusted: boolean; groupKey: string };
export type Group = {
  key: string; label: string; direction: "in" | "out"; count: number; totalCents: number; monthlyAvgCents: number; cadence: Cadence;
  category: ExpenseCategory | null; treatment: "income" | "expense" | "excluded" | "mixed"; flags: Flag[]; uncertain: boolean;
  evidence: { lineId: string; documentId: string; page: number | null; occurredOn: string; amountCents: number }[];
};
export type CategoryRow = { category: ExpenseCategory; statementCents: number; declaredCents: number; usedCents: number; source: "extrato" | "declarado" | "ajuste" };

export type CapacityResult = {
  policy: typeof CAPACITY_POLICY.version;
  status: "incomplete" | "partial" | "ready";
  pendingReasons: string[];
  monthsCovered: string[];
  incomeCents: number | null; incomeSource: "extrato" | "ajuste" | "declarado" | null;
  fixedIncomeCents: number; variableIncomeCents: number; declaredIncomeCents: number | null;
  perMonth: { month: string; incomeCents: number; expenseCents: number }[];
  categories: CategoryRow[]; extraCents: number; internalMonthlyCents: number;
  expensesCents: number; surplusCents: number | null; capCents: number | null;
  groups: Group[]; lines: ClassifiedLine[]; uncertainCount: number;
  schedule: ScheduleCheck | null;
};
export type ScheduleCheck = {
  monthlyEquivalentCents: number; maxMonthCents: number; maxMonth: string; byMonth: { month: string; cents: number }[];
  maxInstallmentCents: number | null; withinCap: boolean | null;
};

const strip = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
const hit = (text: string, words: string[]) => words.some((word) => new RegExp(`(^|[^A-Z0-9])${word}([^A-Z0-9]|$)`).test(text));

const BET = ["BET", "BETANO", "BETFAIR", "BET365", "SPORTINGBET", "BLAZE", "PIXBET", "ESTRELABET", "APOSTA", "APOSTAS", "CASSINO", "CASINO", "TIGRINHO", "BETNACIONAL", "BETSSON", "KTO", "F12", "BRAZINO"];
const INTERMEDIARY = ["PAGSEGURO", "PAGBANK", "MERCADO PAGO", "MERCADOPAGO", "PICPAY", "EBANX", "PAGAR ME", "PAGARME", "STONE", "CIELO", "GETNET", "SUMUP", "NUPAY", "ASAAS", "IUGU"];
const ESSENTIAL: [ExpenseCategory, string[]][] = [
  ["moradia", ["ALUGUEL", "CONDOMINIO", "IPTU", "IMOBILIARIA", "FINANCIAMENTO IMOBILIARIO"]],
  ["servicos", ["ENERGIA", "LUZ", "CEMIG", "ENEL", "CPFL", "COPEL", "AGUA", "SABESP", "COPASA", "SANEPAR", "INTERNET", "VIVO", "CLARO", "TIM", "OI", "NET", "GAS"]],
  ["alimentacao", ["SUPERMERCADO", "MERCADO", "MERCEARIA", "PADARIA", "ACOUGUE", "ATACADAO", "ASSAI", "CARREFOUR", "RESTAURANTE", "LANCHONETE", "IFOOD"]],
  ["transporte", ["COMBUSTIVEL", "POSTO", "UBER", "99", "ONIBUS", "METRO", "PEDAGIO", "SEM PARAR", "IPVA", "SEGURO AUTO"]],
  ["saude", ["FARMACIA", "DROGARIA", "DROGASIL", "PAGUE MENOS", "UNIMED", "PLANO DE SAUDE", "HOSPITAL", "CLINICA", "LABORATORIO"]],
  ["educacao", ["ESCOLA", "COLEGIO", "FACULDADE", "UNIVERSIDADE", "MENSALIDADE ESCOLAR", "CURSO"]],
  ["pensao", ["PENSAO", "ALIMENTOS"]],
];
const SALARY = ["SALARIO", "FOLHA", "PROVENTOS", "VENCIMENTOS", "PAGTO SALARIO", "BENEFICIO", "INSS", "APOSENTADORIA", "PENSAO INSS"];
const LOAN_CREDIT = ["EMPRESTIMO", "CREDITO PESSOAL", "CREDITO CONSIGNADO", "LIBERACAO DE CREDITO", "FINANCIAMENTO", "SAQUE FGTS", "CDC"];
const LOAN_PAYMENT = ["EMPRESTIMO", "CREDITO PESSOAL", "FINANCIAMENTO", "CDC", "PARCELA EMPRESTIMO", "PARC EMPR"];

/** Key of a payee the statement does not identify: those lines share a group and are flagged, never matched to a person. */
export const UNIDENTIFIED = "SEM IDENTIFICACAO";
export const normalizeGroupKey = (counterparty: string, description: string) => {
  const base = strip(counterparty || description)
    .replace(/\b(PIX|TED|DOC|TRANSF(ERENCIA)?|ENVIADO|ENVIADA|RECEBIDO|RECEBIDA|PAGTO|PAGAMENTO|PGTO|DEB|COMPRA|DEBITO|CREDITO|EM CONTA|PARA|DE)\b/g, " ")
    .replace(/[.\-/]+/g, "").replace(/\s+/g, " ").trim();
  return (base || UNIDENTIFIED).slice(0, 60);
};

const isOwn = (key: string, customerName: string) => {
  const name = strip(customerName).replace(/[^A-Z ]/g, " ").split(/\s+/).filter((part) => part.length > 2);
  if (name.length < 2) return false;
  const tokens = new Set(key.split(" "));
  // Sharing surnames proves nothing: the whole name must appear.
  return name.every((part) => tokens.has(part));
};

function classify(line: StatementLine, customerName: string): Omit<ClassifiedLine, keyof StatementLine | "adjusted" | "groupKey"> {
  const text = strip(`${line.counterparty} ${line.description}`);
  const key = normalizeGroupKey(line.counterparty, line.description);
  const excluded = (kind: Kind, reason: string, uncertain = false) => ({ kind, treatment: "excluded" as const, category: null, uncertain, reason });
  if (hit(text, ["SALDO", "SALDO ANTERIOR", "SALDO INICIAL", "SALDO FINAL", "SALDO DO DIA"])) return excluded("balance", "Saldo não é renda nem despesa.");
  const bank = strip(line.description);
  // A company name (e.g. "INVESTIMENTO ...") proves no own account: only the bank's own description counts, and a doubt stays visible.
  if (hit(bank, ["MESMA TITULARIDADE", "TRANSF PROPRIA", "ENTRE CONTAS", "CONTA PROPRIA"])) return excluded("own_transfer", "Movimento entre contas próprias, pelo texto do banco.");
  if (isOwn(key, customerName) || hit(bank, ["APLICACAO", "RESGATE", "APLIC AUTOMATICA"])) return excluded("own_transfer", "Parece movimento próprio ou aplicação; confirme.", true);
  if (hit(text, ["CREDMAIS", "CREDMAISPAY", "AGIL"])) return excluded("internal", "Obrigação interna: entra pela base da CredMaisPay, não pelo extrato.");
  if (line.direction === "in") {
    if (hit(text, LOAN_CREDIT)) return excluded("loan_credit", "Crédito de empréstimo não é renda.", true);
    if (hit(text, SALARY)) return { kind: "salary", treatment: "income", category: null, uncertain: false, reason: "Salário ou benefício pelo texto do lançamento." };
    return { kind: "income_other", treatment: "income", category: null, uncertain: true, reason: "Entrada sem origem clara." };
  }
  if (hit(text, ["COMPRA NO CREDITO", "COMPRA CREDITO", "COMPRA CARTAO CREDITO", "COMPRA CARTAO DE CREDITO"])) return excluded("card_purchase", "Compra no crédito: já aparece no pagamento da fatura.");
  if (hit(text, ["FATURA", "PAGTO CARTAO", "PAGAMENTO CARTAO", "CARTAO DE CREDITO"])) return { kind: "expense", treatment: "expense", category: "cartoes", uncertain: false, reason: "Pagamento de fatura de cartão." };
  if (hit(text, ["CONSIGNADO"])) {
    // A discount made in the payroll never reaches the account: counting it would take it twice from the net salary.
    if (hit(text, ["DESCONTO", "DESC FOLHA", "EM FOLHA", "DESCONTADO"])) return excluded("consigned_discounted", "Consignado descontado em folha: já reduz o salário líquido.", true);
    return { kind: "expense", treatment: "expense", category: "emprestimos", uncertain: false, reason: "Parcela de consignado paga pela conta." };
  }
  if (hit(text, LOAN_PAYMENT)) return { kind: "expense", treatment: "expense", category: "emprestimos", uncertain: true, reason: "Possível parcela de empréstimo pelo texto." };
  if (hit(text, BET)) return { kind: "expense", treatment: "expense", category: "apostas", uncertain: true, reason: "Nome sugere casa de apostas; indício, não prova." };
  for (const [category, words] of ESSENTIAL) if (hit(text, words)) return { kind: "expense", treatment: "expense", category, uncertain: false, reason: "Despesa reconhecida pelo texto." };
  if (hit(text, ["BOLETO", "PAGTO TITULO", "PAG TITULO", "PAGAMENTO DE TITULO", "COBRANCA"])) return { kind: "expense", treatment: "expense", category: "boletos", uncertain: true, reason: "Boleto sem beneficiário identificado." };
  return { kind: "expense", treatment: "expense", category: "outros", uncertain: false, reason: "Saída sem categoria específica." };
}

const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
const monthOf = (iso: string) => iso.slice(0, 7);
const median = (values: number[]) => { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.floor(sorted.length / 2)] ?? 0; };

/** Cadence from dates: daily, weekly, fortnightly (about 15 days) or monthly; anything else is "none". */
export function detectCadence(dates: string[]): Cadence {
  const days = [...new Set(dates.map(dayNumber))].sort((a, b) => a - b);
  if (days.length < 2) return "none";
  const gaps = days.slice(1).map((day, index) => day - days[index]);
  const gap = median(gaps);
  const months = new Set(dates.map(monthOf)).size;
  if (days.length >= 8 && gap <= 2) return "daily";
  if (days.length >= 3 && gap >= 6 && gap <= 8) return "weekly";
  if (days.length >= 3 && gap >= 13 && gap <= 16) return "fortnightly";
  if (months >= 2 && gap >= 25 && gap <= 35) return "monthly";
  return "none";
}

const latest = (adjustments: Adjustment[]) => {
  const map = new Map<string, Adjustment>();
  for (const item of [...adjustments].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) map.set(`${item.targetType}:${item.targetKey}`, item);
  return map;
};

function applyAdjustment(base: ReturnType<typeof classify>, adjustment: Adjustment | undefined, direction: "in" | "out") {
  if (!adjustment || adjustment.category === "auto" || adjustment.category === null) return { ...base, adjusted: false };
  const reason = `Ajuste humano: ${adjustment.reason}`;
  if (adjustment.category === "exclude") return { ...base, treatment: "excluded" as const, category: null, uncertain: false, reason, adjusted: true };
  if (adjustment.category === "income" && direction === "in") return { ...base, treatment: "income" as const, category: null, uncertain: false, reason, adjusted: true };
  if (isExpenseCategory(adjustment.category) && direction === "out") return { ...base, treatment: "expense" as const, category: adjustment.category, uncertain: false, reason, adjusted: true };
  return { ...base, adjusted: false };
}

export function scheduleDueDates(proposal: Proposal) {
  const first = new Date(`${proposal.firstDueOn}T00:00:00Z`);
  return Array.from({ length: proposal.count }, (_, index) => {
    if (proposal.frequency === "monthly") {
      const month = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + index, 1));
      const last = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
      return new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), Math.min(first.getUTCDate(), last))).toISOString().slice(0, 10);
    }
    return new Date(first.getTime() + index * (proposal.frequency === "weekly" ? 7 : 15) * 86_400_000).toISOString().slice(0, 10);
  });
}

const PER_YEAR: Record<Frequency, number> = { monthly: 12, weekly: 52, fortnightly: 26 };
export const monthlyEquivalent = (cents: number, frequency: Frequency) => Math.ceil(cents * PER_YEAR[frequency] / 12);

/** Real due dates, summed per calendar month, against the cap (a monthly cap does not allow the same value every week). */
export function checkSchedule(proposal: Proposal, capCents: number | null): ScheduleCheck {
  const totals = new Map<string, number>();
  for (const due of scheduleDueDates(proposal)) totals.set(monthOf(due), (totals.get(monthOf(due)) ?? 0) + proposal.installmentCents);
  const byMonth = [...totals].map(([month, cents]) => ({ month, cents })).sort((a, b) => a.month.localeCompare(b.month));
  const worst = byMonth.reduce((best, item) => item.cents > best.cents ? item : best, { month: "", cents: 0 });
  return {
    monthlyEquivalentCents: monthlyEquivalent(proposal.installmentCents, proposal.frequency), maxMonthCents: worst.cents, maxMonth: worst.month, byMonth,
    maxInstallmentCents: capCents === null ? null : capCents === 0 ? 0 : Math.floor(capCents / Math.max(1, Math.ceil(worst.cents / proposal.installmentCents))),
    withinCap: capCents === null ? null : worst.cents <= capCents,
  };
}

const safe = (value: number) => Number.isSafeInteger(value) && value >= 0 ? value : 0;

export function analyzeCapacity(input: CapacityInput): CapacityResult {
  const adjusted = latest(input.adjustments);
  const lines: ClassifiedLine[] = input.lines
    .filter((line) => Number.isSafeInteger(line.amountCents) && line.amountCents > 0 && /^\d{4}-\d{2}-\d{2}$/.test(line.occurredOn))
    .map((line) => {
      const groupKey = normalizeGroupKey(line.counterparty, line.description);
      const own = adjusted.get(`line:${line.id}`) ?? adjusted.get(`group:${groupKey}`);
      return { ...line, groupKey, ...applyAdjustment(classify(line, input.customerName), own, line.direction) };
    });

  const monthsCovered = [...new Set(lines.map((line) => monthOf(line.occurredOn)))].sort();
  const monthCount = Math.max(1, Math.min(CAPACITY_POLICY.monthsExpected, monthsCovered.length));

  // Groups: cadence and evidence per payee, over every non-balance line.
  const byGroup = new Map<string, ClassifiedLine[]>();
  for (const line of lines) if (line.kind !== "balance") byGroup.set(`${line.direction}:${line.groupKey}`, [...(byGroup.get(`${line.direction}:${line.groupKey}`) ?? []), line]);
  const groups: Group[] = [...byGroup].map(([key, items]) => {
    const cadence = detectCadence(items.map((item) => item.occurredOn));
    const text = strip(items.map((item) => `${item.counterparty} ${item.description}`).join(" "));
    const flags: Flag[] = [];
    if (items[0].direction === "out") {
      if (hit(text, BET)) flags.push("possible_betting");
      if (hit(text, INTERMEDIARY)) flags.push("intermediary");
      if (items.some((item) => item.category === "emprestimos")) flags.push(hit(text, ["CONSIGNADO"]) ? "consigned" : "possible_loan");
      if (items.some((item) => item.category === "boletos")) flags.push("boleto");
      if (items[0].groupKey === UNIDENTIFIED) flags.push("unidentified");
      else if (items.length >= 3 && !items.every((item) => item.kind !== "expense")) flags.push("same_payee");
    }
    const treatments = new Set(items.map((item) => item.treatment));
    const total = items.reduce((sum, item) => sum + item.amountCents, 0);
    return {
      key, label: items[0].groupKey, direction: items[0].direction, count: items.length, totalCents: total, monthlyAvgCents: Math.round(total / monthCount), cadence,
      category: items.find((item) => item.category)?.category ?? null, treatment: treatments.size === 1 ? [...treatments][0] as Group["treatment"] : "mixed", flags,
      uncertain: items.some((item) => item.uncertain && !item.adjusted),
      evidence: items.slice(0, 3).map((item) => ({ lineId: item.id, documentId: item.documentId, page: item.page, occurredOn: item.occurredOn, amountCents: item.amountCents })),
    };
  }).sort((a, b) => b.totalCents - a.totalCents);
  const cadenceOf = new Map(groups.map((group) => [group.key, group.cadence]));

  // Income: recurring groups average over the covered months; variable income counts only its weakest month.
  const incomeLines = lines.filter((line) => line.treatment === "income");
  const recurringIncome = incomeLines.filter((line) => line.kind === "salary" || (cadenceOf.get(`in:${line.groupKey}`) ?? "none") !== "none");
  const variableIncome = incomeLines.filter((line) => !recurringIncome.includes(line));
  const sum = (items: ClassifiedLine[]) => items.reduce((total, item) => total + item.amountCents, 0);
  const fixedIncomeCents = Math.round(sum(recurringIncome) / monthCount);
  const variableByMonth = monthsCovered.map((month) => sum(variableIncome.filter((line) => monthOf(line.occurredOn) === month)));
  const variableIncomeCents = variableIncome.length && monthsCovered.length ? Math.min(...variableByMonth) : 0;
  const documentedIncome = incomeLines.length ? fixedIncomeCents + variableIncomeCents : null;

  const incomeAdjustment = adjusted.get("income:renda");
  const overridden = incomeAdjustment && incomeAdjustment.category !== "auto" && incomeAdjustment.monthlyCents !== null ? safe(incomeAdjustment.monthlyCents) : null;
  const declaredIncome = input.declaredIncomeCents !== null && input.declaredIncomeCents > 0 ? input.declaredIncomeCents : null;
  const incomeCents = overridden ?? documentedIncome ?? null;
  const incomeSource = overridden !== null ? "ajuste" : documentedIncome !== null ? "extrato" : null;

  // Expenses per category: the larger of statement and declared (the statement does not prove the absence of a bill).
  const expenseLines = lines.filter((line) => line.treatment === "expense" && line.category);
  const categories: CategoryRow[] = [];
  for (const category of Object.keys(EXPENSE_CATEGORIES) as ExpenseCategory[]) {
    const statementCents = Math.round(sum(expenseLines.filter((line) => line.category === category)) / monthCount);
    const declaredBase = safe(input.declaredExpenses.filter((item) => item.category === category).reduce((total, item) => total + item.monthlyCents, 0));
    const declaredAdjustment = adjusted.get(`declared:${category}`);
    const declaredCents = declaredAdjustment && declaredAdjustment.category !== "auto"
      ? declaredAdjustment.category === "exclude" ? 0 : safe(declaredAdjustment.monthlyCents ?? declaredBase) : declaredBase;
    const usedCents = Math.max(statementCents, declaredCents);
    if (usedCents > 0 || statementCents > 0) categories.push({ category, statementCents, declaredCents, usedCents, source: declaredAdjustment && declaredAdjustment.category !== "auto" ? "ajuste" : declaredCents > statementCents ? "declarado" : "extrato" });
  }
  const extraCents = [...adjusted.values()].filter((item) => item.targetType === "extra" && item.category !== "auto" && item.category !== "exclude").reduce((total, item) => total + safe(item.monthlyCents ?? 0), 0);
  const internalMonthlyCents = safe(input.internalMonthlyCents);
  const expensesCents = categories.reduce((total, row) => total + row.usedCents, 0) + extraCents + internalMonthlyCents;

  const perMonth = monthsCovered.map((month) => ({
    month, incomeCents: sum(incomeLines.filter((line) => monthOf(line.occurredOn) === month)),
    expenseCents: sum(expenseLines.filter((line) => monthOf(line.occurredOn) === month)),
  }));

  const uncertainCount = lines.filter((line) => line.uncertain && !line.adjusted).length;
  const pendingReasons: string[] = [];
  if (incomeCents === null) pendingReasons.push(declaredIncome ? "Renda só declarada, sem comprovação nos extratos." : "Renda não encontrada nos extratos.");
  if (monthsCovered.length < CAPACITY_POLICY.monthsExpected) pendingReasons.push(`Extratos cobrem ${monthsCovered.length} de ${CAPACITY_POLICY.monthsExpected} meses.`);
  const missingMonths = input.statementMonths.map((month) => month.slice(0, 7)).filter((month) => !monthsCovered.includes(month));
  if (missingMonths.length && lines.length) pendingReasons.push(`Sem lançamentos lidos em ${missingMonths.join(", ")}.`);
  if (input.extractionPending) pendingReasons.push("Extratos ainda em leitura.");
  if (input.extractionTruncated) pendingReasons.push("Algum extrato teve a leitura cortada por tamanho.");
  if (uncertainCount) pendingReasons.push(`${uncertainCount} lançamento(s) com classificação incerta.`);
  const status = incomeCents === null ? "incomplete" : pendingReasons.length ? "partial" : "ready";

  // Sobra and cap in cents; BigInt keeps 3000 bps exact for any safe amount.
  const surplusCents = incomeCents === null ? null : Math.max(0, incomeCents - expensesCents);
  const capCents = surplusCents === null ? null : Number(BigInt(surplusCents) * BigInt(CAPACITY_POLICY.shareBps) / BigInt(10000));

  return {
    policy: CAPACITY_POLICY.version, status, pendingReasons, monthsCovered, incomeCents, incomeSource: incomeSource ?? (declaredIncome ? "declarado" : null),
    fixedIncomeCents, variableIncomeCents, declaredIncomeCents: declaredIncome, perMonth, categories, extraCents, internalMonthlyCents, expensesCents,
    surplusCents, capCents, groups, lines, uncertainCount,
    schedule: input.proposal && input.proposal.count > 0 && input.proposal.installmentCents > 0
      ? checkSchedule(input.proposal, status === "ready" ? capCents : null) : null,
  };
}

/** Groups the analyst must look at: recurring or flagged expenses, and every doubt, including ones the rules excluded or counted as income. */
export const reviewGroups = (groups: Group[]) =>
  groups.filter((group) => group.uncertain || (group.direction === "out" && group.treatment !== "excluded" && (group.cadence !== "none" || group.flags.length > 0))).slice(0, 15);
