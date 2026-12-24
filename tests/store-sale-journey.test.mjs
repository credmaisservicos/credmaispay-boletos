import assert from "node:assert/strict";
import test from "node:test";
import { storeApplicationStep, storeSaleLinkGuidance, storeSaleStep } from "../src/lib/workflow/store-sale.ts";
import { applicationListHref, applicationListQuery, applicationReturnParam, fichasListHref, fichasListQuery, fichasReturnParam } from "../src/lib/store/application-list-return.ts";
import { installmentDisplay, PAYOUT_STATUS } from "../src/lib/ui/labels.ts";

const activeSale = { status: "active", entry_cents: 0, entry_status: "not_required", entry_charge_method: null };
const detailHref = "/loja/solicitacoes/id?voltar=filtro%3Dacao";
const saleHref = "/loja/solicitacoes/id/venda?voltar=filtro%3Dacao";
const input = {
  detailHref, saleHref, approved: false, sale: activeSale, contractStatus: "accepted",
  contractUnavailable: false, canAccept: true, canComplete: true, canEditDelivery: true, delivery: null, deliveryUnavailable: false,
};

test("cada situação anterior à venda identifica quem precisa agir", () => {
  const resumeHref = "/loja/solicitacoes/nova?retomar=id";
  const context = { detailHref, resumeHref, approvalUntil: "2026-11-24" };
  for (const [status, owner] of [["draft", "Loja"], ["submitted", "CredCompras"], ["in_review", "CredCompras"], ["needs_information", "Loja"], ["approved", "Loja"], ["rejected", null], ["cancelled", null], ["sale_completed", "CredCompras"]]) {
    const step = storeApplicationStep({ ...context, status });
    assert.equal(step.owner, owner, status);
  }
  assert.equal(storeApplicationStep({ ...context, status: "draft" }).action.href, resumeHref);
  assert.equal(storeApplicationStep({ detailHref, status: "draft" }).action, undefined);
  assert.equal(storeApplicationStep({ ...context, status: "needs_information" }).action.href, `${detailHref}#pendencia`);
  assert.equal(storeApplicationStep({ ...context, status: "draft", discarded: true }).action, undefined);
});

test("a loja entra pela confirmação da venda somente enquanto a aprovação é válida", () => {
  assert.equal(storeSaleStep({ ...input, sale: null, approved: false }), null);
  assert.equal(storeSaleStep({ ...input, sale: null, approved: true })?.action?.href, `${saleHref}#confirmar-venda`);
  assert.equal(storeSaleStep({ ...input, sale: null, approved: true, canComplete: false })?.action, undefined);
  assert.equal(storeSaleStep({ ...input, sale: null, approved: true, approvalUntil: "2026-11-27" })?.deadline, "2026-11-27");
});

test("o contrato pendente aponta para o link e o aceite, mesmo se houver entrada", () => {
  const sale = { ...activeSale, entry_cents: 10000, entry_status: "pending" };
  assert.deepEqual(storeSaleStep({ ...input, sale, contractStatus: "pending" })?.action, { label: "Acompanhar aceite", href: `${saleHref}#contrato` });
  assert.equal(storeSaleStep({ ...input, sale, contractStatus: "pending", canAccept: false })?.action, undefined);
  assert.equal(storeSaleStep({ ...input, sale, contractStatus: "pending", canComplete: false })?.action?.label, "Acompanhar aceite");
  assert.equal(storeSaleStep({ ...input, sale, contractUnavailable: true })?.title, "Status do contrato indisponível");
  const restricted = storeSaleStep({ ...input, sale, contractStatus: "pending", contractRestricted: true });
  assert.equal(restricted?.title, "Contrato com acesso restrito");
  assert.equal(restricted?.action, undefined);
});

test("link criado, tentativa, consulta indisponível e aceite são situações distintas", () => {
  const guidance = (active, attempted, unavailable = false) => storeSaleLinkGuidance({ active, attempted, unavailable });
  assert.match(guidance(true, true), /não confirma a entrega.*antes de reenviar/);
  assert.match(guidance(true, false), /link ativo sem tentativa/);
  assert.match(guidance(false, true), /tentativa.*não há link ativo/);
  assert.match(guidance(false, false), /Gere o QR/);
  assert.match(guidance(false, false, true), /Atualize a página/);
  assert.match(guidance(true, true, true), /Atualize a página/);
  assert.doesNotMatch(storeSaleStep({ ...input, contractStatus: "pending" }).description, /envie|entregue|enviado/i);
  assert.notEqual(storeSaleStep(input).action?.label, "Acompanhar aceite");
});

test("entrada recebida na loja vai para o envio e venda cancelada não oferece ação", () => {
  const sale = { ...activeSale, entry_cents: 10000, entry_status: "pending", entry_charge_method: "store_pix" };
  const step = storeSaleStep({ ...input, sale });
  assert.equal(step?.title, "Envio da entrada pendente");
  assert.equal(step?.action?.href, `${saleHref}#pagamento-entrada`);
  assert.equal(storeSaleStep({ ...input, sale: { ...sale, status: "cancelled" } })?.owner, null);
});

test("depois da entrega a antecipação aponta para o valor e o responsável atual", () => {
  const delivery = { scheduled_on: null, delivered_on: "2026-11-23" };
  const pending = storeSaleStep({ ...input, delivery, advance: { status: "pending" } });
  assert.equal(pending.action.href, `${detailHref}#antecipacao`);
  assert.equal(pending.owner, "CredCompras");
  assert.equal(storeSaleStep({ ...input, delivery, advance: { status: "awaiting_approval", missingAccount: true } }).owner, "Loja");
  const approvedWithoutAccount = storeSaleStep({ ...input, delivery, advance: { status: "pending", missingAccount: true } });
  assert.equal(approvedWithoutAccount.owner, "Loja");
  assert.match(approvedWithoutAccount.description, /falta a conta de recebimento/);
  assert.doesNotMatch(approvedWithoutAccount.description, /24 horas|Pix.*caminho/);
  assert.equal(storeSaleStep({ ...input, delivery, advance: { status: "completed" } }).owner, null);
  assert.equal(storeSaleStep({ ...input, advance: { status: "pending" } }).action.href, `${detailHref}#entrega`);
});

test("os estados distinguem boleto por emitir, emitido, enviado e vencido", () => {
  const today = "2026-11-27";
  const due = "2026-12-27";
  assert.equal(installmentDisplay("scheduled", due, today).label, "Aguardando emissão do boleto");
  assert.equal(installmentDisplay("issued", due, today).label, "Boleto emitido");
  assert.equal(installmentDisplay("sent", due, today).label, "Boleto enviado ao cliente");
  assert.equal(installmentDisplay("sent", "2026-10-27", today).label, "Vencida");
  assert.equal(PAYOUT_STATUS.pending.label, "Aguardando envio");
});

test("entrega agendada e registrada levam ao destino correspondente", () => {
  assert.equal(storeSaleStep({ ...input, delivery: { scheduled_on: "2026-11-24", delivered_on: null } })?.action?.href, `${detailHref}#entrega`);
  assert.equal(storeSaleStep({ ...input, delivery: { scheduled_on: "2026-11-24", delivered_on: null } })?.deadline, "2026-11-24");
  assert.equal(storeSaleStep({ ...input, canEditDelivery: false })?.action, undefined);
  assert.equal(storeSaleStep({ ...input, delivery: { scheduled_on: null, delivered_on: "2026-11-23" } })?.action?.href, `${saleHref}#carne`);
});

test("o retorno preserva busca e filtros permitidos em uma rota fixa", () => {
  const query = applicationListQuery("filtro=acao&q=Jo%C3%A3o&de=2026-11-01&pagina=2&ver=331&next=//example.com");
  assert.equal(applicationListHref(query), "/loja/solicitacoes?q=Jo%C3%A3o&filtro=acao&de=2026-11-01&pagina=2");
  assert.equal(new URLSearchParams(applicationReturnParam(query)).get("voltar"), query);
  assert.equal(applicationListHref(applicationListQuery("//example.com")), "/loja/solicitacoes");
});

test("o retorno às fichas mantém os filtros válidos e usa a busca protegida da lista", () => {
  const ref = "A".repeat(64);
  const query = fichasListQuery("filtro=atendimento&q=12345678901&de=2026-02-30&pagina=2&next=//example.test", (path, filters) => {
    assert.equal(path, "/loja/fichas");
    assert.equal(filters.get("q"), "12345678901");
    filters.delete("q");
    filters.set("ref", ref);
    return filters.toString();
  });
  assert.equal(fichasListHref(query, "restaurada"), `/loja/fichas?filtro=atendimento&pagina=2&ref=${ref}&restaurada=1`);
  assert.equal(new URLSearchParams(fichasReturnParam(query)).get("voltarFichas"), query);
  assert.equal(fichasListQuery("//example.test?filtro=atendimento", () => null), "");
});
