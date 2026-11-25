import { ModuleExportLink } from "@/components/module-export-link";
import { commercialParams,commercialRange, commercialSearch, commercialUuid,commercialDate, commercialHiddenParams } from "@/lib/commercial-reporting";
import { CommercialFilters, CommercialPagination } from "@/components/commercial-reporting-filters";
import Link from "next/link";
import { ArrowRight, MessageCircle, Phone, UserPlus } from "lucide-react";
import { moveOperatorProspect } from "@/app/actions/operator-modules";
import { CountUp } from "@/components/operator/count-up";
import { requireOperatorPermission } from "@/lib/operator/context";
import { PROSPECT_STAGES, prospectStep, type OperatorProspect } from "@/lib/operator-modules";
import { phoneDigits } from "@/lib/store/health";
import { formatDay, todayInBrazil } from "@/lib/ui/labels";
import { addDays } from "@/lib/ui/dates";
import { ErrorNote } from "@/components/ui";
import { ProspectForm, type CommercialOwner } from "./prospect-form";
import "./prospeccao.css";

const COLUMNS = [["new", "Primeiro contato"], ["contacted", "Aguardando retorno"], ["negotiating", "Combine taxa e prazo"], ["forwarded", "Pronto para o cadastro completo"]] as const;
// Free-text contact: the first Brazilian phone number in it, if any, becomes call/WhatsApp buttons.
const phoneIn = (contact: string) => phoneDigits(contact.match(/\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}/)?.[0]);

/** Prospecting board: one column per stage, with one-click moves, postponed returns and call/WhatsApp from the contact. */
export default async function ProspectsPage({ searchParams }: { searchParams: Promise<Record<string,string|undefined>> }) {
  const { client, user } = await requireOperatorPermission("admin");
  const search = await searchParams;
  const params = commercialParams(search);
  const closed = ["encerrados", "closed", "lost"].includes(params.filtro ?? "");
  const range=commercialRange(params.pagina);
  let query = client.from("operator_prospects").select("id,name,contact,owner_id,stage,next_contact_on,notes",{count:"exact"}).order("next_contact_on", { nullsFirst: false }).order("created_at", { ascending: false }).order("id",{ascending:false});
  if(params.filtro&&params.filtro in PROSPECT_STAGES)query=query.eq("stage",params.filtro);
  else query=closed?query.in("stage",["closed","lost"]):query.not("stage","in","(closed,lost)");
  if(params.q)query=query.ilike("name",`%${commercialSearch(params.q)}%`);
  if(commercialUuid(params.responsavel))query=query.eq("owner_id",params.responsavel!);
  if(commercialDate(params.de))query=query.gte("next_contact_on",params.de!);
  if(commercialDate(params.ate))query=query.lte("next_contact_on",params.ate!);
  const [{ data, error,count }, team,selectedResult] = await Promise.all([query.range(range.from,range.to), client.rpc("operator_team"),commercialUuid(params.editar)?client.from("operator_prospects").select("id,name,contact,owner_id,stage,next_contact_on,notes").eq("id",params.editar!).maybeSingle():Promise.resolve({data:null,error:null})]);
  const prospects = (data ?? []) as OperatorProspect[];
  const owners = ((team.data ?? []) as CommercialOwner[]).filter(owner => owner.active && owner.operator_role === "admin");
  const filterOwners=((team.data??[]) as CommercialOwner[]).filter(owner=>owner.operator_role==="admin");
  const today = todayInBrazil();
  const week = addDays(today, 7);
  const selected=selectedResult.data as OperatorProspect|null;
  const ownerEmail = (id: string) => owners.find(owner => owner.user_id === id)?.email;
  const hidden = commercialHiddenParams(params, ["editar"]);
  const newContactHref = `/operador/prospeccao?${new URLSearchParams([...hidden, ["novo", "1"]])}#contato`;
  const late = prospects.filter(prospect => prospect.next_contact_on && prospect.next_contact_on < today).length;
  const dueToday = prospects.filter(prospect => prospect.next_contact_on === today).length;
  const thisWeek = prospects.filter(prospect => prospect.next_contact_on && prospect.next_contact_on > today && prospect.next_contact_on <= week).length;
  const noReturn = prospects.filter(prospect => !prospect.next_contact_on).length;
  const hasFilter = ["q", "filtro", "de", "ate", "responsavel"].some(key => params[key]);
  const move = (id: string, fields: Record<string, string>, label: string, className = "ob-chip") => <form action={moveOperatorProspect}>
    {hidden.map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
    <input type="hidden" name="id" value={id} />{Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
    <button className={className} type="submit">{label}</button>
  </form>;
  const card = (prospect: OperatorProspect) => {
    const overdue = Boolean(prospect.next_contact_on && prospect.next_contact_on < today);
    const phone = phoneIn(prospect.contact);
    const forward = prospectStep(prospect.stage, 1);
    return <li key={prospect.id} className={`pq-card${overdue ? " is-late" : ""}`}>
      <span className={`pq-when${overdue ? " is-late" : ""}`}>{prospect.next_contact_on ? (overdue ? `Retorno atrasado · ${formatDay(prospect.next_contact_on)}` : prospect.next_contact_on === today ? "Retorno hoje" : `Retorno ${formatDay(prospect.next_contact_on)}`) : "Sem retorno agendado"}</span>
      <h3>{prospect.name}</h3>
      <small className="ob-label">{prospect.contact}</small>
      <small className="ob-label">Responsável: {ownerEmail(prospect.owner_id) ?? "sem acesso comercial ativo"}</small>
      {prospect.notes && <p className="pq-note">{prospect.notes}</p>}
      {phone && <div className="pq-contact"><a className="ob-chip" href={`tel:+${phone}`}><Phone size={13} aria-hidden="true" />Ligar</a><a className="ob-chip" href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer"><MessageCircle size={13} aria-hidden="true" />WhatsApp</a></div>}
      <div className="pq-acts">
        {prospect.stage === "forwarded" ? <Link className="ob-btn is-dark" href="/operador/lojas/cadastros?ver=links#novo-link">Enviar link de cadastro</Link> : forward && move(prospect.id, { stage: forward }, `Avançar: ${PROSPECT_STAGES[forward]}`, "ob-btn is-dark")}
        <Link className="ob-chip" href={`/operador/prospeccao?${new URLSearchParams([...hidden, ["editar", prospect.id]])}#contato`}>Editar</Link>
      </div>
      <div className="pq-acts" aria-label={`Adiar retorno de ${prospect.name}`}>
        <span className="ob-label">Adiar retorno</span>{([1, 3, 7] as const).map(days => <span key={days}>{move(prospect.id, { snooze_days: String(days) }, days === 1 ? "+1 dia" : `+${days} dias`)}</span>)}
      </div>
      {!closed && <div className="pq-acts">{prospectStep(prospect.stage, -1) && move(prospect.id, { stage: prospectStep(prospect.stage, -1)! }, "Voltar etapa")}{move(prospect.id, { stage: "closed" }, "Encerrar")}{move(prospect.id, { stage: "lost" }, "Perdido")}</div>}
    </li>;
  };

  return <div className="page-content ob-page pq-page">
    <header className="ob-hello">
      <div><p>Lojas · antes do credenciamento</p><h1>Prospecção de lojas</h1></div>
      <div className="ob-acts"><Link className="ob-btn" href="/operador/lojas/nova">Abrir cadastro completo de loja</Link><Link className="ob-btn is-dark" href={newContactHref}><span className="ob-btn-icon"><UserPlus size={14} aria-hidden="true" /></span>Novo contato</Link></div>
    </header>
    {params.salvo && <div className="info-banner" role="status">Acompanhamento salvo.</div>}
    {params.erro && <ErrorNote>{params.erro === "preview" ? "Pré-visualização: contatos não são gravados." : params.erro === "dados" ? "Confira nome comercial, contato, responsável e data válida." : "Não foi possível salvar. Se o responsável perdeu o acesso, escolha outro administrador ativo."}</ErrorNote>}

    <section className="ob-card ob-dark pq-agenda om-rise" aria-label="Retornos">
      <div className="pq-agenda-main"><span className="ob-label">{closed ? "Contatos encerrados" : "Em acompanhamento"}</span><strong className="ob-big"><CountUp value={count ?? 0} /></strong><small>{closed ? "Encerrados e perdidos no filtro" : "Contatos no filtro. O quadro mostra os retornos mais próximos primeiro."}</small></div>
      <ul className="pq-ticks" aria-label="Retornos nesta página">
        <li className={late ? "is-hot" : undefined}><b>{late}</b><span>Atrasados</span></li>
        <li><b>{dueToday}</b><span>Para hoje</span></li>
        <li><b>{thisWeek}</b><span>Próximos 7 dias</span></li>
        <li><b>{noReturn}</b><span>Sem retorno</span></li>
      </ul>
      <nav className="ob-chips" aria-label="Situação dos contatos"><Link className="ob-chip" aria-current={!closed ? "page" : undefined} href="/operador/prospeccao">Em acompanhamento</Link><Link className="ob-chip" aria-current={closed ? "page" : undefined} href="/operador/prospeccao?filtro=encerrados">Encerrados e perdidos</Link></nav>
    </section>

    <details className="ob-card pq-filters" open={hasFilter}><summary>Filtrar e exportar</summary>
      <ModuleExportLink area="operador" module="prospeccao" params={params} />
      <CommercialFilters params={params} extraKeys={["responsavel"]} stages={{ ...PROSPECT_STAGES, encerrados: "Encerrados e perdidos" }} extra={<label className="form-field">Responsável<select name="responsavel" defaultValue={params.responsavel??""}><option value="">Todos</option>{filterOwners.map(owner=><option key={owner.user_id} value={owner.user_id}>{owner.email}</option>)}</select></label>}/>
      <p className="form-microcopy">As datas filtram o próximo retorno. Sem situação escolhida, todas as etapas ficam acessíveis.</p>
    </details>

    {params.editar&&(!selected||selectedResult.error)&&<ErrorNote>Contato indisponível para edição.</ErrorNote>}
    {(search.novo === "1" || selected || params.erro) && <section className="ob-card pq-form" id="contato" aria-labelledby="pq-form-title">
      <div className="ob-head"><div><h2 id="pq-form-title">{selected ? `Editar: ${selected.name}` : "Novo contato comercial"}</h2><p>Só o contato comercial mínimo. CPF, documentos e dados bancários ficam no cadastro completo.</p></div>{selected && <Link className="ob-chip" href={`/operador/prospeccao?${new URLSearchParams(hidden)}`}>Cancelar edição</Link>}</div>
      {team.error ? <ErrorNote>Não foi possível carregar os responsáveis. Atualize a página antes de cadastrar.</ErrorNote> : owners.length === 0 ? <ErrorNote>Nenhum administrador ativo disponível como responsável.</ErrorNote> : <ProspectForm key={`${user.id}:${selected?.id ?? "new"}`} returnParams={params} owners={owners} prospect={selected ?? undefined} currentUser={user.id} />}
    </section>}

    {error ? <ErrorNote>Não foi possível carregar os contatos.</ErrorNote> : closed ? (prospects.length === 0 ? <div className="ob-card"><div className="ob-ghost"><span>Nenhum contato encerrado. Contatos encerrados ou perdidos ficam guardados aqui com o histórico.</span></div></div>
      : <ul className="pq-closed">{prospects.map(prospect => <li key={prospect.id} className="ob-card"><h3>{prospect.name}</h3><span className="ob-chip">{PROSPECT_STAGES[prospect.stage]}</span><small className="ob-label">{prospect.contact}</small>
        <div className="pq-acts"><Link className="ob-chip" href={`/operador/prospeccao?${new URLSearchParams([...hidden, ["editar", prospect.id]])}#contato`}>Editar</Link>{move(prospect.id, { stage: "new" }, "Reabrir contato")}{prospect.stage === "closed" && <Link className="ob-chip" href="/operador/lojas/cadastros?ver=links#novo-link">Enviar link de cadastro</Link>}</div></li>)}</ul>)
      : <div className="pq-board om-stagger">{COLUMNS.map(([stage, hint]) => { const cards = prospects.filter(prospect => prospect.stage === stage); return <section key={stage} className="ob-col pq-col" aria-labelledby={`stage-${stage}`}>
        <header><h2 id={`stage-${stage}`}>{PROSPECT_STAGES[stage]}</h2><b>{cards.length}</b></header>
        <small className="ob-label">{hint}</small>
        {cards.length === 0 ? <div className="ob-ghost"><span>Nenhum contato nesta etapa.{stage === "new" && <> <Link className="row-subtle-link" href={newContactHref}>Cadastrar contato <ArrowRight size={12} aria-hidden="true" /></Link></>}</span></div> : <ul className="pq-cards">{cards.map(card)}</ul>}
      </section>; })}</div>}
    <CommercialPagination path="/operador/prospeccao" params={params} page={range.page} count={count??0}/>
    <p className="page-footnote">Use somente contato comercial mínimo. CPF, documentos e dados bancários pertencem ao cadastro completo. Nenhum convite é enviado por este módulo.</p>
  </div>;
}
