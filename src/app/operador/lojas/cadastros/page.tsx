import { AdminManagementHistory, type AdminHistoryEntry } from "@/components/operator/admin-management-history";
import { ActionMenu } from "@/components/action-menu";
import { SignupCorrectionForm } from "@/components/operator/signup-correction-form";
import { reanalyzeStoreSignup } from "@/app/actions/admin-management";
import { SettingsSubmitButton } from "@/components/operator/settings-form";
import { ArrowLeft, Building2, Link2 } from "lucide-react";
import Link from "next/link";
import { approveStoreSignup, rejectStoreSignup, retryStoreSignupDocumentCleanup, revokeStoreSignupInvite } from "@/app/actions/store-signup";
import { SignupInviteForm } from "@/components/operator/signup-invite-form";
import { ErrorNote } from "@/components/ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";

type Invite = { id: string; label: string | null; created_at: string; expires_at: string; used_at: string | null; revoked_at: string | null };
type SignupData = Record<string, string | number | null | undefined>;
type SignupRequest = { id: string; data: SignupData; status: string; origin: string; submitted_at: string; reviewed_at: string | null; reason: string | null; store_id: string | null; parent_request_id: string | null };

const ROWS: [string, string][] = [
  ["legal_name", "Razão social"], ["cnpj", "CNPJ"], ["owner_cpf", "CPF (pessoa física)"], ["segment", "Segmento"], ["segment_other", "Outro segmento"], ["state_registration", "Inscrição estadual"], ["opening_date", "Abertura"],
  ["monthly_revenue_cents", "Faturamento mensal"], ["responsible_name", "Dono ou representante legal"], ["responsible_cpf", "CPF do dono/representante"],
  ["responsible_phone", "Telefone do dono/representante"], ["responsible_email", "E-mail do dono/representante"], ["phone", "Telefone da loja"],
  ["whatsapp", "WhatsApp"], ["email", "E-mail da loja"], ["website", "Site"],
];
const brl = (cents: unknown) => cents === null || cents === undefined || cents === "" || Number.isNaN(Number(cents)) ? "" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(cents) / 100);
const MESSAGES: Record<string, string> = {
  "novo-documento": "O cartão CNPJ original não está disponível. Use Devolver para correção para a loja enviar um documento novo.",
  link: "Não foi possível cancelar o link.", aprovar: "Não foi possível aprovar o cadastro.", recusar: "Informe o motivo da recusa (3 a 500 caracteres).",
  exclusao: "A decisão foi salva, mas não foi possível confirmar a exclusão do cartão. Tente novamente.", "loja-ativa": "O cartão de uma loja ativa deve ser mantido.",
  identificador: "Use no identificador só letras minúsculas, números e hífen.",
};

/** Store signup by link: generate single-use links and approve or reject what the stores send. */
export default async function StoreSignupsPage({ searchParams }: { searchParams: Promise<{ erro?: string; motivo?: string; recusado?: string; link?: string; documento?: string; reanalisado?: string; pagina?: string }> }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const requestedPage = Number(params.pagina);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 1000000) : 1;
  const pageSize = 50;
  const columns = "id, data, status, origin, submitted_at, reviewed_at, reason, store_id, parent_request_id";
  const [{ data: pendingRows, error, count: pendingCount }, { data: decidedRows, error: decidedError }, { data: invites }] = await Promise.all([
    client.from("store_signup_requests").select(columns, { count: "exact" }).eq("status", "pending").order("submitted_at", { ascending: true }).order("id", { ascending: true }).range((page - 1) * pageSize, page * pageSize - 1),
    client.from("store_signup_requests").select(columns).neq("status", "pending").order("submitted_at", { ascending: false }).order("id", { ascending: false }).limit(20),
    client.from("store_signup_invites").select("id, label, created_at, expires_at, used_at, revoked_at")
      .is("used_at", null).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(100),
  ]);
  const pending = (pendingRows ?? []) as SignupRequest[];
  const decided = (decidedRows ?? []) as SignupRequest[];
  const rows = [...pending, ...decided];
  const ids = rows.map(row => row.id);
  const { data: history } = ids.length ? await client.from("admin_management_history").select("id, entity_id, operation, reason, before_data, after_data, actor_id, created_at").eq("entity", "signup").in("entity_id", ids).order("created_at", { ascending: false }).limit(1000) : { data: [] };
  const totalPages = Math.max(1, Math.ceil((pendingCount ?? 0) / pageSize));
  const approvedStoreIds = [...new Set(decided.filter((row) => row.status === "approved" && row.store_id).map((row) => row.store_id as string))];
  const { data: stores } = approvedStoreIds.length > 0
    ? await client.from("stores").select("id, active").in("id", approvedStoreIds)
    : { data: [] as { id: string; active: boolean }[] };
  const inactiveStoreIds = new Set((stores ?? []).filter((store) => !store.active).map((store) => store.id));

  return <div className="page-content store-signup-page">
    <div className="page-heading"><div><p className="eyebrow">Lojas</p><h1>Cadastros de lojas</h1><p>Revise os dados enviados pelo site ou por link e decida se a loja pode entrar na operação. Ao aprovar, a loja é criada e o envio do convite de acesso é solicitado.</p></div><Link href="/operador/lojas" className="button-secondary"><ArrowLeft size={15} aria-hidden="true" />Voltar para lojas</Link></div>
    {params.erro && <ErrorNote>{MESSAGES[params.erro] ?? "Não foi possível concluir."}{params.motivo ? ` Motivo: ${params.motivo}.` : ""}</ErrorNote>}
    {params.reanalisado && <div className="info-banner" role="status">Nova análise criada e vinculada à recusa original.</div>}
    {params.recusado && <div className="info-banner" role="status">Cadastro recusado.</div>}
    {params.documento === "excluido" && <div className="info-banner" role="status">Cartão CNPJ excluído conforme a regra de retenção.</div>}
    {params.link === "cancelado" && <div className="info-banner" role="status">Link cancelado.</div>}

    <section id="pendentes" className="panel scroll-mt-24" aria-labelledby="pending-signups-heading">
      <div className="panel-header"><div><h2 id="pending-signups-heading">Aguardando aprovação</h2><p>{!error && typeof pendingCount === "number" ? `${pendingCount} cadastro(s) aguardando. ` : ""}Confira os dados e o documento. Use Aprovar e criar loja ou abra Ações para devolver para correção ou recusar.</p></div></div>
      {error && <ErrorNote retry>Não foi possível carregar os cadastros.</ErrorNote>}
      {!error && pending.length === 0 && <p className="empty-state">{page > 1 ? "Nenhum cadastro nesta página." : "Nenhum cadastro aguardando."} {page > 1 ? <Link className="table-link action-control" href="/operador/lojas/cadastros#pendentes">Voltar à primeira página</Link> : <Link className="table-link action-control" href="#novo-link">Gerar link de cadastro</Link>}</p>}
      <ul className="action-list px-4 pb-4">{pending.map((request) => {
        const data = request.data;
        const address = [data.address_line, data.address_number, data.address_complement, data.neighborhood, data.city && `${data.city}/${data.state ?? ""}`, data.postal_code].filter(Boolean).join(", ");
        return <li key={request.id} className="detail-card">
          <div className="form-panel-heading"><span className="form-step"><Building2 size={15} /></span><div><h2>{String(data.name ?? "Loja")}</h2><p>Enviado {formatDateTime(request.submitted_at)} · {request.origin === "revision" ? "por reanálise" : request.origin === "site" ? "pelo site (Cadastre sua loja)" : "por link"} · {data.person_type === "pf" ? "Pessoa física" : "Pessoa jurídica"}</p></div></div>
          {request.parent_request_id && <p className="status-explainer">Revisão vinculada ao cadastro {request.parent_request_id}.</p>}
          <dl className="detail-grid">
            {ROWS.filter(([key]) => data[key] !== null && data[key] !== undefined && data[key] !== "").map(([key, label]) => <div key={key}><dt className="text-muted"><small>{label}</small></dt><dd>{key.endsWith("_cents") ? brl(data[key]) : String(data[key])}</dd></div>)}
            {address && <div><dt className="text-muted"><small>Endereço</small></dt><dd>{address}</dd></div>}
          </dl>
          {typeof data.cnpj_card_object_path === "string" && <p className="mt-3"><a className="table-link action-control" href={`/api/operador/cadastros/${request.id}/cartao-cnpj`} target="_blank" rel="noreferrer">Ver cartão CNPJ</a></p>}
          <div className="inline-actions mt-3">
            <form action={approveStoreSignup} className="inline-actions">
              <input type="hidden" name="request_id" value={request.id} />
              <label className="date-field"><span>Identificador</span><input name="slug" defaultValue={String(data.slug ?? "")} pattern="[a-z0-9-]{2,120}" required aria-label="Identificador da loja" /></label>
              <button className="button-primary" type="submit">Aprovar e criar loja</button>
            </form>
            <ActionMenu title={String(data.name ?? "Loja")}><SignupCorrectionForm id={request.id} /><AdminManagementHistory entries={((history ?? []) as AdminHistoryEntry[]).filter(event => event.entity_id === request.id)} /><details className="cancel-details"><summary className="disclosure-button">Recusar</summary>
              <form action={rejectStoreSignup} className="boleto-form">
                <input type="hidden" name="request_id" value={request.id} />
                <label>Motivo<textarea name="reason" required minLength={3} maxLength={500} rows={3} /></label>
                <button className="button-secondary" type="submit">Recusar cadastro</button>
              </form>
            </details></ActionMenu>
          </div>
        </li>;
      })}</ul>
      {!error && (totalPages > 1 || page > 1) && <nav className="panel-header" aria-label="Páginas de cadastros pendentes">
        <p>Página {page} de {totalPages} · {pendingCount ?? 0} pendentes</p>
        <div className="inline-actions">
          {page > 1 && <Link className="button-secondary" href={`/operador/lojas/cadastros?pagina=${page - 1}#pendentes`}>Anterior</Link>}
          {page < totalPages && <Link className="button-secondary" href={`/operador/lojas/cadastros?pagina=${page + 1}#pendentes`}>Próxima</Link>}
        </div>
      </nav>}
    </section>

    <div id="novo-link" className="detail-main mt-3 mb-3 scroll-mt-24">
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
    </div>

    {decidedError && <ErrorNote retry>Não foi possível carregar as decisões recentes. Atualize a página para tentar novamente.</ErrorNote>}
    {decided.length > 0 && <section className="panel mt-3">
      <div className="panel-header"><div><h2>Decididos recentemente</h2></div></div>
      <ul className="action-list px-4 pb-4">{decided.map((request) => <li key={request.id} className="action-item">
        <div className="min-w-0"><strong>{String(request.data.name ?? "Loja")}</strong>
          <small>{request.status === "approved" ? "Aprovado" : request.status === "needs_correction" ? `Aguardando correção: ${request.reason ?? ""}` : `Recusado: ${request.reason ?? ""}`}{request.reviewed_at ? ` · ${formatDateTime(request.reviewed_at)}` : ""}</small></div>
        {request.status === "approved" && request.store_id && !inactiveStoreIds.has(request.store_id) && typeof request.data.cnpj_card_object_path === "string" && <a className="table-link action-control" href={`/api/operador/cadastros/${request.id}/cartao-cnpj`} target="_blank" rel="noreferrer">Ver cartão CNPJ</a>}
        {typeof request.data.cnpj_card_object_path === "string" && (request.status === "rejected" || (request.status === "approved" && request.store_id && inactiveStoreIds.has(request.store_id)))
          && <form action={retryStoreSignupDocumentCleanup}><input type="hidden" name="request_id" value={request.id} /><button className="button-secondary" type="submit">Excluir cartão CNPJ</button></form>}
        <ActionMenu title={String(request.data.name ?? "Loja")}>
          <details><summary className="disclosure-button">Consultar cadastro enviado</summary><dl>{ROWS.filter(([key]) => request.data[key] != null && request.data[key] !== "").map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{key.endsWith("_cents") ? brl(request.data[key]) : String(request.data[key])}</dd></div>)}</dl></details>
          <AdminManagementHistory entries={((history ?? []) as AdminHistoryEntry[]).filter(event => event.entity_id === request.id)} />
          {request.parent_request_id && <p className="form-microcopy">Revisão de {request.parent_request_id}</p>}
          {(request.status === "rejected" || request.status === "needs_correction") && <SignupCorrectionForm id={request.id} />}
          {request.status === "rejected" && <details><summary className="disclosure-button">Reanalisar recusa</summary><form action={reanalyzeStoreSignup} className="boleto-form"><input type="hidden" name="id" value={request.id} /><label>Motivo<input name="reason" minLength={3} maxLength={300} required /></label><p className="form-microcopy">Cria análise nova mantendo a recusa original. Se o cartão CNPJ já foi eliminado, devolva para novo envio.</p><SettingsSubmitButton className="button-secondary">Criar nova análise</SettingsSubmitButton></form></details>}
        </ActionMenu>
        {request.store_id && <a className="table-link action-control" href={`/operador/lojas/${request.store_id}`}>Abrir loja</a>}
      </li>)}</ul>
    </section>}
  </div>;
}
