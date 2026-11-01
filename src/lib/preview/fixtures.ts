import "server-only";

/** Fictitious data for the local front-end preview. No real people or documents. */

const STORE_ID = "00000000-0000-4000-8000-000000000001";
const OTHER_STORE_ID = "00000000-0000-4000-8000-000000000002";
const SUSPENDED_STORE_ID = "00000000-0000-4000-8000-000000000003";
const day = (offset: number) => {
  const date = new Date(Date.now() + offset * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
};
const at = (offsetDays: number, hours = 0) => new Date(Date.now() + offsetDays * 86_400_000 + hours * 3_600_000).toISOString();
const uid = (group: number, index: number) => `00000000-0000-4000-8${String(group).padStart(3, "0")}-${String(index).padStart(12, "0")}`;

export const PREVIEW_USER_ID = uid(9, 1);
export const PREVIEW_OPERATOR_ID = uid(9, 2);
export const PREVIEW_STORE_ID = STORE_ID;

type Row = Record<string, unknown>;

const customers: Row[] = [
  ["Mariana Souza Lima", "12345678909", 320000],
  ["Carlos Henrique Prado", "98765432100", 450000],
  ["Fernanda Alves Rocha", "11122233396", 280000],
  ["João Pedro Martins", "44455566677", 510000],
  ["Patrícia Gomes Nunes", "77788899910", 365000],
  ["Rafael Teixeira Dias", "22233344405", 240000],
  ["Beatriz Moura Castro", "55566677788", 610000],
  ["Lucas Ferreira Ramos", "66677788899", 300000],
  ["Aline Barbosa Freitas", "33344455566", 290000],
  ["Diego Santana Cruz", "88899900011", 420000],
  ["Helena Ribeiro Pires", "99900011122", 350000],
].map(([full_name, cpf, income], index) => ({
  id: uid(2, index + 1), store_id: index < 8 ? STORE_ID : OTHER_STORE_ID, full_name, cpf, birth_date: `198${index}-0${(index % 9) + 1}-15`,
  phone: `(11) 9${8000 + index}-${1000 + index * 7}`, email: `cliente${index + 1}@exemplo.com.br`,
  postal_code: "01310-100", address_line: "Avenida Exemplo", address_number: String(100 + index * 12), address_complement: index % 2 ? "Apto 12" : null,
  neighborhood: "Centro", city: "São Paulo", state: "SP", occupation: ["Vendedora", "Motorista", "Professora", "Técnico", "Enfermeira", "Autônomo", "Analista", "Estudante", "Recepcionista", "Eletricista", "Farmacêutica"][index],
  monthly_income_cents: income, created_at: at(-30 + index),
}));

const applicationSeed: [string, number, number, number, number, string, boolean, number][] = [
  // status, sale cents, entry cents, count, frequency idx, description, waiting, created offset (days)
  ["submitted", 189900, 20000, 10, 0, "Geladeira Frost Free 410L", true, 0],
  ["in_review", 249000, 0, 12, 0, "Smart TV 55\" 4K", false, -1],
  ["needs_information", 89900, 10000, 8, 1, "Celular 128 GB", false, -2],
  ["approved", 159900, 15000, 10, 0, "Sofá retrátil 3 lugares", false, -3],
  ["sale_completed", 120000, 0, 6, 0, "Notebook 15\"", false, -75],
  ["sale_completed", 75000, 5000, 10, 2, "Máquina de lavar 12 kg", false, -40],
  ["rejected", 399000, 0, 18, 0, "Conjunto de quarto", false, -6],
  ["draft", 54900, 0, 5, 1, "Micro-ondas 30L", false, -1],
  ["submitted", 68000, 8000, 6, 2, "Óculos de grau multifocal", true, 0],
  ["submitted", 32000, 0, 4, 1, "Lentes de contato anuais", false, 0],
  ["needs_information", 145000, 20000, 10, 0, "Armação premium e lentes", false, -1],
];
const frequencies = ["monthly", "weekly", "fortnightly"];
const rates = [1299, 999, 899];

const applications: Row[] = applicationSeed.map(([status, sale, entry, count, freq, description, waiting, created], index) => {
  const fee = Math.round(sale * rates[freq] / 10000);
  return {
    id: uid(3, index + 1), protocol: `CMP-2026-${String(1048 - index).padStart(5, "0")}`, request_key: uid(8, index + 1), status, store_id: customers[index].store_id,
    customer_id: customers[index].id, customer_waiting: waiting,
    proposed_sale_amount_cents: sale, proposed_entry_cents: entry, proposed_installment_count: count,
    proposed_installment_cents: Math.ceil((sale - entry) / count) + fee, proposed_payment_frequency: frequencies[freq],
    proposed_first_due_on: day(created + 30), sale_description: description,
    submitted_at: status === "draft" ? null : at(created, index >= 8 ? -(index - 7) * 0.4 : -2), created_at: at(created, -3), updated_at: at(created),
  };
});

const decisionFor = (index: number, action: string, reason: string | null, validOffset: number): Row => {
  const application = applications[index];
  const sale = application.proposed_sale_amount_cents as number;
  const entry = application.proposed_entry_cents as number;
  const count = application.proposed_installment_count as number;
  const rate = rates[frequencies.indexOf(application.proposed_payment_frequency as string)];
  const fee = Math.round(sale * rate / 10000);
  return {
    id: uid(4, index + 1), application_id: application.id, store_id: application.store_id, action, reason,
    approved_sale_amount_cents: sale, approved_entry_cents: entry, approved_installment_count: count,
    approved_installment_cents: Math.ceil((sale - entry) / count) + fee, approved_payment_frequency: application.proposed_payment_frequency,
    approved_addon_rate_bps: rate, approved_total_installments_cents: sale - entry + fee * count,
    valid_until: day(validOffset), created_at: at(-index, 1),
  };
};

const decisions: Row[] = [
  decisionFor(2, "needs_information", "Envie o extrato bancário do mês mais recente e um comprovante de endereço legível.", 5),
  decisionFor(3, "approved", null, 4),
  decisionFor(4, "approved", null, -70),
  decisionFor(5, "approved", null, -35),
  decisionFor(6, "rejected", "Renda comprovada insuficiente para o valor das parcelas.", 0),
  decisionFor(10, "needs_information", "O comprovante de renda está cortado. Envie o holerite completo.", 5),
];

const sales: Row[] = [];
const storePayouts: Row[] = [];
const installments: Row[] = [];
const notificationJobs: Row[] = [];
[[4, -60], [5, -25]].forEach(([appIndex, firstDue], saleIndex) => {
  const decision = decisions.find((item) => item.application_id === applications[appIndex].id)!;
  const id = uid(5, saleIndex + 1);
  const count = decision.approved_installment_count as number;
  const frequency = decision.approved_payment_frequency as string;
  sales.push({
    id, store_id: STORE_ID, application_id: applications[appIndex].id, status: "active",
    sale_amount_cents: decision.approved_sale_amount_cents, entry_cents: decision.approved_entry_cents,
    installment_count: count, installment_cents: decision.approved_installment_cents, payment_frequency: frequency,
    addon_rate_bps: decision.approved_addon_rate_bps, total_installments_cents: decision.approved_total_installments_cents,
    created_at: at(firstDue - 30),
    entry_status: (decision.approved_entry_cents as number) > 0 ? "paid" : "not_required", entry_charge_id: null,
    entry_pix_copy_paste: null, entry_charge_expires_at: null,
    entry_paid_at: (decision.approved_entry_cents as number) > 0 ? at(firstDue - 30) : null,
  });
  if ((decision.approved_entry_cents as number) > 0) {
    storePayouts.push({ id: uid(13, saleIndex * 100), store_id: STORE_ID, sale_id: id, installment_id: null, source: "entry", amount_cents: decision.approved_entry_cents, status: "completed", attempts: 1, last_error_code: null, created_at: at(firstDue - 30), completed_at: at(firstDue - 30, 1) });
  }
  const principal = (decision.approved_sale_amount_cents as number) - (decision.approved_entry_cents as number);
  let cumulative = 0;
  const step = frequency === "monthly" ? 30 : frequency === "weekly" ? 7 : 15;
  const total = decision.approved_total_installments_cents as number;
  for (let number = 1; number <= count; number += 1) {
    const offset = firstDue + (number - 1) * step;
    const installmentId = uid(6, saleIndex * 100 + number);
    const paid = offset < -8 && number !== 2;
    const amount = Math.floor(total / count) + (number <= total % count ? 1 : 0);
    const withBoleto = paid || offset < 20;
    const share = Math.floor(principal * (cumulative + amount) / total) - Math.floor(principal * cumulative / total);
    cumulative += amount;
    if (paid) {
      // One of each state for the preview: failed (oldest of sale 1), pending (recent) and completed.
      const status = saleIndex === 0 && number === 1 ? "failed" : offset > -40 ? "pending" : "completed";
      storePayouts.push({
        id: uid(13, saleIndex * 100 + number), store_id: STORE_ID, sale_id: id, installment_id: installmentId, source: "installment", amount_cents: share,
        status, attempts: status === "pending" ? 0 : 1, last_error_code: status === "failed" ? "insufficient_funds" : null,
        created_at: at(offset, 10), completed_at: status === "completed" ? at(offset, 11) : null,
      });
    }
    installments.push({
      id: installmentId, store_id: STORE_ID, sale_id: id, installment_number: number, due_on: day(offset), amount_cents: amount,
      status: paid ? "paid" : withBoleto ? "issued" : "scheduled",
      paid_at: paid ? at(offset, 14) : null,
      boleto_url: withBoleto ? "https://exemplo.com.br/boleto-ficticio" : null,
      digitable_line: withBoleto ? "34191.79001 01043.510047 91020.150008 1 00000000000000" : null,
    });
    for (const channel of ["email", "whatsapp"]) {
      const status = paid ? "sent" : offset < 0 ? "failed" : "scheduled";
      notificationJobs.push({
        id: uid(7, saleIndex * 1000 + number * 2 + (channel === "email" ? 0 : 1)), store_id: STORE_ID, installment_id: installmentId, channel, status, scheduled_on: day(offset),
        attempts: status === "scheduled" ? 0 : status === "failed" ? 3 : 1,
        last_error_code: status === "failed" ? (channel === "email" ? "resend_not_configured" : "evolution_instance_offline") : null,
        sent_at: status === "sent" ? at(offset, 9) : null,
      });
    }
  }
});

const documentTypes = ["identity", "address", "bank_statement", "bank_statement", "bank_statement", "payslip"];
const documents: Row[] = applications.filter((item) => item.status !== "draft").flatMap((application, appIndex) => documentTypes.map((type, index) => ({
  id: uid(10, appIndex * 10 + index + 1), application_id: application.id, store_id: application.store_id, document_type: type,
  file_name: `${type}-${index + 1}.pdf`, file_size_bytes: 240_000 + index * 1000,
  statement_month: type === "bank_statement" ? `${day(-30 * (index - 1)).slice(0, 7)}-01` : null,
  active: !(appIndex === 2 && type === "address"), created_at: application.created_at,
})));

const audit: Row[] = applications.flatMap((application, index) => {
  if (application.status === "draft") return [];
  const events: Row[] = [{ event_type: "application.submitted", created_at: application.submitted_at }];
  if (application.status !== "submitted") events.push({ event_type: "application.review_started", created_at: at(-index, 0.5) });
  const decision = decisions.find((item) => item.application_id === application.id);
  if (decision) events.push({ event_type: `application.${decision.action}`, created_at: decision.created_at });
  if (application.status === "sale_completed") events.push({ event_type: "sale.completed", created_at: at(-index, 2) });
  return events.map((event, eventIndex) => ({ id: uid(11, index * 10 + eventIndex), store_id: application.store_id, application_id: application.id, actor_id: null, details: {}, ...event }));
});

export const PREVIEW_TABLES: Record<string, Row[]> = {
  stores: [{
    id: STORE_ID, name: "Loja Exemplo Centro", legal_name: "Loja Exemplo Comércio Ltda.", cnpj: "11.222.333/0001-81",
    phone: "(11) 3333-4444", email: "contato@lojaexemplo.com.br", postal_code: "01310-100", address_line: "Rua das Flores",
    address_number: "250", address_complement: "Loja 3", neighborhood: "Centro", city: "São Paulo", state: "SP", logo_path: null, active: true,
    slug: "loja-exemplo-centro", created_at: at(-120), payout_method: "transfer", payout_destination: "@lojaexemplo", payout_pix_key_type: null,
  }, {
    id: OTHER_STORE_ID, name: "Ótica Visão Norte", legal_name: null, cnpj: null, phone: null, email: null, postal_code: null, address_line: null,
    address_number: null, address_complement: null, neighborhood: null, city: "Guarulhos", state: "SP", logo_path: null, active: true,
    slug: "otica-visao-norte", created_at: at(-45), payout_method: null, payout_destination: null, payout_pix_key_type: null,
  }, {
    id: SUSPENDED_STORE_ID, name: "Móveis Bairro Sul", legal_name: null, cnpj: null, phone: null, email: null, postal_code: null,
    address_line: null, address_number: null, address_complement: null, neighborhood: null, city: "Santo André", state: "SP", logo_path: null, active: false,
    slug: "moveis-bairro-sul", created_at: at(-200), payout_method: null, payout_destination: null, payout_pix_key_type: null,
  }],
  user_memberships: [
    { user_id: PREVIEW_USER_ID, store_id: STORE_ID, role: "store_admin", active: true, created_at: at(-119) },
    { user_id: uid(9, 3), store_id: STORE_ID, role: "store_staff", active: true, created_at: at(-90) },
    { user_id: uid(9, 4), store_id: STORE_ID, role: "store_staff", active: false, created_at: at(-60) },
    { user_id: uid(9, 5), store_id: OTHER_STORE_ID, role: "store_admin", active: true, created_at: at(-44) },
    { user_id: uid(9, 6), store_id: SUSPENDED_STORE_ID, role: "store_admin", active: false, created_at: at(-199) },
    { user_id: PREVIEW_OPERATOR_ID, store_id: null, role: "operator", active: true, created_at: at(-300) },
  ],
  customers,
  applications,
  application_documents: documents,
  application_decisions: decisions,
  sales,
  store_payouts: storePayouts,
  installments,
  notification_jobs: notificationJobs,
  audit_events: [
    ...audit,
    { id: uid(12, 1), store_id: STORE_ID, application_id: null, actor_id: null, event_type: "store.created", details: {}, created_at: at(-120) },
    { id: uid(12, 2), store_id: STORE_ID, application_id: null, actor_id: null, event_type: "store.member_assigned", details: {}, created_at: at(-119) },
    { id: uid(12, 3), store_id: STORE_ID, application_id: null, actor_id: null, event_type: "store.billing_profile_updated", details: {}, created_at: at(-100) },
    { id: uid(12, 4), store_id: STORE_ID, application_id: null, actor_id: null, event_type: "store.member_status_changed", details: {}, created_at: at(-20) },
    { id: uid(12, 5), store_id: OTHER_STORE_ID, application_id: null, actor_id: null, event_type: "store.created", details: {}, created_at: at(-45) },
  ],
  user_notifications: [],
  platform_settings: [{ singleton: true, default_addon_rate_bps: 1299, default_weekly_rate_bps: 999, default_fortnightly_rate_bps: 899, hours_start: 9, hours_end: 18, hours_days: [1, 2, 3, 4, 5], response_target_minutes: 30, queue_paused_until: null, queue_pause_message: null, updated_at: at(-10) }],
};
