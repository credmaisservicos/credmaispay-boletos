import { Link2 } from "lucide-react";
import Link from "next/link";
import { revokeStoreSignupInvite } from "@/app/actions/store-signup";
import { SignupInviteForm } from "@/components/operator/signup-invite-form";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import { SIGNUP_COLUMNS, SIGNUP_STATUS, originLabel, type SignupRequest } from "./signup-data";

type Invite = { id: string; label: string | null; created_at: string; expires_at: string; used_at: string | null; revoked_at: string | null };

const MESSAGES: Record<string, string> = {
  "novo-documento": "O cartão CNPJ original não está disponível. Use Devolver para correção para a loja enviar um documento novo.",
  link: "Não foi possível cancelar o link.", aprovar: "Não foi possível aprovar o cadastro.", recusar: "Informe o motivo da recusa (3 a 500 caracteres).",
  exclusao: "A decisão foi salva, mas não foi possível confirmar a exclusão do cartão. Tente novamente.", "loja-ativa": "O cartão de uma loja ativa deve ser mantido.",
  identificador: "Use no identificador só letras minúsculas, números e hífen.",
};

/** Store signups: a queue to analyze, recent decisions and the signup links. Each signup opens its own review page. */
export default async function StoreSignupsPage({ searchParams }: { searchParams: Promise<{ erro?: string; motivo?: string; recusado?: string; link?: string; documento?: string; reanalisado?: string; pagina?: string; ver?: string }> }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const view = params.ver === "decididos" || params.ver === "links" ? params.ver : "pendentes";
  const requestedPage = Number(params.pagina);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 1000000) : 1;
  const pageSize = 50;
  const [{ data: pendingRows, error, count: pendingCount }, { data: decidedRows, error: decidedError }, { data: invites }] = await Promise.all([
    client.from("store_signup_requests").select(SIGNUP_COLUMNS, { count: "exact" }).eq("status", "pending").order("submitted_at", { ascending: true }).order("id", { ascending: true }).range((page - 1) * pageSize, page * pageSize - 1),
    client.from("store_signup_requests").select(SIGNUP_COLUMNS).neq("status", "pending").order("submitted_at", { ascending: false }).order("id", { ascending: false }).limit(20),
    client.from("store_signup_invites").select("id, label, created_at, expires_at, used_at, revoked_at")
      .is("used_at", null).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(100),
  ]);
  const pending = (pendingRows ?? []) as SignupRequest[];
  const decided = (decidedRows ?? []) as SignupRequest[];
  const CHECKS: [string, (data: Record<string, unknown>) => boolean][] = [
    ["Dados da loja", (data) => Boolean(data.name && data.segment)],
    ["Documento", (data) => Boolean(data.cnpj || data.owner_cpf)],
    ["Responsável", (data) => Boolean(data.responsible_name || data.owner_name)],
    ["Contato", (data) => Boolean(data.phone || data.email)],
    ["Endereço", (data) => Boolean(data.postal_code && data.city)],
    ["Pix de recebimento", (data) => Boolean(data.payout_pix_key)],
  ];

  return <div className="page-content store-signup-page">
    <div className="page-heading"><div><p className="eyebrow">Lojas</p><h1>Cadastros de lojas</h1><p>Abra cada cadastro para conferir os dados na ordem em que a loja preencheu e decidir: aprovar, pedir correção ou recusar.</p></div></div>
    {params.erro && <ErrorNote>{MESSAGES[params.erro] ?? "Não foi possível concluir. Confira os dados e tente de novo; se continuar, atualize a página."}{params.motivo ? ` Motivo: ${params.motivo}.` : ""}</ErrorNote>}
    {params.reanalisado && <div className="info-banner" role="status">Nova análise criada e vinculada à recusa original.</div>}
    {params.recusado && <div className="info-banner" role="status">Cadastro recusado.</div>}
    {params.documento === "excluido" && <div className="info-banner" role="status">Cartão CNPJ excluído conforme a regra de retenção.</div>}
    {params.link === "cancelado" && <div className="info-banner" role="status">Link cancelado.</div>}

    <nav className="queue-flow" aria-label="Funil de cadastro de lojas">
      <Link href="/operador/lojas/cadastros?ver=links" aria-current={view === "links" ? "page" : undefined}><small>1. Links enviados</small><strong>{(invites ?? []).length}</strong><span>esperando a loja preencher</span></Link>
      <Link href="/operador/lojas/cadastros" aria-current={view === "pendentes" ? "page" : undefined} className={pendingCount ? "is-hot" : undefined}><small>2. Aguardando análise</small><strong>{error ? "—" : pendingCount ?? 0}</strong><span>decida em até 1 dia útil</span></Link>
      <Link href="/operador/lojas/cadastros?ver=decididos"><small>3. Aprovados recentes</small><strong>{decided.filter((request) => request.status === "approved").length}</strong><span>viraram lojas</span></Link>
      <Link href="/operador/lojas/cadastros?ver=decididos" aria-current={view === "decididos" ? "page" : undefined}><small>4. Devolvidos ou recusados</small><strong>{decided.filter((request) => request.status !== "approved").length}</strong><span>com o motivo registrado</span></Link>
    </nav>
    <nav className="chip-row mb-3" aria-label="Cadastros de lojas">
      <Link className="filter-chip" href="/operador/lojas/cadastros" aria-current={view === "pendentes" ? "page" : undefined}>Aguardando análise{!error && typeof pendingCount === "number" ? ` (${pendingCount})` : ""}</Link>
      <Link className="filter-chip" href="/operador/lojas/cadastros?ver=decididos" aria-current={view === "decididos" ? "page" : undefined}>Decididos</Link>
      <Link className="filter-chip" href="/operador/lojas/cadastros?ver=links" aria-current={view === "links" ? "page" : undefined}>Links de cadastro{(invites ?? []).length ? ` (${(invites ?? []).length})` : ""}</Link>
    </nav>

    {view === "pendentes" && <section id="pendentes" className="scroll-mt-24" aria-label="Aguardando análise">
      {error && <ErrorNote retry>Não foi possível carregar os cadastros.</ErrorNote>}
      {!error && pending.length === 0 && <p className="empty-state">{page > 1 ? "Nenhum cadastro nesta página." : "Nenhum cadastro aguardando."} {page > 1 ? <Link className="row-subtle-link" href="/operador/lojas/cadastros">Voltar à primeira página</Link> : <Link className="row-subtle-link" href="/operador/lojas/cadastros?ver=links">Gerar link de cadastro</Link>}</p>}
      {pending.length > 0 && <ul className="signup-cards">{pending.map((request) => { const done = CHECKS.filter(([, test]) => test(request.data)).length; return <li key={request.id} className="signup-card">
        <div className="advance-card-top"><Link className="row-title" href={`/operador/lojas/cadastros/${request.id}`}>{String(request.data.name ?? "Loja")}</Link><time dateTime={request.submitted_at}>{formatDateTime(request.submitted_at)}</time></div>
        <small className="text-muted">{originLabel(request)}{request.data.city ? ` · ${String(request.data.city)}` : ""}</small>
        <span className="offer-validity" role="img" aria-label={`${done} de ${CHECKS.length} partes preenchidas`}><i style={{ width: `${done / CHECKS.length * 100}%` }} /></span>
        <ul className="signup-checks">{CHECKS.map(([label, test]) => <li key={label} className={test(request.data) ? "is-done" : undefined}>{label}</li>)}</ul>
        <Link className="button-primary" href={`/operador/lojas/cadastros/${request.id}`}>Analisar cadastro</Link>
      </li>; })}</ul>}
      {!error && <ListPagination page={page} count={pendingCount ?? 0} pageSize={pageSize} href={(n) => `/operador/lojas/cadastros?pagina=${n}`} label="Páginas de cadastros pendentes" />}
    </section>}

    {view === "links" && <div id="novo-link" className="detail-main mb-3 scroll-mt-24">
      <section className="detail-card">
        <div className="form-panel-heading"><span className="form-step"><Link2 size={15} /></span><div><h2>Novo link de cadastro</h2><p>Cada link serve para um cadastro e expira na data escolhida.</p></div></div>
        <SignupInviteForm />
      </section>
      <section className="detail-card">
        <h2>Links abertos</h2>
        {(invites ?? []).length === 0 ? <p className="status-explainer">Nenhum link aguardando cadastro.</p>
          : <ul className="action-list">{(invites as Invite[]).map((invite) => <li key={invite.id} className="action-item">
            <div className="min-w-0"><strong>{invite.label ?? "Sem identificação"}</strong><small>Criado {formatDateTime(invite.created_at)} · vale até {formatDateTime(invite.expires_at)}</small></div>
            <form action={revokeStoreSignupInvite}><input type="hidden" name="invite_id" value={invite.id} /><button className="button-secondary" type="submit">Cancelar</button></form>
          </li>)}</ul>}
      </section>
    </div>}

    {view === "decididos" && <section aria-label="Decididos recentemente">
      {decidedError && <ErrorNote retry>Não foi possível carregar as decisões recentes. Atualize a página para tentar novamente.</ErrorNote>}
      {!decidedError && decided.length === 0 && <p className="empty-state">Nenhuma decisão ainda.</p>}
      {decided.length > 0 && <div className="overflow-x-auto"><table className="data-table">
        <thead><tr><th>Loja</th><th>Situação</th><th>Decidido</th><th><span className="screen-reader-only">Ação</span></th></tr></thead>
        <tbody>{decided.map((request) => { const status = SIGNUP_STATUS[request.status] ?? { label: request.status, tone: "status-review" }; return <tr key={request.id}>
          <td data-label="Loja"><Link className="row-title" href={`/operador/lojas/cadastros/${request.id}`}>{String(request.data.name ?? "Loja")}</Link>{request.reason && <small className="block text-muted">{request.reason}</small>}</td>
          <td data-label="Situação"><span className={`status-pill ${status.tone}`}>{status.label}</span></td>
          <td data-label="Decidido">{request.reviewed_at ? formatDateTime(request.reviewed_at) : "—"}</td>
          <td className="text-right">{request.store_id ? <Link className="row-subtle-link" href={`/operador/lojas/${request.store_id}`}>Abrir loja</Link> : <Link className="row-subtle-link" href={`/operador/lojas/cadastros/${request.id}`}>Ver cadastro</Link>}</td>
        </tr>; })}</tbody>
      </table></div>}
    </section>}
  </div>;
}
