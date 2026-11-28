import "server-only";
import { createHash } from "node:crypto";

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
/** First day of the month `offset` months from now (Brazil). */
const monthStart = (offset: number) => {
  const [year, month] = day(0).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 10);
};
/** Fictitious CPF with valid check digits from a 9-digit base. */
const cpfFrom = (base: string) => {
  const digits = base.split("").map(Number);
  for (const length of [9, 10]) {
    const rest = digits.slice(0, length).reduce((sum, value, index) => sum + value * (length + 1 - index), 0) * 10 % 11;
    digits.push(rest === 10 ? 0 : rest);
  }
  return digits.join("");
};
const plusMinutes = (iso: unknown, minutes: number) => new Date(Date.parse(String(iso)) + minutes * 60_000).toISOString();

export const PREVIEW_USER_ID = uid(9, 1);
export const PREVIEW_OPERATOR_ID = uid(9, 2);
export const PREVIEW_FIELD_ID = uid(9, 7);
export const PREVIEW_STORE_ID = STORE_ID;
const STAFF_ID = uid(9, 3);

type Row = Record<string, unknown>;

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
  ["sale_completed", 219900, 20000, 10, 0, "Smart TV 50\" 4K", false, -12],
  ["sale_completed", 129900, 10000, 10, 0, "Celular 256 GB", false, -5],
  ["sale_completed", 99900, 0, 8, 0, "Guarda-roupa 6 portas", false, 0],
  ["sale_completed", 89900, 10000, 6, 0, "Fogão 5 bocas", false, -200],
  ["sale_completed", 139900, 0, 8, 0, "Colchão casal de molas", false, -130],
];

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
  ["Gustavo Lima Araújo", cpfFrom("321654987"), 380000],
  ["Camila Duarte Mendes", cpfFrom("654987321"), 295000],
  ["Thiago Rocha Batista", cpfFrom("147258369"), 330000],
  ["Sandra Oliveira Campos", cpfFrom("258369147"), 410000],
  ["Marcos Vinícius Paiva", cpfFrom("369147258"), 360000],
].map(([full_name, cpf, income], index) => ({
  // Customers 8 to 10 belong to the other store; the rest to the preview store.
  id: uid(2, index + 1), store_id: index < 8 || index > 10 ? STORE_ID : OTHER_STORE_ID, full_name, cpf, birth_date: `${1980 + index}-0${(index % 9) + 1}-15`,
  phone: `(11) 9${8000 + index}-${1000 + index * 7}`, email: `cliente${index + 1}@exemplo.com.br`,
  postal_code: "01310-100", address_line: "Avenida Exemplo", address_number: String(100 + index * 12), address_complement: index % 2 ? "Apto 12" : null,
  neighborhood: "Centro", city: "São Paulo", state: "SP", occupation: ["Vendedora", "Motorista", "Professora", "Técnico", "Enfermeira", "Autônomo", "Analista", "Estudante", "Recepcionista", "Eletricista", "Farmacêutica", "Mecânico", "Cabeleireira", "Garçom", "Costureira", "Porteiro"][index],
  monthly_income_cents: income, created_at: at(applicationSeed[index][7] - 1),
}));
const frequencies = ["monthly", "weekly", "fortnightly"];
const rates = [1299, 999, 899];

const applications: Row[] = applicationSeed.map(([status, sale, entry, count, freq, description, waiting, created], index) => {
  const fee = Math.round(sale * rates[freq] / 10000);
  return {
    id: uid(3, index + 1), protocol: `CMP-2026-${String(1048 - index).padStart(5, "0")}`, request_key: uid(8, index + 1), status, store_id: customers[index].store_id,
    customer_id: customers[index].id, customer_waiting: waiting,
    proposed_sale_amount_cents: sale, proposed_entry_cents: entry, proposed_installment_count: count,
    proposed_installment_cents: Math.ceil((sale - entry) / count) + fee, proposed_payment_frequency: frequencies[freq],
    proposed_first_due_on: day(created + 30), sale_description: description, field_agent_id: null,
    created_by: customers[index].store_id === STORE_ID ? (index % 2 ? STAFF_ID : PREVIEW_USER_ID) : uid(9, 5),
    submitted_at: status === "draft" ? null : at(created, index >= 8 && index <= 10 ? -(index - 7) * 0.4 : -2), created_at: at(created, -3), updated_at: at(created),
  };
});

const decisionFor = (index: number, action: string, reason: string | null, validOffset: number, requestedDocuments: string[] = []): Row => {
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
    valid_until: day(validOffset), requested_documents: requestedDocuments,
    // One hour after the submission (two hours before for the seed's "created" instant).
    created_at: at(applicationSeed[index][7], -1),
  };
};

const decisions: Row[] = [
  decisionFor(2, "needs_information", "Envie o extrato bancário do mês mais recente e um comprovante de endereço legível.", 5, ["bank_statement", "address"]),
  decisionFor(3, "approved", null, 4),
  decisionFor(4, "approved", null, -70),
  decisionFor(5, "approved", null, -35),
  decisionFor(6, "rejected", "Renda comprovada insuficiente para o valor das parcelas.", 0),
  decisionFor(10, "needs_information", "O comprovante de renda está cortado. Envie o holerite completo.", 5, ["payslip"]),
  ...[11, 12, 13, 14, 15].map((index) => decisionFor(index, "approved", null, applicationSeed[index][7] + 7)),
];

const sales: Row[] = [];
const storePayouts: Row[] = [];
const installments: Row[] = [];
const notificationJobs: Row[] = [];
// [application index, first due date offset]: the sale happens on the day the application was created.
[[4, -45], [5, -25], [11, 18], [12, 25], [13, 30], [14, -170], [15, -100]].forEach(([appIndex, firstDue], saleIndex) => {
  const decision = decisions.find((item) => item.application_id === applications[appIndex].id)!;
  const id = uid(5, saleIndex + 1);
  const count = decision.approved_installment_count as number;
  const frequency = decision.approved_payment_frequency as string;
  const soldAt = applications[appIndex].updated_at as string;
  sales.push({
    id, store_id: STORE_ID, application_id: applications[appIndex].id, status: "active",
    sale_amount_cents: decision.approved_sale_amount_cents, entry_cents: decision.approved_entry_cents,
    installment_count: count, installment_cents: decision.approved_installment_cents, payment_frequency: frequency,
    addon_rate_bps: decision.approved_addon_rate_bps, total_installments_cents: decision.approved_total_installments_cents,
    commission_rate_bps: 500, commission_cents: Math.round((decision.approved_sale_amount_cents as number) * 500 / 10000),
    created_at: soldAt, payout_model: "advance",
    entry_status: (decision.approved_entry_cents as number) > 0 ? "paid" : "not_required", entry_charge_id: null,
    entry_pix_copy_paste: null, entry_charge_expires_at: null,
    entry_paid_at: (decision.approved_entry_cents as number) > 0 ? plusMinutes(soldAt, 20) : null,
  });
  // One advance per sale: sale amount minus commission (one failed, one waiting for approval, the rest sent).
  const advanceStatus = saleIndex === 0 ? "failed" : saleIndex === 2 ? "awaiting_approval" : "completed";
  storePayouts.push({
    id: uid(13, saleIndex * 100), store_id: STORE_ID, sale_id: id, installment_id: null, source: "advance",
    amount_cents: (decision.approved_sale_amount_cents as number) - Math.round((decision.approved_sale_amount_cents as number) * 500 / 10000),
    gross_cents: decision.approved_sale_amount_cents, commission_cents: Math.round((decision.approved_sale_amount_cents as number) * 500 / 10000),
    status: advanceStatus, attempts: advanceStatus === "awaiting_approval" ? 0 : 1, last_error_code: advanceStatus === "failed" ? "insufficient_funds" : null,
    created_at: plusMinutes(soldAt, 20), completed_at: advanceStatus === "completed" ? plusMinutes(soldAt, 80) : null,
  });
  const step = frequency === "monthly" ? 30 : frequency === "weekly" ? 7 : 15;
  const total = decision.approved_total_installments_cents as number;
  for (let number = 1; number <= count; number += 1) {
    const offset = firstDue + (number - 1) * step;
    const installmentId = uid(6, saleIndex * 100 + number);
    // The first two sales keep installment 2 unpaid (one late case each); older sales are paid in day.
    const paid = offset < -8 && !(saleIndex < 2 && number === 2);
    const amount = Math.floor(total / count) + (number <= total % count ? 1 : 0);
    const withBoleto = paid || offset < 20;
    installments.push({
      id: installmentId, store_id: STORE_ID, sale_id: id, installment_number: number, due_on: day(offset), amount_cents: amount,
      status: paid ? "paid" : withBoleto ? "issued" : "scheduled",
      paid_at: paid ? at(offset, 14) : null,
      boleto_url: withBoleto ? "https://exemplo.com.br/boleto-ficticio" : null,
      digitable_line: withBoleto ? "34191.79001 01043.510047 91020.150008 1 00000000000000" : null,
      agreement_id: null,
    });
    for (const channel of ["email", "whatsapp"]) {
      const status = paid ? "sent" : offset < 0 ? "failed" : "scheduled";
      notificationJobs.push({
        id: uid(7, saleIndex * 1000 + number * 2 + (channel === "email" ? 0 : 1)), store_id: STORE_ID, installment_id: installmentId, channel, status, scheduled_on: day(offset),
        attempts: status === "scheduled" ? 0 : status === "failed" ? 3 : 1,
        last_error_code: status === "failed" ? (channel === "email" ? "resend_not_configured" : "evolution_instance_offline") : null,
        sent_at: status === "sent" ? at(offset, 9) : null,
        reminder_kind: "due", updated_at: at(offset, 9),
      });
    }
  }
});

const documentTypes = ["identity", "address", "bank_statement", "bank_statement", "bank_statement", "payslip"];
// A draft has only the first photos taken at the counter.
const documents: Row[] = applications.flatMap((application, appIndex) => documentTypes.slice(0, application.status === "draft" ? 2 : undefined).map((type, index) => ({
  id: uid(10, appIndex * 10 + index + 1), application_id: application.id, store_id: application.store_id, document_type: type,
  file_name: `${type}-${index + 1}.pdf`, file_size_bytes: 240_000 + index * 1000, mime_type: "application/pdf",
  statement_month: type === "bank_statement" ? `${day(-30 * (index - 1)).slice(0, 7)}-01` : null,
  additional_statement_months: [],
  active: !(appIndex === 2 && type === "address"), created_at: application.created_at,
})));

const audit: Row[] = applications.flatMap((application, index) => {
  if (application.status === "draft") return [];
  const events: Row[] = [{ event_type: "application.submitted", created_at: application.submitted_at }];
  if (application.status !== "submitted") events.push({ event_type: "application.review_started", created_at: plusMinutes(application.submitted_at, 5) });
  const decision = decisions.find((item) => item.application_id === application.id);
  if (decision) events.push({ event_type: `application.${decision.action}`, created_at: decision.created_at });
  const sale = sales.find((item) => item.application_id === application.id);
  if (sale) events.push({ event_type: "sale.completed", created_at: sale.created_at });
  if (sale?.entry_paid_at) events.push({ event_type: "entry.paid", created_at: sale.entry_paid_at });
  for (const item of installments.filter((row) => sale && row.sale_id === sale.id && row.paid_at)) events.push({ event_type: "installment.paid", created_at: item.paid_at });
  return events.map((event, eventIndex) => ({ id: uid(11, index * 100 + eventIndex), store_id: application.store_id, application_id: application.id, actor_id: null, details: {}, ...event }));
});

// ---- Store panel extras (all tied to the rows above) ----
const storeCustomers = customers.filter((row) => row.store_id === STORE_ID);
const customerOf = (applicationIndex: number) => customers[applicationIndex];
const saleOf = (applicationIndex: number) => sales.find((row) => row.application_id === applications[applicationIndex].id)!;
const soldIndexes = [4, 5, 11, 12, 13, 14, 15];
const PENDING_CONTRACT_APP = 13; // sold today: contract waiting for the counter acceptance
const phoneDigits = (row: Row) => String(row.phone).replace(/\D/g, "");

// Agreement for the late installment 2 of the first sale (entry paid, one part open).
const agreementId = uid(15, 1);
const lateInstallment = installments.find((row) => row.id === uid(6, 2))!;
lateInstallment.agreement_id = agreementId;
const agreementOriginal = lateInstallment.amount_cents as number;
const agreementTotal = agreementOriginal + 1840 - 600;
const agreementEntry = Math.round(agreementTotal * 0.3);
const firstSale = sales[0];
const agreements: Row[] = [{
  id: agreementId, store_id: STORE_ID, sale_id: firstSale.id, status: "active", original_cents: agreementOriginal, late_charges_cents: 1840, discount_cents: 600,
  total_cents: agreementTotal, entry_cents: agreementEntry, installment_count: 2,
  store_share_cents: Math.round(agreementOriginal * ((firstSale.sale_amount_cents as number) - (firstSale.entry_cents as number)) / (firstSale.total_installments_cents as number)),
  note: "Cliente teve um imprevisto no mês e parcelou o atraso em duas vezes.", created_by: PREVIEW_OPERATOR_ID, created_at: at(-8), cancelled_at: null,
}];
const agreementInstallments: Row[] = [
  { id: uid(15, 11), agreement_id: agreementId, store_id: STORE_ID, number: 1, is_entry: true, due_on: day(-8), amount_cents: agreementEntry, status: "paid", paid_at: at(-8, 3), paid_amount_cents: agreementEntry, late_charges_cents: 0, boleto_url: "https://exemplo.com.br/boleto-ficticio", digitable_line: "34191.79001 01043.510047 91020.150008 2 00000000000000" },
  { id: uid(15, 12), agreement_id: agreementId, store_id: STORE_ID, number: 2, is_entry: false, due_on: day(22), amount_cents: agreementTotal - agreementEntry, status: "open", paid_at: null, paid_amount_cents: null, late_charges_cents: 0, boleto_url: "https://exemplo.com.br/boleto-ficticio", digitable_line: "34191.79001 01043.510047 91020.150008 3 00000000000000" },
];

const preApplication = (index: number, values: Row): Row => ({
  id: uid(17, index), store_id: STORE_ID, upload_session_id: null, birth_date: "1990-05-20", email: `ficha${index}@exemplo.com.br`, postal_code: "01310-100",
  address_line: "Rua das Palmeiras", address_number: String(40 + index * 3), address_complement: null, neighborhood: "Centro", city: "São Paulo", state: "SP",
  occupation: "Assistente administrativa", monthly_income_cents: 260000, source: null, preferred_visit: null, field_agent_id: null, handled_by: null, handled_at: null,
  ...values, consent_at: values.created_at,
});
const preApplications: Row[] = [
  preApplication(1, { status: "new", full_name: "Larissa Campos Freire", cpf: cpfFrom("412563789"), phone: "(11) 98765-1234", product: "Geladeira duplex 450L", amount_cents: 259900, upload_session_id: uid(14, 1), source: "instagram", preferred_visit: "Sábado de manhã", created_at: at(0, -2) }),
  preApplication(2, { status: "new", full_name: "Ricardo Nogueira Sales", cpf: cpfFrom("523674891"), phone: "(11) 97654-2345", product: "Smart TV 43\"", amount_cents: 179900, source: "balcao-qr", preferred_visit: "Hoje à tarde", created_at: at(-1, -5), occupation: "Motorista de aplicativo", monthly_income_cents: 340000 }),
  preApplication(3, { status: "opened", full_name: "Vanessa Prado Leite", cpf: cpfFrom("634785912"), phone: "(11) 96543-3456", product: "Sofá de canto 5 lugares", amount_cents: 219000, upload_session_id: uid(14, 2), source: "whatsapp", preferred_visit: "Qualquer dia depois das 18h", created_at: at(-2), handled_by: STAFF_ID, handled_at: at(-2, 1) }),
  preApplication(4, { status: "converted", full_name: customers[0].full_name, cpf: customers[0].cpf, phone: customers[0].phone, product: "Geladeira Frost Free", amount_cents: 189900, source: "instagram", created_at: at(0, -6), handled_by: PREVIEW_USER_ID, handled_at: at(0, -3) }),
  preApplication(5, { status: "discarded", full_name: "Eduardo Matos Reis", cpf: cpfFrom("745896123"), phone: "(11) 95432-4567", product: "Bicicleta aro 29", amount_cents: 149900, created_at: at(-9), handled_by: STAFF_ID, handled_at: at(-8) }),
  { ...preApplication(6, { status: "new", full_name: "Juliana Torres Melo", cpf: cpfFrom("856917234"), phone: "(11) 94321-5678", product: "Óculos de sol com grau", amount_cents: 89000, created_at: at(-1) }), store_id: OTHER_STORE_ID },
];
const uploadSessionFiles: Row[] = [
  [1, "identity", "image/jpeg"], [1, "address", "image/jpeg"], [1, "bank_statement_1", "application/pdf"], [1, "payslip", "application/pdf"],
  [3, "identity", "image/jpeg"], [3, "bank_statement_1", "application/pdf"],
].map(([form, slot, mime], index) => {
  const session = uid(14, form === 1 ? 1 : 2);
  return { id: uid(14, 100 + index), session_id: session, store_id: STORE_ID, slot, object_path: `${STORE_ID}/${session}/${slot}.${mime === "application/pdf" ? "pdf" : "jpg"}`, mime_type: mime, file_size_bytes: 380_000 + index * 21_000, created_at: plusMinutes(preApplications[(form as number) - 1].created_at, index + 1) };
});
const pageVisits: Row[] = Array.from({ length: 28 }, (_, index) => index + 1).flatMap((offset) => ["", "instagram", "whatsapp", "balcao-qr"].map((source, sourceIndex) => ({
  store_id: STORE_ID, day: day(-offset), source, visits: [3, 5, 2, 1][sourceIndex] + ((offset * 7 + sourceIndex * 3) % 4),
})));

const feeDueOn = (offset: number) => `${monthStart(offset).slice(0, 8)}10`;
const storeFees: Row[] = [
  { id: uid(18, 1), store_id: STORE_ID, kind: "setup", reference_month: monthStart(-3), amount_cents: 29900, due_on: day(-85), status: "paid", charge_id: "taxa-adesao-ficticia", pix_copy_paste: null, charge_expires_at: null, boleto_url: null, digitable_line: null, paid_at: at(-86), paid_method: "bank", note: null, created_at: at(-90) },
  ...[-2, -1, 0].map((offset, index) => ({
    id: uid(18, index + 2), store_id: STORE_ID, kind: "monthly", reference_month: monthStart(offset), amount_cents: 9990, due_on: feeDueOn(offset),
    status: offset < 0 ? "paid" : "open", charge_id: offset < 0 ? `mensalidade-ficticia-${index}` : null, pix_copy_paste: null, charge_expires_at: null,
    boleto_url: "https://exemplo.com.br/boleto-ficticio", digitable_line: "34191.79001 01043.510047 91020.150008 4 00000000009990",
    paid_at: offset < 0 ? new Date(`${feeDueOn(offset)}T13:00:00-03:00`).toISOString() : null, paid_method: offset < 0 ? "bank" : null, note: null,
    created_at: new Date(`${monthStart(offset)}T09:00:00-03:00`).toISOString(),
  })),
];

const boardPosts: Row[] = [
  [true, PREVIEW_USER_ID, -1, "Neste sábado a loja abre às 8h por causa da promoção de eletrodomésticos. Equipe completa, por favor."],
  [false, PREVIEW_USER_ID, -4, "Lembrete: marquem \"cliente aguardando\" quando o cliente estiver na loja. A análise sai mais rápido."],
  [false, STAFF_ID, -6, "Chegou reposição de geladeiras frost free e TVs 55\". Ofereçam o crediário para quem pediu orçamento na semana passada."],
  [false, STAFF_ID, -12, "Fotos de documento: usem a luz perto da vitrine. As do balcão saem com reflexo."],
].map(([pinned, author, offset, body], index) => ({ id: uid(19, index + 1), store_id: STORE_ID, body, pinned, created_by: author, created_at: at(offset as number, -2) }));

// Announcements for every store carry no store_id (the scope filter keeps rows without that column).
const announcement = (index: number, offset: number, title: string, body: string, storeId?: string): Row => ({
  id: uid(20, index), title, body, audience: storeId ? "store" : "all", segment: null, ...(storeId ? { store_id: storeId } : {}),
  created_by: PREVIEW_OPERATOR_ID, created_at: at(offset), visible_from: at(offset), notified_at: at(offset),
});
const announcements: Row[] = [
  announcement(1, -2, "Análise também aos sábados", "A partir deste mês, a equipe de análise da CredMaisPay atende aos sábados das 9h às 13h. Pedidos enviados fora desse horário entram na fila do próximo atendimento."),
  announcement(2, -9, "Materiais da Black Friday disponíveis", "Banner, cartaz e posts da campanha de Black Friday no carnê já estão em Materiais de divulgação. A legenda vem com o link da ficha online da sua loja."),
  announcement(3, -20, "Aceite do contrato no balcão", "Depois de concluir a venda, confirme o código do cliente e faça o aceite do contrato no balcão. O resumo da venda já mostra o passo a passo."),
  announcement(4, -110, "Boas-vindas à CredMaisPay", "Sua loja está pronta para vender no crediário. Comece pelo treinamento da equipe e divulgue o link da ficha online.", STORE_ID),
];
const announcementReads: Row[] = [2, 3, 4].map((index) => ({ announcement_id: uid(20, index), user_id: PREVIEW_USER_ID, store_id: STORE_ID, read_at: at(-1 - index) }));

const noteSeed: [number, string, string, number, number | null][] = [
  // application index of the customer, kind, text, created offset, reminder offset
  [0, "whatsapp", "Avisada que a análise sai hoje. Pediu retorno pelo WhatsApp.", 0, null],
  [0, "retorno", "Oferecer o jogo de panelas da promoção quando a geladeira for entregue.", 0, 3],
  [1, "nota", "Trabalha há 6 anos na mesma empresa. Holerite anexado.", -1, null],
  [2, "ligacao", "Liguei pedindo o extrato completo; vai enviar pelo celular hoje.", -1, null],
  [3, "retorno", "Volta amanhã para concluir a compra do sofá.", -2, 1],
  [4, "visita", "Veio buscar o notebook e tirou dúvidas sobre o app do cliente.", -75, null],
  [4, "nota", "Fez acordo da parcela atrasada com a CredMaisPay. Está em dia com o acordo.", -8, null],
  [5, "ligacao", "Liguei sobre a parcela em atraso; disse que paga na sexta.", -3, null],
  [5, "retorno", "Confirmar se a parcela foi paga.", -3, 2],
  [6, "nota", "Recusada por renda. Sugerir entrada maior numa nova solicitação.", -6, null],
  [11, "whatsapp", "Mandei o link do app; já instalou e viu o carnê.", -12, null],
  [12, "visita", "Comprou o celular para a filha. Pediu capinha de brinde.", -5, null],
  [13, "nota", "Entrega do guarda-roupa agendada; montagem incluída.", 0, null],
  [14, "nota", "Quitou todas as parcelas em dia. Convidar para uma nova compra.", -20, null],
  [15, "ligacao", "Agradeci pelos pagamentos em dia e falei da promoção de cama.", -9, null],
];
const customerNotes: Row[] = noteSeed.map(([appIndex, kind, body, offset, remind], index) => ({
  id: uid(21, index + 1), store_id: STORE_ID, customer_id: customerOf(appIndex).id, kind, body, remind_on: remind === null ? null : day(remind), done: false,
  created_by: index % 3 ? STAFF_ID : PREVIEW_USER_ID, created_at: at(offset, -1),
}));
const customerTags: Row[] = [
  [0, ["Cliente fiel", "Prefere WhatsApp"], true], [4, ["Indicou amigos"], false], [5, ["Lembrar vencimento"], false],
  [14, ["Quitou em dia", "Cliente fiel"], true], [15, ["Prefere ligação"], false],
].map(([appIndex, tags, favorite]) => ({ store_id: STORE_ID, customer_id: customerOf(appIndex as number).id, tags, favorite, updated_at: at(-5) }));
const referenceNames = ["Rosana Lima", "Sílvia Prado", "Paulo Rocha", "André Martins", "Cláudia Nunes", "Jorge Dias", "Marta Castro", "Renata Ramos", "Sérgio Araújo", "Lúcia Mendes", "Nelson Batista", "Jorge Campos", "Vera Paiva"];
const relations = ["familiar", "conjuge", "trabalho", "amigo", "vizinho"];
const customerReferences: Row[] = storeCustomers.flatMap((customer, index) => [0, 1].slice(0, index % 3 === 0 ? 2 : 1).map((second) => ({
  id: uid(22, index * 2 + second + 1), store_id: STORE_ID, customer_id: customer.id,
  name: second ? `${["Paulo", "Helena", "Fábio", "Teresa", "Rogério"][index % 5]} ${String(customer.full_name).split(" ").at(-1)}` : referenceNames[index % referenceNames.length],
  phone: `119${7100 + index * 13}${4000 + second * 11 + index}`, relation: relations[(index + second) % relations.length], created_by: PREVIEW_USER_ID,
  created_at: plusMinutes(customer.created_at, 30),
})));

const saleRows = soldIndexes.map((appIndex) => ({ appIndex, sale: saleOf(appIndex), customer: customerOf(appIndex) }));
const contractBody = (customer: Row, sale: Row) => `CONTRATO DE CREDIÁRIO (FICTÍCIO)\n\nCliente: ${customer.full_name}\nLoja: Loja Demonstração\nValor da compra: R$ ${((sale.sale_amount_cents as number) / 100).toFixed(2).replace(".", ",")}\nParcelas: ${sale.installment_count} de R$ ${((sale.installment_cents as number) / 100).toFixed(2).replace(".", ",")}\n\nA CredMaisPay é a credora e emite os boletos. A loja não recebe parcelas no caixa. Texto de demonstração, sem validade.`;
const saleContracts: Row[] = saleRows.map(({ appIndex, sale, customer }, index) => {
  const body = contractBody(customer, sale);
  const pending = appIndex === PENDING_CONTRACT_APP;
  return {
    id: uid(23, index + 1), store_id: STORE_ID, sale_id: sale.id, template_version: 3, body, body_sha256: createHash("sha256").update(body).digest("hex"),
    status: pending ? "pending" : "accepted", created_at: plusMinutes(sale.created_at, 2),
    accepted_at: pending ? null : plusMinutes(sale.created_at, 12), accepted_name: pending ? null : customer.full_name,
    accepted_ip: pending ? null : `203.0.113.${20 + index}`, accepted_user_agent: pending ? null : "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36",
  };
});
const saleSignatures: Row[] = saleRows.filter(({ appIndex }) => appIndex !== PENDING_CONTRACT_APP).map(({ sale, customer }, index) => ({
  sale_id: sale.id, store_id: STORE_ID, object_path: `${STORE_ID}/${sale.id}.png`, signer_name: customer.full_name, created_by: index % 2 ? STAFF_ID : PREVIEW_USER_ID, created_at: plusMinutes(sale.created_at, 13),
}));
const saleDeliveries: Row[] = saleRows.map(({ appIndex, sale }, index) => {
  const scheduled = appIndex === PENDING_CONTRACT_APP;
  const soldDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(String(sale.created_at)));
  return {
    sale_id: sale.id, store_id: STORE_ID, product_serial: `SN-EX-${String(48210 + index * 137)}`, delivered_on: scheduled ? null : soldDay, scheduled_on: scheduled ? day(2) : null,
    warranty_months: 12, checklist: scheduled ? { conferido: true } : { conferido: true, funcionando: true, manual: true, nota_fiscal: index % 3 !== 1 },
    notes: scheduled ? "Entrega com montagem; cliente pediu período da manhã." : "Produto retirado na loja pelo cliente.", updated_by: PREVIEW_USER_ID, updated_at: plusMinutes(sale.created_at, 30),
  };
});
const cancellationRequests: Row[] = [{
  id: uid(24, 1), store_id: STORE_ID, sale_id: saleOf(5).id, kind: "devolucao", reason: "Cliente relatou barulho na centrifugação e pediu a devolução.", status: "rejected",
  requested_by: STAFF_ID, created_at: at(-33), decided_by: PREVIEW_OPERATOR_ID, decided_at: at(-32), decision_note: "Produto na garantia: a loja trocou a peça e a venda foi mantida.",
}];
const portalLinks: Row[] = saleRows.map(({ sale }, index) => ({
  id: uid(25, index + 1), store_id: STORE_ID, sale_id: sale.id, created_by: PREVIEW_USER_ID, created_at: plusMinutes(sale.created_at, 40),
  expires_at: at(180), revoked_at: null, last_viewed_at: index === 4 ? null : at(-(index % 4), -3), view_count: index === 4 ? 0 : 3 + index * 2,
}));
const customerRatings: Row[] = [
  [4, 5, 5, "Atendimento ótimo, saí com o notebook no mesmo dia."], [5, 4, 4, "Gostei do crediário, mas a entrega demorou um dia."],
  [11, 5, 5, "Aprovação em poucos minutos!"], [14, 5, 5, "Já quitei tudo e quero comprar de novo."], [15, 4, 5, "Vendedor explicou tudo sobre o app."],
].map(([appIndex, storeStars, serviceStars, comment], index) => {
  const sale = saleOf(appIndex as number);
  return { id: uid(26, index + 1), cpf: customerOf(appIndex as number).cpf, sale_id: sale.id, store_id: STORE_ID, store_stars: storeStars, service_stars: serviceStars, comment, created_at: plusMinutes(sale.created_at, 60 * 24 * 3) };
});

const verificationRows: Row[] = [3, ...soldIndexes].flatMap((appIndex, index) => {
  const application = applications[appIndex];
  const sentAt = plusMinutes(sales.find((row) => row.application_id === application.id)?.created_at ?? at(applicationSeed[appIndex][7], 1), -10);
  const hint = `WhatsApp (11) •••••-${phoneDigits(customerOf(appIndex)).slice(-4)}`;
  const base = { application_id: application.id, store_id: STORE_ID, created_by: PREVIEW_USER_ID };
  const rows: Row[] = [{ ...base, id: uid(27, index * 2 + 1), channel: "whatsapp", destination_hint: hint, attempts: 1, created_at: sentAt, expires_at: plusMinutes(sentAt, 15), verified_at: plusMinutes(sentAt, 2) }];
  if (appIndex === PENDING_CONTRACT_APP) rows.push({ ...base, id: uid(27, index * 2 + 2), channel: "email", destination_hint: "cl•••••@exemplo.com.br", attempts: 0, created_at: plusMinutes(sentAt, -20), expires_at: plusMinutes(sentAt, -5), verified_at: null });
  return rows;
});
const documentReviews: Row[] = [{
  document_id: documents.find((row) => row.application_id === applications[2].id && row.document_type === "bank_statement")!.id,
  store_id: STORE_ID, application_id: applications[2].id, issue: "Extrato cortado: falta a página com o saldo final.", flagged_by: PREVIEW_OPERATOR_ID, flagged_at: at(-2, -1),
}];
const applicationRatings: Row[] = [[3, 5, "Análise rápida e clara."], [4, 5, null], [6, 3, "Faltou explicar melhor o motivo da recusa."], [11, 4, "Aprovou rápido."], [14, 5, null]]
  .map(([appIndex, rating, comment]) => ({ application_id: applications[appIndex as number].id, store_id: STORE_ID, rating, comment, created_by: PREVIEW_USER_ID, created_at: at(applicationSeed[appIndex as number][7], 2) }));

const chatSeed: [number, "store" | "operator", string][] = [
  [0, "store", "Cliente está na loja aguardando. Conseguem priorizar?"], [0, "operator", "Recebido! Já vamos abrir a análise."],
  [1, "store", "Cliente trabalha há 6 anos na mesma empresa, se ajudar."], [1, "operator", "Obrigado, estamos conferindo os extratos."],
  [2, "operator", "Precisamos do extrato completo do último mês: a página 2 veio cortada."], [2, "store", "Ela vai mandar pelo celular ainda hoje."],
  [3, "operator", "Aprovado nas condições propostas. Conclua a venda dentro da validade."], [3, "store", "Ótimo, ele volta amanhã para fechar."],
  [4, "store", "Venda concluída e contrato aceito no balcão."],
  [5, "store", "Cliente pediu para pagar a entrada no Pix agora."], [5, "operator", "Pode enviar o Pix pela tela da venda."],
  [6, "store", "Tem alguma condição com entrada maior?"], [6, "operator", "Com entrada a partir de 40% podemos reavaliar. Envie uma nova solicitação."],
  [11, "store", "Cliente já baixou o app."], [12, "operator", "Aprovado. Entrada confirmada."], [13, "store", "Entrega agendada para depois de amanhã."],
  [14, "store", "Venda concluída."], [15, "store", "Venda concluída, cliente com o carnê no app."],
];
const applicationMessages: Row[] = chatSeed.map(([appIndex, side, body], index) => ({
  id: uid(28, index + 1), application_id: applications[appIndex].id, store_id: STORE_ID, author_id: side === "store" ? PREVIEW_USER_ID : PREVIEW_OPERATOR_ID, author_side: side, body,
  created_at: plusMinutes(applications[appIndex].submitted_at, 4 + index % 2 * 9),
}));

const holidayList = [["01-01", "Confraternização Universal"], ["01-25", "Aniversário de São Paulo"], ["04-21", "Tiradentes"], ["05-01", "Dia do Trabalho"], ["07-09", "Revolução Constitucionalista"], ["09-07", "Independência do Brasil"], ["10-12", "Nossa Senhora Aparecida"], ["11-02", "Finados"], ["11-15", "Proclamação da República"], ["11-20", "Dia da Consciência Negra"], ["12-25", "Natal"]];
const holidays: Row[] = [0, 1].flatMap((plus) => holidayList.map(([monthDay, name]) => ({ day: `${Number(day(0).slice(0, 4)) + plus}-${monthDay}`, name })));

// Materials for every store: no store_id column (see announcements).
const materials: Row[] = [
  ["banner", "Banner de vitrine: crediário no carnê", "Banner horizontal para a vitrine ou a porta da loja.", "png", "image/png", "Compre no carnê com a CredMaisPay: aprovação rápida e parcelas que cabem no bolso.", null, null],
  ["cartaz", "Cartaz A4: compre sem cartão", "Cartaz para imprimir e colar no balcão.", "pdf", "application/pdf", null, null, null],
  ["post", "Post para Instagram: parcele sem cartão", "Imagem quadrada para o feed.", "png", "image/png", "Sem cartão de crédito? Sem problema! Faça sua ficha online e compre no carnê.", null, null],
  ["story", "Story: Black Friday no carnê", "Formato vertical para stories e status do WhatsApp.", "png", "image/png", "Black Friday no carnê: garanta o seu e pague em parcelas.", -2, 27],
  ["promocao", "Promoção de fim de ano", "Folheto com as condições de fim de ano.", "pdf", "application/pdf", "Fim de ano no crediário: escolha o presente e parcele no carnê.", -1, 58],
].map(([kind, title, description, extension, mime, caption, starts, ends], index) => ({
  id: uid(16, index + 1), title, description, kind, object_path: `materiais/${uid(16, index + 1)}.${extension}`, mime_type: mime, file_size_bytes: 820_000 + index * 95_000,
  audience: "all", segment: null, starts_on: starts === null ? null : day(starts as number), ends_on: ends === null ? null : day(ends as number), caption, active: true,
  created_by: PREVIEW_OPERATOR_ID, created_at: at(-3 - index * 4),
}));

// [name, price, entry, count, frequency, niche, category, stock, min stock, attributes, active, kind]
const products: Row[] = ([
  ["Geladeira Frost Free 410L", 189900, 20000, 10, "monthly", "eletro", "Geladeira", 4, 2, { voltagem: "220V", garantia_meses: "12", capacidade: "410 L", cor: "Inox", eficiencia: "A" }],
  ["Smart TV 55\" 4K", 249000, 0, 12, "monthly", "eletro", "TV", 1, 2, { voltagem: "Bivolt", garantia_meses: "12", tela_pol: 55, cor: "Preto" }],
  ["Smart TV 50\" 4K", 219900, 20000, 10, "monthly", "eletro", "TV", 0, 1, { voltagem: "Bivolt", garantia_meses: "12", tela_pol: 50, cor: "Preto" }],
  ["Celular 256 GB", 129900, 10000, 10, "monthly", "celulares", "Smartphone", 0, 2, { ram: "8 GB", estado: "Novo", garantia: "12 meses", rede: "5G" }],
  ["Sofá retrátil 3 lugares", 159900, 15000, 10, "monthly", "moveis", "Sofá", 0, 1, { material: "Suede", lugares: "3", montagem: "Montado", garantia: "6 meses" }],
  ["Máquina de lavar 12 kg", 75000, 5000, 10, "fortnightly", "eletro", "Máquina de lavar", 6, 2, { voltagem: "110V", capacidade: "12 kg", cor: "Branco" }],
  ["Micro-ondas 30L", 54900, 0, 5, "weekly", "eletro", "Micro-ondas", 9, 3, { voltagem: "220V", capacidade: "30 L", cor: "Branco" }],
  ["Fogão 5 bocas", 89900, 10000, 6, "monthly", "eletro", "Fogão", 3, 2, { voltagem: "Bivolt", cor: "Inox", garantia_meses: "12" }],
  ["Colchão casal de molas", 139900, 0, 8, "monthly", "colchoes", "Colchão", 0, 1, { tipo: "Molas ensacadas", firmeza: "Médio", pillow: "One side", garantia: "12 meses" }],
  ["Ventilador de coluna", 19900, 0, 3, "monthly", "eletro", "Ventilador e climatizador", 2, 1, { voltagem: "220V" }, false],
  ["Instalação de ar-condicionado", 35000, 0, 3, "monthly", "servicos", "Instalação", 0, 0, { duracao: "2 a 4 horas", modalidade: "No local do cliente", garantia: "90 dias" }, true, "service"],
] as [string, number, number, number, string, string, string, number, number, Row, boolean?, string?][]).map(([name, price, entry, count, frequency, niche, category, stock, min, attributes, active = true, kind = "product"], index) => ({
  id: uid(29, index + 1), store_id: STORE_ID, name, price_cents: price, entry_cents: entry, installment_count: count, payment_frequency: frequency, active,
  kind, niche, category, brand: kind === "service" ? null : ["Brastemp", "Samsung", "LG", "Motorola", "Bartira", "Electrolux", "Philco", "Consul", "Ortobom", "Mondial", null][index],
  sku: kind === "service" ? null : `SKU-${String(index + 1).padStart(4, "0")}`, barcode: null, description: null, cost_cents: Math.round(price * 0.62), unit: "un",
  attributes, track_stock: kind === "product", stock_qty: stock, min_stock: min, photo_paths: [],
  created_by: PREVIEW_USER_ID, created_at: at(-100 + index), updated_at: at(-30 + index),
}));
// Variants: the phone by storage and color, the mattress by size (stock lives in each variant).
const productVariants: Row[] = [
  [4, { armazenamento: "256 GB", cor: "Preto" }, 3, null], [4, { armazenamento: "256 GB", cor: "Azul" }, 1, null], [4, { armazenamento: "512 GB", cor: "Preto" }, 0, 159900],
  [9, { tamanho: "Casal" }, 2, null], [9, { tamanho: "Queen" }, 1, 169900], [9, { tamanho: "King" }, 0, 199900],
].map(([product, attributes, stock, price], index) => ({
  id: uid(34, index + 1), store_id: STORE_ID, product_id: uid(29, product as number), attributes, sku: null, stock_qty: stock, price_cents: price, active: true, created_at: at(-90 + index),
}));
const stockMovements: Row[] = [
  [1, null, 6, "entrada", "Nota fiscal 4512 do fornecedor", -40], [1, null, -1, "venda", null, -20], [1, null, -1, "venda", null, -8],
  [4, 1, 4, "entrada", "Reposição", -30], [4, 1, -1, "venda", null, -6], [4, 2, 1, "entrada", null, -30],
  [9, 4, 3, "entrada", null, -25], [9, 4, -1, "perda", "Avaria no transporte", -12], [7, null, 10, "entrada", null, -15], [7, null, -1, "ajuste", "Contagem do mês", -2],
].map(([product, variant, delta, reason, note, days], index) => ({
  id: uid(35, index + 1), store_id: STORE_ID, product_id: uid(29, product as number), variant_id: variant ? uid(34, variant as number) : null,
  delta, reason, note, sale_id: null, created_by: PREVIEW_USER_ID, created_at: at(days as number),
}));

const ticket = (index: number, values: Row, messages: [boolean, number, string][]) => ({ ticket: <Row>{ id: uid(30, index), store_id: STORE_ID, application_id: null, opened_by_operator: false, created_by: PREVIEW_USER_ID, closed_at: null, category: ["documentos", "antecipacao", "antecipacao", "acesso"][index - 1] ?? "outro", priority: "normal", assignee_id: null, requested_reply_at: null, ...values }, messages });
const ticketSeed = [
  ticket(1, { application_id: applications[2].id, subject: "Dúvida sobre o extrato pedido", status: "answered", created_at: at(-1, -4), last_message_at: at(-1, -3) },
    [[false, 0, "A cliente só tem o extrato do app do banco. Serve o PDF exportado?"], [true, 50, "Serve, sim. O PDF do app do banco vale, desde que mostre nome, período e saldo."]]),
  ticket(2, { subject: "Repasse da primeira parcela em revisão", status: "open", category: "repasse", priority: "alta", created_at: at(-2, -2), last_message_at: at(-2, -2) },
    [[false, 0, "O repasse da parcela 1 da venda da Patrícia aparece em revisão. Precisa de algo da loja?"]]),
  ticket(3, { subject: "Confirme a chave Pix de repasse", status: "answered", opened_by_operator: true, created_by: PREVIEW_OPERATOR_ID, created_at: at(-4), last_message_at: at(-4) },
    [[true, 0, "Atualizamos o cadastro de repasse. Confira se a chave @lojaexemplo está correta no perfil da loja."]]),
  ticket(4, { subject: "Trocar o e-mail do responsável", status: "closed", created_at: at(-25), last_message_at: at(-24), closed_at: at(-24) },
    [[false, 0, "Precisamos trocar o e-mail de acesso do responsável da loja."], [true, 90, "Feito. O novo e-mail já pode entrar com o link enviado."]]),
];
const supportTickets: Row[] = ticketSeed.map((item) => item.ticket);
const supportMessages: Row[] = ticketSeed.flatMap(({ ticket: row, messages }, ticketIndex) => messages.map(([fromOperator, minutes, body], index) => ({
  id: uid(31, ticketIndex * 10 + index + 1), ticket_id: row.id, store_id: STORE_ID, author_id: fromOperator ? PREVIEW_OPERATOR_ID : PREVIEW_USER_ID, from_operator: fromOperator, body, created_at: plusMinutes(row.created_at, minutes),
})));

const notificationSeed: [number, string, boolean][] = [[3, "application.approved", false], [2, "application.needs_information", false], [12, "application.approved", true], [6, "application.rejected", true], [11, "application.approved", true]];
const userNotifications: Row[] = notificationSeed.map(([appIndex, event, read], index) => {
  const decision = decisions.find((row) => row.application_id === applications[appIndex].id)!;
  return { id: uid(32, index + 1), user_id: PREVIEW_USER_ID, store_id: STORE_ID, application_id: applications[appIndex].id, event_type: event, href: `/loja/solicitacoes/${applications[appIndex].id}`, details: { protocol: applications[appIndex].protocol }, read_at: read ? plusMinutes(decision.created_at, 30) : null, created_at: decision.created_at };
});

export const PREVIEW_TABLES: Record<string, Row[]> = {
  stores: [{
    id: STORE_ID, name: "Loja Demonstração", legal_name: "Demonstração Comércio Ltda.", cnpj: "11.222.333/0001-81",
    phone: "(11) 3333-4444", email: "contato@lojaexemplo.com.br", postal_code: "01310-100", address_line: "Rua das Flores",
    address_number: "250", address_complement: "Loja 3", neighborhood: "Centro", city: "São Paulo", state: "SP", logo_path: null, active: true,
    slug: "demonstracao", created_at: at(-120), payout_method: "transfer", payout_destination: "@lojaexemplo", payout_pix_key_type: null,
    billing_start_on: day(-90), staff_sees_own_only: false,
  }, {
    id: OTHER_STORE_ID, name: "Ótica Visão Norte", legal_name: null, cnpj: null, phone: null, email: null, postal_code: null, address_line: null,
    address_number: null, address_complement: null, neighborhood: null, city: "Guarulhos", state: "SP", logo_path: null, active: true,
    slug: "otica-visao-norte", created_at: at(-45), payout_method: null, payout_destination: null, payout_pix_key_type: null,
  }, {
    id: SUSPENDED_STORE_ID, name: "Móveis Bairro Sul", legal_name: null, cnpj: null, phone: null, email: null, postal_code: null,
    address_line: null, address_number: null, address_complement: null, neighborhood: null, city: "Santo André", state: "SP", logo_path: null, active: false,
    slug: "moveis-bairro-sul", created_at: at(-200), payout_method: null, payout_destination: null, payout_pix_key_type: null,
  }, ...[
    ["matriz", "Rua Exemplo", "10"],
    ["centro", "Rua das Acácias", "24"],
    ["norte", "Avenida do Horizonte", "680"],
    ["shopping", "Avenida das Palmeiras", "35"],
  ].map(([site, address_line, address_number], index) => ({
    id: uid(71, index + 1), name: "Ótica Modelo", slug: `otica-modelo-${site}`, segment: "otica",
    active: true, created_at: at(-15), city: "São Paulo", state: "SP", address_line, address_number,
    parent_store_id: index === 0 ? null : uid(71, 1),
    payout_method: "pix", payout_destination: "repasse@example.invalid", payout_pix_key_type: "EMAIL",
  }))],
  user_memberships: [
    { user_id: PREVIEW_USER_ID, store_id: STORE_ID, role: "store_admin", active: true, created_at: at(-119) },
    { user_id: STAFF_ID, store_id: STORE_ID, role: "store_staff", active: true, created_at: at(-90), staff_profile: "vendedor" },
    { user_id: uid(9, 4), store_id: STORE_ID, role: "store_staff", active: false, created_at: at(-60), staff_profile: "vendedor" },
    { user_id: uid(9, 5), store_id: OTHER_STORE_ID, role: "store_admin", active: true, created_at: at(-44) },
    { user_id: uid(9, 6), store_id: SUSPENDED_STORE_ID, role: "store_admin", active: false, created_at: at(-199) },
    { user_id: PREVIEW_OPERATOR_ID, store_id: null, role: "operator", operator_role: "admin", active: true, created_at: at(-300) },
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
  user_notifications: userNotifications,
  operator_tasks: [
    { id: uid(60, 1), title: "Ligar para combinar o retorno do cliente", due_at: at(-1), application_id: applications[0].id, sale_id: null, created_by: PREVIEW_OPERATOR_ID, done_at: null, notified_at: at(-1) },
    { id: uid(60, 2), title: "Conferir os documentos e acompanhar a solicitação antes de retornar para a loja sobre as informações que ainda precisam ser enviadas", due_at: at(1), application_id: applications[1].id, sale_id: null, created_by: PREVIEW_OPERATOR_ID, done_at: null, notified_at: null },
    { id: uid(60, 3), title: "Revisar os acompanhamentos da semana", due_at: at(2), application_id: null, sale_id: null, created_by: PREVIEW_OPERATOR_ID, done_at: null, notified_at: null },
    { id: uid(60, 4), title: "Confirmar o recebimento dos documentos", due_at: at(-2), application_id: applications[2].id, sale_id: null, created_by: PREVIEW_OPERATOR_ID, done_at: at(-1), notified_at: at(-2) },
  ],
  platform_settings: [{
    singleton: true, max_installments: 12, max_installments_by_segment: { otica: 6 }, lgpd_retention_years: 5, default_addon_rate_bps: 1299, default_weekly_rate_bps: 999, default_fortnightly_rate_bps: 899, hours_start: 9, hours_end: 18, hours_days: [1, 2, 3, 4, 5],
    response_target_minutes: 30, queue_paused_until: null, queue_pause_message: null, commission_rate_bps: 500, late_fee_bps: 200, late_interest_monthly_bps: 100,
    monthly_fee_cents: 9990, setup_fee_cents: 29900, trial_days: 30, setup_block_days: 7, support_phone: "(11) 99876-5432", support_email: "suporte@exemplo.com.br", updated_at: at(-10),
    bureau_markup_bps: 5000, bureau_store_enabled: true, bureau_default_items: ["cpf_receita"], bureau_quick_items: ["cpf_receita", "credcadastral"], bureau_full_items: ["analise_credito_completa"],
  }],
  bureau_items: [
    { code: "cpf_receita", name: "Receita Federal", price_cents: 100, documents: ["cpf"], requires_cep: false, active: true, updated_at: at(-1) },
    { code: "credcadastral", name: "Score cadastral", price_cents: 300, documents: ["cpf"], requires_cep: false, active: true, updated_at: at(-1) },
    { code: "renda_presumida", name: "Renda presumida", price_cents: 180, documents: ["cpf"], requires_cep: true, active: true, updated_at: at(-1) },
    { code: "risco_cnpj", name: "Risco da empresa", price_cents: 500, documents: ["cnpj"], requires_cep: false, active: true, updated_at: at(-1) },
    { code: "analise_credito_completa", name: "Análise completa CPF", price_cents: 6000, documents: ["cpf"], requires_cep: false, active: true, updated_at: at(-1) },
    { code: "analise_credito_empresa", name: "Análise completa CNPJ", price_cents: 1400, documents: ["cnpj"], requires_cep: false, active: true, updated_at: at(-1) },
  ],
  store_credit_balances: [{ store_id: STORE_ID, balance_cents: 6000, low_balance_cents: 3000, updated_at: at(-1) }],
  bureau_consultations: [
    { id: uid(36, 1), store_id: STORE_ID, source: "store", document: "11144477735", document_type: "cpf", items: ["credcadastral"], status: "concluido", charged_cents: 450, refunded_cents: 0, created_at: at(-3), finished_at: at(-3, 0.02), results: [], sandbox: true, provider_id: null },
    { id: uid(36, 2), store_id: STORE_ID, source: "store", document: "11144477735", document_type: "cpf", items: ["cpf_receita"], status: "erro", charged_cents: 150, refunded_cents: 150, created_at: at(-2), finished_at: at(-2, 0.02), results: null, sandbox: true, provider_id: null },
    { id: uid(36, 3), store_id: STORE_ID, source: "store", document: "11222333000181", document_type: "cnpj", items: ["risco_cnpj"], status: "processando", charged_cents: 750, refunded_cents: 0, created_at: at(-1), finished_at: null, results: null, sandbox: true, provider_id: null },
  ],
  store_credit_ledger: [
    { id: uid(37, 1), store_id: STORE_ID, kind: "topup", amount_cents: 7200, balance_after_cents: 7200, reason: "Recarga fictícia", created_at: at(-10) },
    { id: uid(37, 2), store_id: STORE_ID, kind: "consulta", amount_cents: -450, balance_after_cents: 6750, reason: "Consulta fictícia", created_at: at(-3) },
    { id: uid(37, 3), store_id: STORE_ID, kind: "consulta", amount_cents: -150, balance_after_cents: 6600, reason: "Consulta fictícia", created_at: at(-2) },
    { id: uid(37, 4), store_id: STORE_ID, kind: "estorno", amount_cents: 150, balance_after_cents: 6750, reason: "Estorno fictício", created_at: at(-2, 0.02) },
    { id: uid(37, 5), store_id: STORE_ID, kind: "consulta", amount_cents: -750, balance_after_cents: 6000, reason: "Consulta fictícia", created_at: at(-1) },
  ],
  store_credit_topups: [
    { id: uid(38, 1), store_id: STORE_ID, amount_cents: 7200, status: "paid", charge_id: null, pix_copy_paste: null, charge_expires_at: null, created_at: at(-10), paid_at: at(-10, 0.2) },
    { id: uid(38, 2), store_id: STORE_ID, amount_cents: 10000, status: "open", charge_id: null, pix_copy_paste: null, charge_expires_at: null, created_at: at(-1), paid_at: null },
    { id: uid(38, 3), store_id: STORE_ID, amount_cents: 5000, status: "open", charge_id: "exemplo-expirado", pix_copy_paste: "PIX_EXEMPLO_EXPIRADO_SEM_VALOR", charge_expires_at: at(-3), created_at: at(-4), paid_at: null },
  ],
  store_products: products,
  product_variants: productVariants,
  stock_movements: stockMovements,
  pre_applications: preApplications,
  upload_session_files: uploadSessionFiles,
  store_page_visits: pageVisits,
  store_fees: storeFees,
  store_board_posts: boardPosts,
  store_announcements: announcements,
  store_announcement_reads: announcementReads,
  store_training: [
    { user_id: PREVIEW_USER_ID, store_id: STORE_ID, module: "ficha", score: 100, completed_at: at(-100) },
    { user_id: PREVIEW_USER_ID, store_id: STORE_ID, module: "venda", score: 80, completed_at: at(-99) },
    { user_id: STAFF_ID, store_id: STORE_ID, module: "ficha", score: 90, completed_at: at(-88) },
  ],
  store_nps: [{ id: uid(33, 1), store_id: STORE_ID, user_id: PREVIEW_USER_ID, score: 9, comment: "Análise rápida ajuda muito no balcão.", created_at: at(-30) }],
  staff_terms: [
    { user_id: PREVIEW_USER_ID, store_id: STORE_ID, version: 1, accepted_at: at(-119) },
    { user_id: STAFF_ID, store_id: STORE_ID, version: 1, accepted_at: at(-89) },
  ],
  store_customer_tags: customerTags,
  store_customer_notes: customerNotes,
  customer_references: customerReferences,
  sale_signatures: saleSignatures,
  sale_deliveries: saleDeliveries,
  sale_contracts: saleContracts,
  sale_cancellation_requests: cancellationRequests,
  marketing_materials: materials,
  holidays,
  document_reviews: documentReviews,
  customer_verifications: verificationRows,
  customer_ratings: customerRatings,
  customer_portal_links: portalLinks,
  application_ratings: applicationRatings,
  application_messages: applicationMessages,
  agreements,
  agreement_installments: agreementInstallments,
  support_tickets: supportTickets,
  support_messages: supportMessages,
  // Store signups waiting for the operator, plus recent decisions and one open link.
  store_signup_requests: [
    { id: uid(40, 1), status: "pending", origin: "site", submitted_at: at(-1), reviewed_at: null, reason: null, store_id: null, parent_request_id: null, data: { name: "Casa & Conforto", slug: "casa-conforto", person_type: "pj", cnpj: "11.222.333/0001-81", legal_name: "Casa e Conforto Comércio de Móveis LTDA", segment: "moveis", state_registration: "", opening_date: "2019-03-12", monthly_revenue_cents: 8500000, responsible_name: "Renata Lima Duarte", responsible_cpf: "529.982.247-25", responsible_phone: "(11) 98765-4321", responsible_email: "renata@casaconforto.exemplo", phone: "(11) 3333-4444", whatsapp: "11987654321", email: "contato@casaconforto.exemplo", website: "@casaconforto", postal_code: "01001-000", address_line: "Praça da Sé", address_number: "100", address_complement: "Loja 2", neighborhood: "Sé", city: "São Paulo", state: "SP", cnpj_card_object_path: "preview/cartao.pdf" } },
    { id: uid(40, 2), status: "pending", origin: "link", submitted_at: at(-3), reviewed_at: null, reason: null, store_id: null, parent_request_id: null, data: { name: "Ótica do Bairro", slug: "otica-do-bairro", person_type: "pf", owner_cpf: "111.444.777-35", legal_name: "Marcos Vieira Alves", segment: "otica", responsible_name: "Marcos Vieira Alves", responsible_phone: "(21) 99876-5432", responsible_email: "marcos@oticadobairro.exemplo", phone: "(21) 2222-3333", email: "otica@oticadobairro.exemplo", postal_code: "20040-002", address_line: "Rua da Assembleia", address_number: "10", neighborhood: "Centro", city: "Rio de Janeiro", state: "RJ" } },
    { id: uid(40, 3), status: "approved", origin: "link", submitted_at: at(-40), reviewed_at: at(-38), reason: null, store_id: STORE_ID, parent_request_id: null, data: { name: "Loja Demonstração", person_type: "pj", cnpj: "45.723.174/0001-10", legal_name: "Loja Demonstração LTDA", segment: "moveis", responsible_name: "Paula Ribeiro", responsible_email: "paula@lojaexemplo.com.br" } },
    { id: uid(40, 4), status: "needs_correction", origin: "site", submitted_at: at(-6), reviewed_at: at(-5), reason: "Cartão CNPJ ilegível; envie uma foto nítida.", store_id: null, parent_request_id: null, data: { name: "Bike Point", person_type: "pj", cnpj: "60.701.190/0001-04", legal_name: "Bike Point Bicicletas ME", segment: "outro", segment_other: "Bicicletas", responsible_name: "Caio Mendes", responsible_email: "caio@bikepoint.exemplo" } },
  ],
  store_signup_invites: [{ id: uid(41, 1), label: "Visita feira de Guarulhos", created_at: at(-2), expires_at: at(12), used_at: null, revoked_at: null }],
  admin_management_history: [],
};
