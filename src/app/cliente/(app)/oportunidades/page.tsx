import { commercialParams,commercialRange, commercialSearch, commercialDate, type CommercialPage } from "@/lib/commercial-reporting";
import { CommercialFilters, CommercialPagination } from "@/components/commercial-reporting-filters";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { customerRpc, customerToken, requireCustomerOverview } from "@/lib/customer/session";
import { cancelCustomerInterest, saveCustomerInterest } from "@/app/actions/store-modules";
import { PendingSubmit } from "@/components/pending-submit";
import { StoreModuleTerms } from "@/components/store-modules-forms";
import { INTEREST_STAGES, validateStoreTerms, type StoreInterest } from "@/lib/store-modules";
import { formatCents, formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import { parseMoneyCents } from "@/lib/ui/money";

import { BackToAccount } from "../back-to-account";
import { customerDemoActive } from "@/lib/customer/demo";

type Partner = { id: string; name: string; city: string | null; state: string | null; max_installments: number };
export default async function CustomerInterestsPage({ searchParams }: { searchParams: Promise<Record<string,string|undefined>> }) {
  const overview = await requireCustomerOverview(), token = await customerToken();
  const demo = !token && await customerDemoActive();
  const query = await searchParams;
  const params=commercialParams(query),range=commercialRange(params.pagina);
  const [stores, interestPage] = await Promise.all([
    token ? customerRpc<Partner[]>("customer_interest_stores", { p_token: token }) : Promise.resolve(null),
    token ? customerRpc<CommercialPage<StoreInterest>>("customer_interests_page", { p_token: token,p_page:range.page,p_query:commercialSearch(params.q),p_stage:params.filtro??"",p_from:commercialDate(params.de),p_until:commercialDate(params.ate) }) : Promise.resolve(null),
  ]);
  const interests=interestPage?.items??null;
  const simulation = { amountCents: parseMoneyCents(params.valor ?? ""), entryCents: parseMoneyCents(params.entrada ?? ""), count: Number(params.parcelas), frequency: params.frequencia ?? "", today: todayInBrazil() };
  const initial = validateStoreTerms(simulation) === null ? { amount_cents: simulation.amountCents, entry_cents: simulation.entryCents, installment_count: simulation.count, payment_frequency: simulation.frequency } : undefined;
  return <><BackToAccount history={query.voltar_historico} /><div className="capp-page-heading"><h1 className="capp-title">Minha próxima compra</h1><p>Salve o que deseja comprar e envie seu interesse a uma loja parceira. A loja combina os próximos passos com você.</p></div>
    {params.salvo && <p className="capp-toast is-good" role="status">Interesse atualizado. Acompanhe em Meus interesses. A loja poderá falar com você para combinar os próximos passos.</p>}
    {params.erro && <p className="capp-toast is-bad" role="alert">Não foi possível salvar. Confira os valores, o contato e o limite de parcelas da loja e tente novamente.</p>}
    {(stores === null || interests === null) && <p className={demo ? "capp-toast" : "capp-toast is-bad"} role={demo ? "status" : "alert"}>{demo ? <>A demonstração não salva interesses nem consulta lojas parceiras. <Link className="action-control" href="/cliente/simular">Simular uma compra</Link></> : "Não foi possível carregar suas intenções ou lojas parceiras. Tente novamente."}</p>}
    {stores !== null && interests !== null && <section className="capp-card"><h2>O que você quer comprar?</h2>{!stores.length ? <p className="capp-muted">Nenhuma loja parceira disponível agora.</p> : <form action={saveCustomerInterest} className="capp-form">
      <input type="hidden" name="request_key" value={randomUUID()} />
      <label>Loja parceira<select name="store_id" required defaultValue=""><option value="">Selecione uma loja</option>{stores.map(store => <option key={store.id} value={store.id}>{store.name} · {[store.city, store.state].filter(Boolean).join(" / ")} · até {store.max_installments} parcelas</option>)}</select></label>
      {initial && <p className="capp-muted">Condições trazidas da simulação: compra de <span className="sensitive-value">{formatCents(initial.amount_cents)}</span>, entrada de <span className="sensitive-value">{formatCents(initial.entry_cents)}</span> e {initial.installment_count} parcelas {initial.payment_frequency === "weekly" ? "semanais" : initial.payment_frequency === "fortnightly" ? "quinzenais" : "mensais"}. Confira os valores e o limite da loja antes de enviar.</p>}
      <StoreModuleTerms value={initial} />
      <label>Seu nome para contato<input name="contact_name" autoComplete="name" minLength={2} maxLength={180} required defaultValue={overview.name} /></label>
      <label>Telefone para contato<input name="contact_phone" type="tel" autoComplete="tel-national" inputMode="tel" minLength={10} maxLength={18} required placeholder="(11) 99999-9999" /></label>
      <label><input name="contact_consent" type="checkbox" value="yes" required /> Autorizo enviar meu nome, telefone e esta intenção à loja escolhida para conversar sobre a compra.</label>
      <p className="capp-muted">Os valores são condições desejadas. Isto não é limite, aprovação ou contrato. Nenhuma cobrança é criada. O número de parcelas respeita o limite informado da loja.</p>
      <p className="capp-muted">Você pode enviar até 20 novas intenções em 24 horas.</p>
      <PendingSubmit className="capp-button" pendingLabel="Salvando…">Enviar interesse à loja</PendingSubmit>
    </form>}</section>}
    <section className="capp-section"><div className="capp-section-head"><h2>Meus interesses</h2></div>{interestPage && <p className="capp-muted">{interestPage.total} interesses no filtro.</p>}{interests?.length === 0 && <div className="capp-empty"><strong>Nenhum interesse salvo</strong><small>Quando escolher sua próxima compra, acompanhe a conversa com a loja aqui.</small><Link href="/cliente/lojas" className="capp-button is-secondary">Ver lojas parceiras</Link></div>}
      <details className="capp-details" open={Object.values(params).some(Boolean)}><summary>Filtrar interesses</summary><CommercialFilters params={params} customer stages={INTEREST_STAGES}/></details>{interests?.map(item => <article className="capp-card" key={item.id}><div className="capp-installment-head"><strong>{item.description}</strong><span className="capp-pill is-info">{INTEREST_STAGES[item.stage] ?? "Em acompanhamento"}</span></div><p>{item.store_name}</p><p>{formatCents(Number(item.amount_cents))} · entrada desejada {formatCents(Number(item.entry_cents))} · {item.installment_count} parcelas {item.payment_frequency === "weekly" ? "semanais" : item.payment_frequency === "fortnightly" ? "quinzenais" : "mensais"}</p><p className="capp-muted">Salvo em {formatDateTime(item.created_at)}. A loja confirma as condições após conferir seu cadastro.</p>
        {["saved", "contacted", "quoted"].includes(item.stage) && <form action={cancelCustomerInterest}><input type="hidden" name="id" value={item.id} /><PendingSubmit className="capp-button is-secondary">Cancelar interesse</PendingSubmit></form>}
        {item.stage === "cancelled" && <p className="capp-muted">Interesse cancelado. O histórico permanece. Uma proposta ou compra já iniciada precisa de atendimento próprio para ser cancelada.</p>}
      </article>)}
    {interestPage && <CommercialPagination path="/cliente/oportunidades" params={params} page={range.page} count={interestPage.total}/>}</section><Link className="capp-button is-secondary" href="/cliente/simular">Simular com as taxas atuais</Link>
  </>;
}
