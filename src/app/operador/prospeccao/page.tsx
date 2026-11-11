import { ModuleExportLink } from "@/components/module-export-link";
import { commercialParams,commercialRange, commercialSearch, commercialUuid,commercialDate } from "@/lib/commercial-reporting";
import { CommercialFilters, CommercialPagination } from "@/components/commercial-reporting-filters";
import Link from "next/link";
import { requireOperatorPermission } from "@/lib/operator/context";
import { PROSPECT_STAGES, type OperatorProspect } from "@/lib/operator-modules";
import { formatDay, todayInBrazil } from "@/lib/ui/labels";
import { ErrorNote } from "@/components/ui";
import { ProspectForm, type CommercialOwner } from "./prospect-form";

export default async function ProspectsPage({ searchParams }: { searchParams: Promise<Record<string,string|undefined>> }) {
  const { client, user } = await requireOperatorPermission("admin");
  const params = commercialParams(await searchParams);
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
  const selected=selectedResult.data as OperatorProspect|null;
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Lojas</p><h1>Prospecção de lojas</h1><p>Organize contatos e retornos antes do credenciamento. Nenhum contato ativa uma loja.</p></div><Link className="button-secondary" href="/operador/lojas/nova">Abrir cadastro completo de loja</Link></div>
    {params.salvo && <div className="info-banner" role="status">Acompanhamento salvo.</div>}
    {params.erro && <ErrorNote>{params.erro === "preview" ? "Pré-visualização: contatos não são gravados." : params.erro === "dados" ? "Confira nome comercial, contato, responsável e data válida." : "Não foi possível salvar. Se o responsável perdeu o acesso, escolha outro administrador ativo."}</ErrorNote>}
    <details className="panel mb-3" open={Boolean(params.erro)}><summary className="cursor-pointer disclosure-button"><h2 className="inline">Novo contato comercial</h2></summary><div className="p-4">{team.error ? <ErrorNote>Não foi possível carregar os responsáveis. Atualize a página antes de cadastrar.</ErrorNote> : owners.length === 0 ? <ErrorNote>Nenhum administrador ativo disponível como responsável.</ErrorNote> : <ProspectForm key={`${user.id}:new`} returnParams={params} owners={owners} currentUser={user.id} />}</div></details>
    <div className="inline-actions mb-3"><Link className={closed ? "button-secondary" : "button-primary"} aria-current={!closed ? "page" : undefined} href="/operador/prospeccao">Em acompanhamento</Link><Link className={closed ? "button-primary" : "button-secondary"} aria-current={closed ? "page" : undefined} href="/operador/prospeccao?filtro=encerrados">Encerrados e perdidos</Link></div>
    {params.editar&&(!selected||selectedResult.error)&&<ErrorNote>Contato indisponível para edição.</ErrorNote>}
    {selected&&!team.error&&<section className="panel mb-3"><div className="panel-header"><h2>Contato selecionado</h2></div><div className="p-4"><ProspectForm key={`${user.id}:${selected.id}`} returnParams={params} owners={owners} prospect={selected} currentUser={user.id}/></div></section>}
    <ModuleExportLink area="operador" module="prospeccao" params={params} /><section className="panel"><CommercialFilters params={params} extraKeys={["responsavel"]} stages={{ ...PROSPECT_STAGES, encerrados: "Encerrados e perdidos" }} extra={<label className="form-field">Responsável<select name="responsavel" defaultValue={params.responsavel??""}><option value="">Todos</option>{filterOwners.map(owner=><option key={owner.user_id} value={owner.user_id}>{owner.email}</option>)}</select></label>}/><p className="px-4 form-microcopy">As datas filtram o próximo retorno. Sem situação escolhida, todas as etapas ficam acessíveis.</p><div className="panel-header"><div><h2>{closed ? "Contatos encerrados" : "Próximos retornos"}</h2><p>{count??0} contato(s) no filtro. Datas mais próximas aparecem primeiro.</p></div></div>{error ? <ErrorNote>Não foi possível carregar os contatos.</ErrorNote> : prospects.length === 0 ? <p className="p-4">{closed ? "Nenhum contato encerrado." : "Nenhum contato em acompanhamento. Cadastre o primeiro acima."}</p> : (closed ? <div className="p-4 space-y-3">{prospects.map(prospect => <details className="detail-card" key={prospect.id}><summary>{prospect.name} · {PROSPECT_STAGES[prospect.stage]}</summary><p>{prospect.contact}</p><p className="form-microcopy">{prospect.next_contact_on ? `Retorno: ${formatDay(prospect.next_contact_on)}${!closed && prospect.next_contact_on < today ? " · Atrasado" : ""}` : "Sem retorno agendado"}</p><p className="form-microcopy">Responsável: {owners.find(owner => owner.user_id === prospect.owner_id)?.email ?? "Sem acesso comercial ativo"}</p>{!team.error && <ProspectForm key={`${user.id}:${prospect.id}`} returnParams={params} owners={owners} prospect={prospect} currentUser={user.id} />}{prospect.stage === "forwarded" && <Link className="button-secondary" href="/operador/lojas/nova">Continuar no cadastro completo de loja</Link>}</details>)}</div> : <div className="board prospect-board">{(["new", "contacted", "negotiating", "forwarded"] as const).map((stage) => { const cards = prospects.filter((prospect) => prospect.stage === stage); return <section key={stage} className={`board-column is-${stage === "new" ? "week" : stage === "contacted" ? "today" : stage === "negotiating" ? "late" : "later"}`} aria-labelledby={`stage-${stage}`}>
        <header><h2 id={`stage-${stage}`}>{PROSPECT_STAGES[stage]}</h2><span>{cards.length}</span><small>{stage === "forwarded" ? "Pronto para o cadastro completo" : stage === "negotiating" ? "Combine taxa e prazo" : stage === "contacted" ? "Aguardando retorno" : "Primeiro contato"}</small></header>
        {cards.length === 0 ? <p className="board-empty">Nenhum contato nesta etapa.</p> : <ul>{cards.map((prospect) => { const late = Boolean(prospect.next_contact_on && prospect.next_contact_on < today); return <li key={prospect.id} className={`board-card is-${late ? "high" : "normal"}`}>
          <div className="board-card-top"><span className="board-priority">{prospect.next_contact_on ? (late ? "Retorno atrasado" : `Retorno ${formatDay(prospect.next_contact_on)}`) : "Sem retorno"}</span></div>
          <h3>{prospect.name}</h3>
          <small className="text-muted">{prospect.contact}</small>
          <div className="board-card-people"><span className="board-avatar">{(owners.find(owner => owner.user_id === prospect.owner_id)?.email ?? "?").slice(0, 2).toUpperCase()}</span><small>{owners.find(owner => owner.user_id === prospect.owner_id)?.email ?? "Sem responsável ativo"}</small></div>
          {prospect.notes && <p className="board-note">{prospect.notes}</p>}
          <div className="board-card-actions"><Link className="button-secondary" href={`/operador/prospeccao?editar=${prospect.id}`}>Editar</Link>{stage === "forwarded" ? <Link className="button-primary" href="/operador/lojas/cadastros?ver=links">Enviar link de cadastro</Link> : <Link className="table-link" href={`/operador/prospeccao?editar=${prospect.id}`}>Avançar etapa</Link>}</div>
        </li>; })}</ul>}
      </section>; })}</div>)}<CommercialPagination path="/operador/prospeccao" params={params} page={range.page} count={count??0}/></section>
    <p className="page-footnote">Use somente contato comercial mínimo. CPF, documentos e dados bancários pertencem ao cadastro completo. Nenhum convite é enviado por este módulo.</p>
  </div>;
}
