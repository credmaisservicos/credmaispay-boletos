import { Link2 } from "lucide-react";
import Link from "next/link";
import { revokeStoreSignupInvite } from "@/app/actions/store-signup";
import { ErrorNote } from "@/components/ui";
import { positivePage } from "@/components/list-pagination";
import { AdminBadge, AdminEmpty, AdminHeading, AdminPagination, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { selectAllPages } from "@/lib/queries/batch";
import { canInviteStoreBranch, operatorStoreHref, storeDirectoryQuery } from "@/lib/operator/store-directory.mjs";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { formatDateTime } from "@/lib/ui/labels";
import { SIGNUP_CHECKS as CHECKS, SIGNUP_COLUMNS, SIGNUP_STATUS, originLabel, type SignupRequest } from "./signup-data";
import { OperatorSignupInvite } from "./operator-signup-invite";
import "./operator-store-signups.css";

type Invite = { id: string; label: string | null; target_email: string | null; segment: string | null; parent_store_id: string | null; commission_rate_bps: number | null; monthly_fee_cents: number | null; setup_fee_cents: number | null; created_at: string; expires_at: string };
type StoreOption = { id: string; name: string };
type Branch = { id: string; name: string; slug: string; parent_store_id: string; active: boolean };

const MESSAGES: Record<string, string> = {
  "novo-documento": "O cartão CNPJ original não está disponível. Use Devolver para correção para a loja enviar um documento novo.",
  link: "Não foi possível cancelar o link.", aprovar: "Não foi possível aprovar o cadastro.", recusar: "Informe o motivo da recusa (3 a 500 caracteres).",
  exclusao: "A decisão foi salva, mas não foi possível confirmar a exclusão do cartão. Tente novamente.", "loja-ativa": "O cartão de uma loja ativa deve ser mantido.",
  identificador: "Use no identificador só letras minúsculas, números e hífen.",
};

const clock = () => Date.now();
const DAY = 86_400_000;

/** Store signups: a queue to analyze, recent decisions and the signup links. Each signup opens its own review page. */
export default async function StoreSignupsPage({ searchParams }: { searchParams: Promise<{ erro?: string; motivo?: string; recusado?: string; link?: string; documento?: string; reanalisado?: string; pagina?: string; ver?: string; matriz?: string; voltar?: string }> }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const view = params.ver === "decididos" || params.ver === "links" || params.ver === "filiais" ? params.ver : "pendentes";
  const showInvites = view === "links";
  const matrixRequested = showInvites && params.matriz !== undefined;
  const matrixId = matrixRequested && typeof params.matriz === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(params.matriz) ? params.matriz : null;
  const backToList = storeDirectoryQuery(params.voltar);
  const page = positivePage(params.pagina);
  const pageSize = 50;
  const pageStart = (page - 1) * pageSize;
  const pendingStart = view === "pendentes" ? pageStart : 0;
  let inviteQuery = client.from("store_signup_invites")
    .select("id, label, target_email, segment, parent_store_id, commission_rate_bps, monthly_fee_cents, setup_fee_cents, created_at, expires_at", { count: "exact", head: !showInvites })
    .is("used_at", null).is("revoked_at", null).gt("expires_at", new Date().toISOString());
  if (matrixId) inviteQuery = inviteQuery.eq("parent_store_id", matrixId);
  const [{ data: pendingRows, error, count: pendingCount }, { data: decidedRows, error: decidedError }, { data: invites, count: inviteCount, error: inviteError }, { data: matrixOptions, error: storesError }, { data: branchRows, count: branchCount, error: branchError }, { data: requestedMatrix }, { data: payoutAccount }] = await Promise.all([
    client.from("store_signup_requests").select(SIGNUP_COLUMNS, { count: "exact" }).eq("status", "pending").order("submitted_at", { ascending: true }).order("id", { ascending: true }).range(pendingStart, pendingStart + pageSize - 1),
    client.from("store_signup_requests").select(SIGNUP_COLUMNS).neq("status", "pending").order("submitted_at", { ascending: false }).order("id", { ascending: false }).limit(20),
    showInvites ? inviteQuery.order("created_at", { ascending: false }).order("id", { ascending: false }).range(pageStart, pageStart + pageSize - 1) : inviteQuery,
    selectAllPages<StoreOption>((from, to) => client.from("stores").select("id, name").eq("active", true).eq("segment", "otica")
      .is("parent_store_id", null).order("name").order("id").range(from, to), Infinity),
    client.from("stores").select("id, name, slug, parent_store_id, active", { count: "exact" }).not("parent_store_id", "is", null)
      .order("name").order("id").range(view === "filiais" ? (page - 1) * pageSize : 0, view === "filiais" ? page * pageSize - 1 : 0),
    matrixId ? client.from("stores").select("id, name, active, parent_store_id, segment").eq("id", matrixId).maybeSingle() : { data: null },
    matrixId ? client.rpc("store_payout_account", { p_store_id: matrixId }).maybeSingle<{ payout_method: string | null; payout_destination: string | null; payout_pix_key_type: string | null }>() : { data: null },
  ]);
  const stores = storesError ? [] : matrixOptions;
  const matrixName = new Map(stores.map((store) => [store.id, store.name]));
  const matrix = requestedMatrix && canInviteStoreBranch({ ...requestedMatrix, ...payoutAccount }) ? requestedMatrix : null;
  const invitesAvailable = !inviteError && typeof inviteCount === "number";
  const invitePageHref = (target: number) => {
    const query = new URLSearchParams({ ver: "links" });
    if (matrix) {
      query.set("matriz", matrix.id);
      if (backToList !== undefined) query.set("voltar", backToList);
    }
    if (target > 1) query.set("pagina", String(target));
    return `/operador/lojas/cadastros?${query}#convites-abertos`;
  };
  const pending = (pendingRows ?? []) as SignupRequest[];
  const decided = (decidedRows ?? []) as SignupRequest[];

  const now = clock();
  const age = (request: SignupRequest) => Math.floor((now - Date.parse(request.submitted_at)) / DAY);
  const waitText = (request: SignupRequest) => { const days = age(request); return days < 1 ? "chegou hoje" : days === 1 ? "espera há 1 dia" : `espera há ${days} dias`; };
  const oldest = pending[0];
  const lanes = [
    { key: "hoje", title: "Chegaram hoje", hint: "Dentro do prazo", rows: pending.filter((request) => age(request) < 1) },
    { key: "ontem", title: "Esperam há 1 dia", hint: "Decida hoje", rows: pending.filter((request) => age(request) === 1) },
    { key: "atraso", title: "Esperam 2 dias ou mais", hint: "Passaram do prazo de 1 dia útil", rows: pending.filter((request) => age(request) >= 2) },
  ];
  const card = (request: SignupRequest) => { const done = CHECKS.filter(([, test]) => test(request.data)).length; return <li key={request.id}><Link href={`/operador/lojas/cadastros/${request.id}`} className="cd-card">
    <span className="ob-txt"><strong>{String(request.data.name ?? "Loja")}</strong><small>{originLabel(request)}{request.data.city ? ` · ${String(request.data.city)}` : ""} · {formatDateTime(request.submitted_at)}</small></span>
    <span className="cd-meter" role="img" aria-label={`${done} de ${CHECKS.length} partes preenchidas`}><i className="om-grow" style={{ width: `${done / CHECKS.length * 100}%` }} /></span>
    <span className="cd-checks">{CHECKS.map(([label, test]) => <em key={label} className={test(request.data) ? "is-done" : undefined}>{label}</em>)}</span>
    <span className="cd-go">Analisar cadastro</span>
  </Link></li>; };

  return <AdminScreen><div className="oss-page">
    <AdminHeading eyebrow="Lojas · análise e convites" title={matrixRequested ? "Convidar filial" : "Cadastros de lojas"} description="Revise cadastros, links de convite e vínculos entre lojas." actions={matrixRequested
      ? <Link className="a2-button is-secondary" href={requestedMatrix ? operatorStoreHref(requestedMatrix.id, { voltar: backToList }) : "/operador/lojas"}>Voltar às lojas</Link>
      : <Link className="a2-button is-primary" href="/operador/lojas/cadastros?ver=links#novo-link"><Link2 size={15} aria-hidden="true" /> Gerar link</Link>} />
    <header className="ob-hello oss-legacy-heading">
      <div><p>Lojas</p><h1>{matrixRequested ? "Convidar filial" : "Cadastros de lojas"}</h1></div>
      <div className="ob-acts">{matrixRequested
        ? <Link className="ob-btn" href={requestedMatrix ? operatorStoreHref(requestedMatrix.id, { voltar: backToList }) : "/operador/lojas"}>{requestedMatrix ? "Voltar à loja" : "Voltar às lojas"}</Link>
        : <Link className="ob-btn is-dark" href="/operador/lojas/cadastros?ver=links#novo-link"><span className="ob-btn-icon"><Link2 size={14} aria-hidden="true" /></span>Gerar link de cadastro</Link>}</div>
    </header>
    {params.erro && <ErrorNote>{MESSAGES[params.erro] ?? "Não foi possível concluir. Confira os dados e tente de novo; se continuar, atualize a página."}{params.motivo ? ` Motivo: ${params.motivo}.` : ""}</ErrorNote>}
    {params.reanalisado && <div className="info-banner" role="status">Nova análise criada e vinculada à recusa original.</div>}
    {params.recusado && <div className="info-banner" role="status">Cadastro recusado.</div>}
    {params.documento === "excluido" && <div className="info-banner" role="status">Cartão CNPJ excluído conforme a regra de retenção.</div>}
    {params.link === "cancelado" && <div className="info-banner" role="status">Link cancelado.</div>}

    {!matrixRequested && <section className={`ob-card ob-dark cd-lead${pendingCount ? " is-hot" : ""}`} aria-label="Cadastro mais antigo">
      <div className="cd-lead-count"><span className="ob-label">Aguardando análise</span><strong className="ob-big">{error ? "—" : pendingCount ?? 0}</strong><small>Decida em até 1 dia útil</small></div>
      {oldest ? <div className="cd-lead-next"><span className="ob-label">Mais antigo na fila</span><strong>{String(oldest.data.name ?? "Loja")}</strong><small>{originLabel(oldest)} · {waitText(oldest)}</small><Link className="ob-btn is-dark" href={`/operador/lojas/cadastros/${oldest.id}`}>Analisar agora</Link></div>
        : <div className="cd-lead-next"><strong>{error ? "Não foi possível consultar a fila." : "Fila em dia"}</strong><small>{error ? "Atualize a página para tentar novamente." : "Quando uma loja enviar o cadastro, ele aparece aqui. Você também pode mandar um link para a loja preencher."}</small>{!error && <Link className="ob-btn" href="/operador/lojas/cadastros?ver=links#novo-link">Gerar link de cadastro</Link>}</div>}
      <nav className="cd-flow ob-chips" aria-label="Cadastro de lojas">
        <Link className="ob-chip" href="/operador/lojas/cadastros" aria-current={view === "pendentes" ? "page" : undefined}>Aguardando análise{!error && typeof pendingCount === "number" ? ` (${pendingCount})` : ""}</Link>
        <Link className="ob-chip" href="/operador/lojas/cadastros?ver=links" aria-current={showInvites ? "page" : undefined}>Links enviados{invitesAvailable ? ` (${inviteCount})` : ""}</Link>
        <Link className="ob-chip" href="/operador/lojas/cadastros?ver=filiais" aria-current={view === "filiais" ? "page" : undefined}>Grupos e filiais ({branchCount ?? "—"})</Link>
        <Link className="ob-chip" href="/operador/lojas/cadastros?ver=decididos" aria-current={view === "decididos" ? "page" : undefined}>Decididos ({decided.length})</Link>
      </nav>
    </section>}

    {view === "pendentes" && <AdminPanel title="Fila de análise" description="Cadastros aguardando revisão, do mais antigo ao mais recente.">
      {error && <ErrorNote retry>Não foi possível carregar os cadastros.</ErrorNote>}
      {!error && pending.length === 0 && page > 1 && <div className="ob-card"><p className="ob-quiet">Nenhum cadastro nesta página. <Link className="row-subtle-link" href="/operador/lojas/cadastros">Voltar à primeira página</Link></p></div>}
      {!error && (pending.length > 0 || page === 1) && <div className="ob-cols cd-lanes om-stagger">{lanes.map((lane) => <div key={lane.key} className={`ob-col cd-lane is-${lane.key}`}>
        <header><h2>{lane.title}</h2><AdminBadge tone={lane.key === "atraso" ? "danger" : lane.key === "ontem" ? "warning" : "info"}>{lane.rows.length}</AdminBadge></header>
        {lane.rows.length === 0 ? <AdminEmpty title={lane.hint} description="Nenhum cadastro neste grupo." /> : <ul className="ob-list">{lane.rows.map(card)}</ul>}
      </div>)}</div>}
      {!error && <AdminPagination page={page} count={pendingCount ?? 0} pageSize={pageSize} href={(n) => `/operador/lojas/cadastros?pagina=${n}`} label="Páginas de cadastros pendentes" />}
    </AdminPanel>}

    {matrixRequested && !matrix && <ErrorNote>A matriz precisa ser uma ótica ativa com chave Pix de recebimento cadastrada. Volte à ficha e confira a situação e a conta de recebimento.</ErrorNote>}
    {showInvites && (!matrixRequested || matrix) && <div id="novo-link" className="cd-links scroll-mt-24">
      <section className="ob-card">
        <div className="ob-head"><div><h2>{matrix ? "Dados do convite" : "Novo link de cadastro"}</h2><p>Cada link serve para um cadastro e expira na data escolhida.</p></div></div>
        {storesError ? <ErrorNote retry>Não foi possível carregar as óticas principais.</ErrorNote> : <OperatorSignupInvite key={matrix?.id ?? "general"} stores={stores} matrix={matrix ? { id: matrix.id, name: matrix.name } : undefined} />}
      </section>
      <section id="convites-abertos" className="ob-card scroll-mt-24">
        <div className="ob-head"><h2>{matrix ? "Convites abertos da matriz" : "Links abertos"}</h2>{invitesAvailable && <span className="ob-chip is-on">{inviteCount}</span>}</div>
        {!invitesAvailable ? <ErrorNote retry>Não foi possível consultar os convites abertos.</ErrorNote> : (invites ?? []).length === 0 ? <div className="ob-ghost"><span>{inviteCount === 0 ? "Nenhum link aguardando cadastro." : "Nenhum convite nesta página."}</span></div>
          : <ul className="ob-list">{(invites as Invite[]).map((invite) => <li key={invite.id}><div>
            <span className="ob-txt"><strong>{invite.label ?? "Sem identificação"}</strong><small>{invite.target_email ? `E-mail: ${invite.target_email} · ` : ""}{invite.parent_store_id ? "Filial · Pix da matriz" : invite.segment === "outro" ? "Comércio variado" : STORE_SEGMENTS[invite.segment ?? "otica"] ?? invite.segment} · {invite.commission_rate_bps === 0 && invite.monthly_fee_cents === 0 && invite.setup_fee_cents === 0 ? "sem comissão, mensalidade e setup · " : ""}Criado {formatDateTime(invite.created_at)} · vale até {formatDateTime(invite.expires_at)}</small></span>
            <form action={revokeStoreSignupInvite}>
              <input type="hidden" name="invite_id" value={invite.id} />
              {matrix && <input type="hidden" name="matriz" value={matrix.id} />}
              {matrix && backToList !== undefined && <input type="hidden" name="voltar" value={backToList} />}
              <button className="ob-chip" type="submit">Cancelar</button>
            </form>
          </div></li>)}</ul>}
        {invitesAvailable && <AdminPagination page={page} count={inviteCount} pageSize={pageSize} href={invitePageHref} label="Páginas de convites abertos" />}
      </section>
    </div>}

    {view === "filiais" && <section className="ob-card" aria-label="Grupos e filiais">
      <div className="ob-head"><div><h2>Grupos e filiais</h2><p>Contas, clientes, propostas e financeiro continuam separados por loja. O vínculo compartilha apenas o destino de repasse configurado no convite.</p></div><span className="ob-chip is-on">{branchCount ?? "—"} filiais</span></div>
      {branchError && <ErrorNote retry>Não foi possível carregar as lojas vinculadas.</ErrorNote>}
      {!branchError && branchCount === 0 && <div className="ob-ghost"><span>Nenhuma filial cadastrada. Gere um convite do tipo “Filial de uma ótica” na aba Links enviados.</span></div>}
      {!branchError && (branchRows ?? []).length > 0 && <ul className="ob-list">{(branchRows as Branch[]).map((branch) => {
        return <li key={branch.id}><div><span className="ob-txt"><Link className="row-title" href={`/operador/lojas/${branch.id}`}>{branch.name}</Link><small>{matrixName.get(branch.parent_store_id) ?? "Ótica principal"} · login próprio · dados separados</small></span>
          <span className={`status-pill ${branch.active ? "status-approved" : "status-review"}`}>{branch.active ? "Ativa" : "Inativa"}</span><Link className="ob-chip" href={`/operador/lojas/${branch.id}`}>Abrir loja</Link></div></li>;
      })}</ul>}
      {!branchError && <AdminPagination page={page} count={branchCount ?? 0} pageSize={pageSize} href={(n) => `/operador/lojas/cadastros?ver=filiais&pagina=${n}`} label="Páginas de filiais" />}
    </section>}

    {view === "decididos" && <section className="ob-card" aria-label="Decididos recentemente">
      <div className="ob-head"><h2>Decididos recentemente</h2><span className="ob-chip is-on">{decided.length}</span></div>
      {decidedError && <ErrorNote retry>Não foi possível carregar as decisões recentes. Atualize a página para tentar novamente.</ErrorNote>}
      {!decidedError && decided.length === 0 && <div className="ob-ghost"><span>Nenhuma decisão ainda. Aprovações, correções pedidas e recusas aparecem aqui com o motivo.</span></div>}
      {decided.length > 0 && <ul className="ob-list cd-decided">{decided.map((request) => { const status = SIGNUP_STATUS[request.status] ?? { label: request.status, tone: "status-review" }; return <li key={request.id}><div>
        <span className="ob-txt"><Link className="row-title" href={`/operador/lojas/cadastros/${request.id}`}>{String(request.data.name ?? "Loja")}</Link><small>{request.reason ?? (request.reviewed_at ? `Decidido ${formatDateTime(request.reviewed_at)}` : "")}</small></span>
        <span className={`status-pill ${status.tone}`}>{status.label}</span>
        {request.store_id ? <Link className="ob-chip" href={`/operador/lojas/${request.store_id}`}>Abrir loja</Link> : <Link className="ob-chip" href={`/operador/lojas/cadastros/${request.id}`}>Ver cadastro</Link>}
      </div></li>; })}</ul>}
    </section>}
  </div></AdminScreen>;
}
