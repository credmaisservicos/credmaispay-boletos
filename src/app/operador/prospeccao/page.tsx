import Link from "next/link";
import { requireOperatorPermission } from "@/lib/operator/context";
import { PROSPECT_STAGES, type OperatorProspect } from "@/lib/operator-modules";
import { formatDay, todayInBrazil } from "@/lib/ui/labels";
import { ErrorNote } from "@/components/ui";
import { ProspectForm, type CommercialOwner } from "./prospect-form";

export default async function ProspectsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; erro?: string; salvo?: string }> }) {
  const { client, user } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const closed = params.filtro === "encerrados";
  let query = client.from("operator_prospects").select("id,name,contact,owner_id,stage,next_contact_on,notes").order("next_contact_on", { nullsFirst: false }).order("created_at", { ascending: false }).limit(200);
  query = closed ? query.in("stage", ["closed", "lost"]) : query.not("stage", "in", "(closed,lost)");
  const [{ data, error }, team] = await Promise.all([query, client.rpc("operator_team")]);
  const prospects = (data ?? []) as OperatorProspect[];
  const owners = ((team.data ?? []) as CommercialOwner[]).filter(owner => owner.active && owner.operator_role === "admin");
  const today = todayInBrazil();
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Comercial</p><h1>Prospecção de lojas</h1><p>Organize contatos e retornos antes do credenciamento. Nenhum contato ativa uma loja.</p></div><Link className="button-secondary" href="/operador/lojas/nova">Abrir cadastro completo de loja</Link></div>
    {params.salvo && <div className="info-banner" role="status">Acompanhamento salvo.</div>}
    {params.erro && <ErrorNote>{params.erro === "preview" ? "Pré-visualização: contatos não são gravados." : params.erro === "dados" ? "Confira nome comercial, contato, responsável e data válida." : "Não foi possível salvar. Se o responsável perdeu o acesso, escolha outro administrador ativo."}</ErrorNote>}
    <section className="panel mb-3"><div className="panel-header"><h2>Novo contato comercial</h2></div><div className="p-4">{team.error ? <ErrorNote>Não foi possível carregar os responsáveis. Atualize a página antes de cadastrar.</ErrorNote> : owners.length === 0 ? <ErrorNote>Nenhum administrador ativo disponível como responsável.</ErrorNote> : <ProspectForm owners={owners} currentUser={user.id} />}</div></section>
    <div className="inline-actions mb-3"><Link className={closed ? "button-secondary" : "button-primary"} aria-current={!closed ? "page" : undefined} href="/operador/prospeccao">Em acompanhamento</Link><Link className={closed ? "button-primary" : "button-secondary"} aria-current={closed ? "page" : undefined} href="/operador/prospeccao?filtro=encerrados">Encerrados e perdidos</Link></div>
    <section className="panel"><div className="panel-header"><div><h2>{closed ? "Contatos encerrados" : "Próximos retornos"}</h2><p>{prospects.length} contato(s) exibido(s). Datas mais próximas aparecem primeiro.</p></div></div>{error ? <ErrorNote>Não foi possível carregar os contatos.</ErrorNote> : prospects.length === 0 ? <p className="p-4">{closed ? "Nenhum contato encerrado." : "Nenhum contato em acompanhamento. Cadastre o primeiro acima."}</p> : <div className="p-4 space-y-3">{prospects.map(prospect => <details className="detail-card" key={prospect.id}><summary>{prospect.name} · {PROSPECT_STAGES[prospect.stage]}</summary><p>{prospect.contact}</p><p className="form-microcopy">{prospect.next_contact_on ? `Retorno: ${formatDay(prospect.next_contact_on)}${!closed && prospect.next_contact_on < today ? " · Atrasado" : ""}` : "Sem retorno agendado"}</p><p className="form-microcopy">Responsável: {owners.find(owner => owner.user_id === prospect.owner_id)?.email ?? "Sem acesso comercial ativo"}</p>{!team.error && <ProspectForm owners={owners} prospect={prospect} currentUser={user.id} />}{prospect.stage === "forwarded" && <Link className="button-secondary" href="/operador/lojas/nova">Continuar no cadastro completo de loja</Link>}</details>)}{prospects.length === 200 && <p className="form-microcopy">Mostrando os 200 contatos com retornos mais próximos deste filtro.</p>}</div>}</section>
    <p className="page-footnote">Use somente contato comercial mínimo. CPF, documentos e dados bancários pertencem ao cadastro completo. Nenhum convite é enviado por este módulo.</p>
  </div>;
}
