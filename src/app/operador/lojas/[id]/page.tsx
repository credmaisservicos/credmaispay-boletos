import { saveOnboarding } from "@/app/actions/wave3";
import { grantBranchAccess, revokeBranchAccess } from "@/app/actions/wave6";
import { setStoreNetworkAdmin } from "@/app/actions/operator-store-network";
import { reviewStoreTermsRepresentation } from "@/app/actions/store-terms-representation";
import { resendApprovedStoreInvite } from "@/app/actions/store-signup";
import { SettingsSubmitButton } from "@/components/operator/settings-form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, MessageCircle, Phone, UserPlus } from "lucide-react";
import { inviteStoreMember, setStoreActive, setStoreMemberActive } from "@/app/actions/applications";
import { createStoreFeeCharge } from "@/app/actions/fees";
import { setStorePayoutDestination } from "@/app/actions/payments";
import { endUserSessions, saveStoreFees } from "@/app/actions/compliance";
import { percentText } from "@/lib/billing/late-charges";
import { ConfirmAction } from "@/components/confirm-action";
import { CopyButton } from "@/components/copy-button";
import { requireOperator } from "@/lib/operator/context";
import { canInviteStoreBranch, operatorStoreHref, operatorStoreRegistrationHref, storeDirectoryHref, storeDirectoryQuery } from "@/lib/operator/store-directory.mjs";
import { selectAllPages } from "@/lib/queries/batch";
import { AUDIT_EVENT_LABELS, FEE_STATUS, feeTitle, formatCents, formatDateTime, formatDay, isFutureInstant } from "@/lib/ui/labels";
import { addDays } from "@/lib/ui/dates";
import { saveStoreCreditPortfolio, saveStoreNotes, setStoreUnblock } from "@/app/actions/improvements";
import { registrationMissing, STORE_REGISTRATION_COLUMNS, STORE_SEGMENTS, type StoreRegistrationRow } from "@/lib/store/registration";
import { formatCpf } from "@/lib/ui/labels";
import { ErrorNote } from "@/components/ui";
import { LineChart, RingChart, SegmentBar } from "@/components/charts";
import { MonthBars } from "@/components/month-bars";
import { phoneDigits, storeAlerts, storeHealthLevel } from "@/lib/store/health";
import { StoreCustomers } from "./store-customers";
import { StoreOnboardingProgress } from "./onboarding-progress";
import { searchTerm } from "@/lib/security/document-ref.mjs";
import "./ficha.css";
import { operatorCan } from "@/lib/operator/permissions";
import { todayInBrazil } from "@/lib/ui/labels";

type BranchRow = { id: string; name: string; active: boolean; slug: string; address_line: string | null; address_number: string | null; city: string | null; state: string | null };

export default async function OperatorStoreDetailPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erro?: string; unidade?: string; convite?: string; reenvio?: string; loja?: string; criada?: string; usuario?: string; repasse?: string; desbloqueio?: string; notas?: string; cadastro?: string; credenciamento?: string; filial?: string; condicoes?: string; sessoes?: string; pix?: string; aba?: string; q?: string; ref?: string; pagina?: string; voltar?: string; rede?: string; carteira?: string; prova?: string }>;
}) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client, membership } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role, "finance");
  const canAdmin = operatorCan(membership.operator_role, "admin");
  const today = todayInBrazil();
  const [{ data: storeRow }, { data: memberships }, { data: activity }, query, { data: fees }, { data: billing }, { data: blocked }, { data: openFee, error: openFeeError }, { data: payoutAccount, error: payoutAccountError }] = await Promise.all([
    client.from("stores").select("id, name, slug, active, created_at, segment, payout_method, commission_rate_bps, monthly_fee_cents, monthly_fee_since, setup_fee_cents, parent_store_id").eq("id", id).maybeSingle(),
    client.from("user_memberships").select("user_id, role, active, created_at").eq("store_id", id).order("created_at", { ascending: true }),
    client.from("audit_events").select("event_type, details, created_at").eq("store_id", id).order("created_at", { ascending: false }).limit(60),
    searchParams,
    client.from("store_fees").select("id, kind, reference_month, amount_cents, due_on, status, charge_id, pix_copy_paste, charge_expires_at").eq("store_id", id).order("due_on", { ascending: false }).limit(24),
    client.from("platform_settings").select("trial_days, setup_fee_cents, monthly_fee_cents, commission_rate_bps").eq("singleton", true).maybeSingle(),
    client.rpc("store_billing_block", { p_store_id: id }),
    // The oldest open fee is the one to collect; read apart so it is never cut by the 24-fee window above.
    client.from("store_fees").select("id, kind, reference_month, amount_cents, due_on, status, charge_id, pix_copy_paste, charge_expires_at").eq("store_id", id).eq("status", "open").order("due_on", { ascending: true }).limit(1).maybeSingle(),
    client.rpc("store_payout_account", { p_store_id: id }).maybeSingle<{ payout_destination: string | null; payout_pix_key_type: string | null }>(),
  ]);
  if (!storeRow) notFound();
  const store = { ...storeRow, payout_destination: payoutAccount?.payout_destination ?? null, payout_pix_key_type: payoutAccount?.payout_pix_key_type ?? null };
  const [{ data: parentStore }, { data: registrationRow }, { data: branches, error: branchesError }, networkAdmin] = await Promise.all([
    store.parent_store_id ? client.from("stores").select("id, name").eq("id", store.parent_store_id).maybeSingle() : { data: null },
    client.from("stores").select(STORE_REGISTRATION_COLUMNS).eq("id", id).maybeSingle(),
    store.parent_store_id ? { data: [], error: null } : selectAllPages<BranchRow>((from, to) =>
      client.from("stores").select("id, name, active, slug, address_line, address_number, city, state").eq("parent_store_id", id).order("name").order("id").range(from, to)),
    canAdmin && !store.parent_store_id ? client.rpc("operator_store_network_admin", { p_store_id: id }) : { data: null, error: null },
  ]);
  const registration = registrationRow as unknown as StoreRegistrationRow | null;
  const missing = registration ? registrationMissing(registration) : [];
  const fmtPhone = (value: string | null) => !value ? "—" : value.replace(/\D/g, "").replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3");
  const fmtCnpj = (value: string) => value.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  // Store panel: portfolio, delinquency and payouts (all-time), controls and block history.
  const [{ data: onboarding }, { data: training }, { data: terms }, { data: nps }, { data: branchRows }, termAcceptances, termProofs] = await Promise.all([
    client.from("store_onboarding").select("items, notes, updated_at").eq("store_id", id).maybeSingle(),
    client.from("store_training").select("user_id, module").eq("store_id", id),
    client.from("staff_terms").select("user_id").eq("store_id", id),
    client.from("store_nps").select("score, comment, created_at").eq("store_id", id).order("created_at", { ascending: false }).limit(5),
    client.rpc("branch_links_for_store", { p_store_id: id }),
    canAdmin ? client.from("store_terms_acceptances").select("id,document_version,accepted_at").eq("store_id", id)
      .order("accepted_at", { ascending: false }).limit(30) : { data: null, error: null },
    canAdmin ? client.from("store_terms_representation").select("id,kind,status,created_at").eq("store_id", id)
      .in("status", ["pending", "approved", "rejected"]).order("created_at", { ascending: false }).limit(25) : { data: null, error: null },
  ]);
  const branchLinks = (branchRows ?? []) as { user_id: string; email: string; role: string; current_store: string | null }[];
  const BRANCH_MESSAGES: Record<string, string> = { ok: "Acesso de filial liberado.", removida: "Acesso removido.", ativa: "Não dá para remover: é a loja que a pessoa está usando agora.", email: "Informe um e-mail válido.", user_not_found: "Nenhum usuário com este e-mail.", not_store_user: "Este e-mail não é de um usuário de loja.", erro: "Só o administrador pode liberar filiais." };
  // Totals are summed in the database: the API caps lists at 1000 rows, which made big stores look smaller.
  const [{ data: controls }, { data: money, error: moneyError }, { data: blockHistory }, { data: monthly }] = await Promise.all([
    client.from("store_controls").select("unblocked_until, unblock_reason, internal_notes, updated_at").eq("store_id", id).maybeSingle(),
    client.rpc("store_money_summary", { p_store_id: id }).maybeSingle<{ sale_count: number; sold_cents: number; open_count: number; open_cents: number; overdue_cents: number; paid_out_cents: number; to_pay_cents: number }>(),
    client.from("audit_events").select("event_type, details, created_at").eq("store_id", id).in("event_type", ["store.unblocked", "store.unblock_ended", "store.status_changed", "fee.paid", "fee.paid_manual"]).order("created_at", { ascending: false }).limit(20),
    client.rpc("operator_monthly_series", { p_months: 12, p_store_id: id }),
  ]);
  const openCents = Number(money?.open_cents ?? 0), overdueCents = Number(money?.overdue_cents ?? 0), soldCents = Number(money?.sold_cents ?? 0);
  const paidOut = Number(money?.paid_out_cents ?? 0), toPay = Number(money?.to_pay_cents ?? 0);
  const storeMonths = ((monthly ?? []) as { month: string; sold_cents: number; overdue_cents: number }[]).map((row) => ({ key: row.month, label: new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${row.month.slice(0, 10)}T12:00:00Z`)).replace(".", ""), sold: Number(row.sold_cents), overdue: Number(row.overdue_cents) }));
  const unblockActive = Boolean(controls?.unblocked_until && controls.unblocked_until >= today);
  const lastFee = (fees ?? [])[0];
  // Billing starts after the free period (registration date in Brazil time + trial days).
  const billingStart = addDays(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(store.created_at)), Number(billing?.trial_days ?? 30));
  const feePixActive = Boolean(openFee?.pix_copy_paste) && isFutureInstant(openFee?.charge_expires_at);

  // Operator-only RPC; the admin key is not used to render this page.
  const { data: emails, error: emailError } = (memberships ?? []).length
    ? await client.rpc("store_member_emails", { p_store_id: store.id })
    : { data: [], error: null };
  const emailById = new Map(((emails ?? []) as { user_id: string; email: string }[]).map((row) => [row.user_id, row.email]));
  const userLookupFailed = Boolean(emailError);
  const networkCandidates = (memberships ?? []).filter((item) => item.role === "store_admin" && item.active && emailById.has(item.user_id));
  const canSetNetworkAdmin = store.active && !branchesError && (branches ?? []).some((branch) => branch.active) && networkCandidates.length > 0;

  const messages: Record<string, string> = {
    configuracao: "Convites não estão disponíveis no momento. Fale com o suporte técnico.",
    email: "Não foi possível enviar o convite por e-mail. Tente novamente em instantes.",
    "outra-loja": "Este usuário já pertence a outra loja ou é operador.",
    convite: "Não foi possível atribuir o acesso. Confira o e-mail e tente novamente.",
    usuario: "Não foi possível atualizar o acesso desse usuário.",
    loja: "Não foi possível atualizar o status da loja.",
    "motivo-status": "Informe o motivo da suspensão (5 a 300 caracteres).",
    repasse: "Confira a conta de recebimento: informe o WalletId de uma conta Asaas vinculada, ou a chave Pix e o tipo da chave.",
  };
  const errorMessage = query.erro && Object.hasOwn(messages, query.erro) ? messages[query.erro] : undefined;
  // Settings actions come back with a result flag: open the settings tab so the result is next to the form.
  const settingsResult = ["convite", "criada", "usuario", "repasse", "desbloqueio", "notas", "cadastro", "credenciamento", "filial", "condicoes", "sessoes", "loja", "erro"].some((key) => query[key as keyof typeof query]);
  const tab = query.aba === "clientes" || query.aba === "historico" || query.aba === "config" ? query.aba : settingsResult ? "config" : "visao";
  const [{ data: portfolios, error: portfolioError }, { data: signupInvite, error: signupInviteError }] = tab === "config" && canAdmin
    ? await Promise.all([client.rpc("store_credit_portfolios", { p_store_ids: [id] }),
      store.active ? client.rpc("operator_store_signup_invitation", { p_store_id: id }) : { data: null, error: null }])
    : [{ data: null, error: null }, { data: null, error: null }];
  const signupInviteState = signupInvite && typeof signupInvite === "object" && !Array.isArray(signupInvite) ? signupInvite.state : null;
  const signupInviteEmail = signupInvite && typeof signupInvite === "object" && !Array.isArray(signupInvite) && typeof signupInvite.email === "string" ? signupInvite.email : null;
  const signupInviteFeedback: Record<string, string> = {
    enviado: "Convite solicitado ao serviço de acesso. O responsável pode conferir a caixa de entrada e o spam.",
    vinculado: "A conta confirmada foi vinculada. O responsável pode entrar com o e-mail do cadastro.",
    active: "O responsável já confirmou o e-mail. Ele pode entrar ou solicitar uma nova senha.",
    conflict: "O e-mail já tem um vínculo diferente ou desativado. Confira os acessos antes de enviar.",
    cooldown: "Já houve uma tentativa recente. Aguarde dois minutos e confira o e-mail antes de reenviar.",
    erro: "O envio ou vínculo não pôde ser confirmado. Confira o cadastro e tente novamente.",
  };
  const portfolio = portfolios?.[0];
  const customerPage = Math.max(1, Math.min(Number(query.pagina) || 1, 100000));
  const voltar = storeDirectoryQuery(query.voltar);
  const tabHref = (name: string) => operatorStoreHref(store.id, { aba: name === "visao" ? undefined : name, voltar });
  const editHref = operatorStoreRegistrationHref(store.id, voltar);
  const inviteParams = new URLSearchParams({ ver: "links", matriz: id });
  if (voltar !== undefined) inviteParams.set("voltar", voltar);
  const inviteHref = canAdmin && canInviteStoreBranch(store) ? `/operador/lojas/cadastros?${inviteParams}#novo-link` : undefined;
  const parentHref = parentStore ? operatorStoreHref(parentStore.id, { voltar }, "#rede") : undefined;

  const initials = store.name.split(/\s+/).filter(Boolean).slice(0, 2).map((word: string) => word[0]).join("").toUpperCase();
  const contactPhone = phoneDigits(registration?.responsible_phone ?? registration?.whatsapp ?? registration?.phone);
  // Sales in the last 30 days: a failed count must never raise the "no sales" alert, so it counts as "has sales".
  const { count: recentSales, error: recentSalesError } = await client.from("sales").select("id", { count: "exact", head: true }).eq("store_id", id).in("status", ["active", "paid"]).gte("created_at", `${addDays(today, -30)}T00:00:00-03:00`);
  const alerts = storeAlerts({ active: store.active, blocked: typeof blocked === "boolean" ? blocked : null, hasPayout: Boolean(store.payout_destination), missingFields: missing.length, openCents, overdueCents, sold30Cents: recentSalesError || recentSales ? 1 : 0, createdOn: store.created_at.slice(0, 10), today });
  const level = storeHealthLevel(alerts);
  const fix: Record<string, [string, string] | null> = {
    inactive: canAdmin ? [`${tabHref("config")}#status`, "Reativar"] : null,
    blocked: [`${tabHref("config")}#mensalidade`, "Ver mensalidade"],
    no_payout: [`${tabHref("config")}#conta`, canAdmin ? "Configurar recebimento" : "Ver conta de recebimento"],
    incomplete: canAdmin ? [editHref, "Completar cadastro"] : null,
    overdue: [`/operador/cobrancas?loja=${store.id}`, "Ver cobranças"],
    overdue_high: [`/operador/cobrancas?loja=${store.id}`, "Ver cobranças"],
    no_sales: [`/operador/suporte?loja=${store.id}#novo`, "Falar com a loja"],
  };
  const statusLabel = !store.active ? "Suspensa" : blocked === true ? "Bloqueada: adesão em atraso" : "Ativa";
  const overdueFee = openFee && openFee.due_on < today && !(blocked === true && openFee.kind === "setup");
  const storeLocation = [registration?.segment ? (registration.segment === "outro" ? registration.segment_other ?? "Outro" : STORE_SEGMENTS[registration.segment] ?? registration.segment) : null, registration?.city ? [registration.city, registration.state].filter(Boolean).join("/") : null].filter(Boolean).join(" · ");
  const feeCard = (
      <section className={`ob-card${openFee ? " fc-fee-open" : ""}`} id="mensalidade">
        <h2>Taxa de adesão e mensalidade</h2>
        {(fees ?? []).length === 0 && <p>Período grátis até {formatDay(billingStart)}. Nesse dia vencem a taxa de adesão ({formatCents(Number(billing?.setup_fee_cents ?? 9990))}) e a primeira mensalidade ({formatCents(Number(billing?.monthly_fee_cents ?? 9990))}).</p>}
        {openFeeError && <ErrorNote retry>Não foi possível consultar a mensalidade em aberto.</ErrorNote>}
        {(fees ?? []).length > 0 && !openFee && !openFeeError && <p>Nada em aberto.{lastFee ? ` Última cobrança: ${feeTitle(lastFee.kind, lastFee.reference_month)} (${FEE_STATUS[lastFee.status]?.label ?? lastFee.status}).` : ""}</p>}
        {openFee && <>
          <p>{feeTitle(openFee.kind, openFee.reference_month)} · {formatCents(Number(openFee.amount_cents))} · vence em {formatDay(openFee.due_on)}</p>
          {feePixActive ? <div className="pix-box">
            <label htmlFor="store-fee-pix">Pix copia e cola (envie à loja)</label>
            <textarea id="store-fee-pix" readOnly value={openFee.pix_copy_paste!} rows={3} />
            <div className="inline-actions"><CopyButton value={openFee.pix_copy_paste!} label="Copiar Pix" /><small className="text-muted">Válido até {formatDateTime(openFee.charge_expires_at!)}</small></div>
          </div> : !canFinance ? <p className="status-explainer">Só o financeiro ou um administrador gera o Pix.</p> : <form action={createStoreFeeCharge}><input type="hidden" name="fee_id" value={openFee.id} /><button className="button-primary w-full" type="submit">{openFee.charge_id ? "Gerar novo Pix" : "Gerar Pix da mensalidade"}</button></form>}
        </>}
        <a href={`/operador/mensalidades?loja=${store.id}&filtro=todas`} className="table-link mt-2 inline-block action-control">Ver todas as mensalidades da loja</a>
      </section>
  );

  return <div className="page-content ob-page fc-page">
      <Link className="ob-btn fc-back" href={storeDirectoryHref(voltar, store.id)}><ArrowLeft size={15} aria-hidden="true" /> Voltar às lojas</Link>
      <header className="ob-card ob-dark fc-head om-rise">
        <span className="fc-avatar" aria-hidden="true">{initials}</span>
        <div className="fc-id">
          <h1>{store.name}</h1>
          <div className="fc-meta">
            <span className={`status-pill ${!store.active || blocked === true ? "status-declined" : "status-approved"}`}>{statusLabel}</span>
            {storeLocation && <p className="ob-label">{storeLocation}</p>}
          </div>
          {parentStore && parentHref && <p className="ob-label">Filial de <Link className="table-link" href={parentHref}>{parentStore.name}</Link> · Recebimento na chave Pix da matriz</p>}
        </div>
        <details className="fc-contact">
          <summary className="ob-btn">Contato</summary>
          <div className="fc-contact-body">
            <p className="ob-label">{registration?.responsible_name ?? "Responsável não informado"}</p>
            {contactPhone ? <div className="ob-acts"><a className="ob-btn" href={`tel:+${contactPhone}`}><Phone size={14} aria-hidden="true" />Ligar</a><a className="ob-btn" href={`https://wa.me/${contactPhone}`} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden="true" />WhatsApp</a></div> : <p className="ob-quiet">Sem celular cadastrado.{canAdmin && <> <Link href={editHref}>Completar cadastro</Link></>}</p>}
            <Link className="ob-btn" href={`/operador/suporte?loja=${store.id}#novo`}>Abrir chamado</Link>
          </div>
        </details>
      </header>
      <div className="fc-bar">
        <nav className="ob-chips" aria-label="Seções da loja">
          {([["visao", "Visão geral"], ["clientes", "Clientes"], ["historico", "Histórico"], ["config", "Configurações"]] as const).map(([name, label]) => <Link key={name} className="ob-chip" href={tabHref(name)} aria-current={tab === name ? "page" : undefined}>{label}</Link>)}
        </nav>
      </div>
      {query.erro === "documento" && <div className="form-error" role="alert">Loja desativada. A exclusão do cartão CNPJ ainda precisa ser confirmada; refaça a limpeza em <Link className="font-bold underline" href="/operador/lojas/cadastros">Cadastros de lojas</Link>.</div>}
      {query.criada && query.convite && <div className="info-banner" role="status">Loja aprovada e acesso vinculado. O responsável entra com o e-mail do cadastro. No primeiro acesso, use o convite para criar a senha. {query.pix === "1" ? "A chave Pix informada no cadastro já é a conta de recebimento das antecipações." : <>Confira a <a className="underline" href={`${tabHref("config")}#conta`}>conta de recebimento das antecipações</a>.</>}</div>}
      {query.pix === "erro" && <div className="form-error" role="alert">A chave Pix do cadastro não foi aceita como conta de recebimento. Confira e cadastre em Configurações.</div>}
      {query.pix === "pendente" && <div className="form-error" role="alert">A titularidade da chave Pix do cadastro ficou pendente. O recebimento por essa chave ainda está indisponível.</div>}
      {query.criada && query.unidade && <div className="info-banner" role="status">Unidade aprovada e vinculada ao acesso do dono, sem convite novo. {query.pix === "1" ? "A chave Pix do cadastro já é a conta de recebimento." : "Cadastre a conta de recebimento das antecipações."} A cobrança (taxa de adesão e mensalidade) segue a data de início desta unidade, sem alterar as outras.</div>}
      {query.criada && !query.convite && !query.unidade && <div className="info-banner" role="status">Loja cadastrada. Confira o <a className="underline" href="#convite-do-cadastro">acesso do responsável cadastrado</a>{query.pix !== "1" && <> e a <a className="underline" href="#conta">conta de recebimento</a></>}.</div>}
      {query.convite && !query.criada && <div className="info-banner" role="status">Acesso atribuído. Se a pessoa ainda não tinha conta ou ainda não aceitou o convite anterior, ela recebe um e-mail de convite para criar a senha.</div>}
      {query.loja && <div className="info-banner">Status da loja atualizado.</div>}
      {query.usuario && <div className="info-banner">Acesso do usuário atualizado.</div>}
      {query.cadastro && <div className="info-banner" role="status">Cadastro da loja atualizado.</div>}
      {query.desbloqueio && <div className="info-banner" role="status">{query.desbloqueio === "fim" ? "Desbloqueio temporário encerrado." : "Loja desbloqueada temporariamente. Ela volta a operar até a data informada."}</div>}
      {query.notas && <div className="info-banner" role="status">Notas internas salvas.</div>}
      {query.erro === "desbloqueio" && <div className="form-error" role="alert">Informe uma data entre hoje e 30 dias e o motivo do desbloqueio.</div>}
      {tab === "visao" && <div className="fc-overview">
          <section className={`ob-card fc-health is-${level}`} aria-labelledby="fc-health-title">
            <h2 id="fc-health-title">Pendências da loja</h2>
            {!alerts.length && !overdueFee && !openFeeError && !moneyError && <p className="ob-quiet">Nenhuma pendência registrada.</p>}
            {(alerts.length > 0 || overdueFee) && <ul className="fc-alerts">
              {alerts.map((alert) => <li key={alert.key} className={`is-${alert.tone}`}><span><b>{alert.label}</b>{alert.key === "incomplete" && missing.length > 0 && <small>Falta: {missing.join(", ")}.</small>}{alert.key === "no_payout" && <small>As antecipações aguardam uma conta de recebimento.</small>}</span>{fix[alert.key] && <Link className="ob-chip" href={fix[alert.key]![0]}>{fix[alert.key]![1]}</Link>}</li>)}
              {overdueFee && <li className="is-bad"><span><b>{openFee.kind === "setup" ? "Taxa de adesão em atraso" : "Mensalidade em atraso"}</b><small>{formatCents(Number(openFee.amount_cents))} · Venceu em {formatDay(openFee.due_on)}</small></span><Link className="ob-chip" href={`${tabHref("config")}#mensalidade`}>Ver fatura</Link></li>}
            </ul>}
            {openFeeError && <ErrorNote retry>Não foi possível consultar a mensalidade em aberto.</ErrorNote>}
            {moneyError && <ErrorNote retry>Não foi possível consultar os dados da carteira.</ErrorNote>}
          </section>
          {(branchesError || Boolean(branches?.length)) && <section id="rede" className="ob-card" aria-labelledby="fc-branches-title">
            <div className="ob-head"><h2 id="fc-branches-title">Filiais {branches?.length ? `(${branches.length})` : ""}</h2>
              {inviteHref && <Link className="ob-btn" href={inviteHref}>Convidar filial</Link>}
            </div>
            {branchesError ? <ErrorNote retry>Não foi possível consultar as filiais.</ErrorNote> : <ul className="ob-list">
              {(branches ?? []).map(branch => {
                const address = [branch.address_line, branch.address_number].filter(Boolean).join(", ") || branch.slug;
                const place = [branch.city, branch.state].filter(Boolean).join("/");
                return <li key={branch.id}><Link href={operatorStoreHref(branch.id, { voltar })}>
                  <span className="ob-txt"><strong>{branch.name}</strong><small>{[address, place].filter(Boolean).join(" · ")}</small></span>
                  <span className={`status-pill ${branch.active ? "status-approved" : "status-declined"}`}>{branch.active ? "Ativa" : "Suspensa"}</span>
                </Link></li>;
              })}
            </ul>}
          </section>}
          <details className="ob-card fc-more">
            <summary>Indicadores e gráficos</summary>
            <div className="fc-more-content">
              {!moneyError && (() => {
                const health = openCents ? Math.max(0, 1 - overdueCents / openCents) : 1;
                return <RingChart title="Carteira em dia" caption="Parte da carteira sem atraso" share={health} center={`${Math.round(health * 100)}%`} centerLabel="em dia" rows={[
                  { label: "Carteira em aberto", display: formatCents(openCents), tone: "solid" },
                  { label: "Vencido", display: formatCents(overdueCents), tone: overdueCents ? "bad" : "hollow" },
                  { label: "Vendas ativas", display: String(Number(money?.sale_count ?? 0)), tone: "hollow" },
                ]} />;
              })()}
              <LineChart title="Vendido por mês" caption={moneyError ? "Vendas da loja" : `${formatCents(soldCents)} no total`} legend="Vendido" points={storeMonths.map((row) => ({ key: row.key, label: row.label, value: row.sold, display: formatCents(row.sold) }))} />
              {!moneyError && <SegmentBar title="Antecipações da loja" parts={[
                { label: "Já antecipado", value: paidOut, display: formatCents(paidOut), color: "var(--chart-2)" },
                { label: "A enviar", value: toPay, display: formatCents(toPay), color: "var(--chart-3)" },
              ]} />}
              <MonthBars title="Vencido por mês" caption="Parcelas em aberto, pelo mês em que venceram" points={storeMonths.map((row) => ({ key: row.key, label: row.label, value: row.overdue, display: formatCents(row.overdue) }))} />
            </div>
          </details>
          {/* Internal notes carry agreements and alerts: shown to whoever opens the store; edited in Configurações. */}
          {controls?.internal_notes?.trim() && <section className="ob-card" aria-labelledby="fc-notes-title">
            <div className="ob-head"><div><h2 id="fc-notes-title">Notas internas</h2><p>Visíveis só para a CredMaisPay.{controls.updated_at ? ` Atualizado em ${formatDateTime(controls.updated_at)}.` : ""}</p></div><Link className="ob-chip" href={`${tabHref("config")}#notas`}>Editar</Link></div>
            <p className="whitespace-pre-line break-words">{controls.internal_notes}</p>
          </section>}
          <details className="ob-card fc-more">
            <summary>Atalhos desta loja</summary>
            <nav className="ob-chips" aria-label="Atalhos desta loja">
              {inviteHref && !branches?.length && !branchesError && <Link className="ob-chip" href={inviteHref}>Convidar filial</Link>}
              {([[`/operador/solicitacoes?loja=${store.id}`, "Solicitações"], [`/operador/fila?loja=${store.id}`, "Fila de análise"], [`/operador/cobrancas?loja=${store.id}`, "Cobranças"], [`/operador/repasses?loja=${store.id}`, "Antecipações"], [`/operador/mensalidades?loja=${store.id}&filtro=todas`, "Mensalidades"]] as const).map(([href, title]) => <Link key={href} className="ob-chip" href={href}>{title}</Link>)}
            </nav>
          </details>
      </div>}
      {tab === "clientes" && <section className="ob-card"><StoreCustomers client={client} storeId={store.id} search={searchTerm(query, "q", 80)} page={customerPage} voltar={voltar} /></section>}
      {tab === "historico" && <div className="fc-grid is-even">
        <section className="ob-card"><div className="ob-head"><div><h2>Atividade da loja</h2><p>Solicitações, vendas, acessos e alterações nesta loja, do mais recente ao mais antigo.</p></div></div>
          {(!activity || activity.length === 0) ? <p className="ob-quiet">Nenhum evento registrado.</p>
            : <ol className="fc-timeline">{activity.map((event, index) => <li key={`${event.event_type}-${index}`}><strong>{AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}</strong><small>{formatDateTime(event.created_at)}</small></li>)}</ol>}
        </section>
        <section className="ob-card"><div className="ob-head"><div><h2>Bloqueio e status</h2><p>Suspensões, bloqueios e mensalidades pagas, com o motivo quando houve.</p></div></div>
          {(blockHistory ?? []).length === 0 ? <p className="ob-quiet">Nenhuma suspensão, bloqueio ou pagamento de mensalidade registrado.</p>
            : <ol className="fc-timeline">{(blockHistory ?? []).map((event, index) => <li key={`${event.event_type}-${index}`}><strong>{AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}</strong><small>{formatDateTime(event.created_at)}</small>{typeof event.details?.reason === "string" && <span>{event.details.reason}</span>}</li>)}</ol>}
        </section>
      </div>}
      {errorMessage && query.erro !== "repasse" && <div className="form-error mb-4" role="alert">{errorMessage}</div>}
      {query.condicoes && <div className="info-banner" role="status">Condições da loja salvas. A comissão vale para as próximas vendas; a mensalidade, a partir de hoje.</div>}
      {query.erro === "condicoes" && <div className="form-error mb-4" role="alert">Confira a comissão (0% a 100%, até duas casas) e a mensalidade em reais. Deixe vazio para usar o padrão.</div>}
      {query.sessoes && <div className="info-banner" role="status">Sessões encerradas. A pessoa precisa entrar de novo em até cerca de 1 hora (o acesso já aberto vale até expirar).</div>}
      {query.erro === "sessoes" && <div className="form-error mb-4" role="alert">Não foi possível encerrar as sessões.</div>}

      {tab === "config" && <>
      <nav className="ob-chips fc-jump" aria-label="Ir para a seção">{([["conta", "Conta de recebimento"], ["condicoes", "Condições"], ["carteira", "Teto da carteira"], ["mensalidade", "Mensalidade"], ["usuarios", "Usuários"], ["cadastro", "Dados cadastrais"], ["credenciamento", "Credenciamento"], ["filiais", "Acessos externos"], ["notas", "Notas"], ["status", "Status"]] as const).filter(([anchor]) => anchor !== "carteira" || canAdmin).map(([anchor, label]) => <a key={anchor} className="ob-chip" href={`#${anchor}`}>{label}</a>)}</nav>
      <div className="detail-main store-detail-layout fc-config">
        <div className="grid gap-3">
          {canAdmin && (signupInviteState || signupInviteError || query.reenvio) && <section className="detail-card" id="convite-do-cadastro">
            <div className="form-panel-heading"><span className="form-step"><UserPlus size={15} /></span><div><h2>Acesso do responsável cadastrado</h2>
              {signupInviteEmail && <p>E-mail aprovado no cadastro <strong>{signupInviteEmail}</strong></p>}</div></div>
            {query.reenvio && Object.hasOwn(signupInviteFeedback, query.reenvio) && <p role="status" className="status-explainer">{signupInviteFeedback[query.reenvio]}</p>}
            {signupInviteError ? <ErrorNote retry>Não foi possível conferir a situação do convite.</ErrorNote>
              : signupInviteState === "pending" || signupInviteState === "link" ? <form action={resendApprovedStoreInvite} className="decision-form">
                <input type="hidden" name="store_id" value={store.id} />
                <SettingsSubmitButton type="submit" className="button-secondary" pendingLabel="Verificando acesso…">{signupInviteState === "link" ? "Vincular conta do responsável" : "Reenviar convite"}</SettingsSubmitButton>
              </form> : !query.reenvio && (signupInviteState === "active" || signupInviteState === "conflict") && <p className="status-explainer">{signupInviteFeedback[signupInviteState]}</p>}
          </section>}
          <section className="detail-card">
            <div className="form-panel-heading"><span className="form-step"><UserPlus size={15} /></span><div><h2>Convidar usuário</h2><p>Para alguém que já acessa outra loja, use “Acesso de usuários de outras lojas”.</p></div></div>
            {!canAdmin ? <p className="status-explainer">Só administradores convidam usuários.</p> : !store.active ? <p className="decision-reason">Ative esta loja antes de convidar usuários.</p> : <form action={inviteStoreMember} className="decision-form">
              <input type="hidden" name="store_id" value={store.id} />
              <div className="form-field"><label htmlFor="member-email">E-mail da pessoa</label><input id="member-email" name="email" type="email" required placeholder="pessoa@sualoja.com.br" /></div>
              <div className="form-field"><label htmlFor="member-role">Acesso</label><select id="member-role" name="role" defaultValue="store_admin"><option value="store_admin">Responsável da loja</option><option value="store_staff">Funcionário</option></select></div>
              <button className="button-primary" type="submit">Enviar convite</button>
            </form>}
            <p className="status-explainer">A pessoa recebe um e-mail para criar a senha. Quem já tem conta só ganha o acesso a esta loja.</p>
          </section>

          <section className="detail-card" id="usuarios">
            <div className="panel-header !p-0 !pb-3"><div><h2>Usuários da loja</h2><p>O acesso é revogado imediatamente quando desativado.</p></div><span className="count-pill">{memberships?.length ?? 0}</span></div>
            {userLookupFailed && <p className="decision-reason mb-3">Não foi possível consultar os e-mails dos usuários agora.</p>}
            {!memberships?.length && <p className="empty-state !py-8">Ainda não há usuários vinculados.</p>}
            <div className="member-list">{(memberships ?? []).map((membership) => <div className="member-row member-row-has-actions" key={membership.user_id}>
              <span className="member-avatar">{(emailById.get(membership.user_id) ?? "U").slice(0, 1).toUpperCase()}</span>
              <span className="member-main"><strong>{emailById.get(membership.user_id) ?? membership.user_id}</strong><small>{membership.role === "store_admin" ? "Responsável da loja" : "Funcionário"}</small></span>
              <span className={`status-pill ${membership.active ? "status-approved" : "status-declined"}`}>{membership.active ? "Ativo" : "Desativado"}</span>
              <div className="member-actions">
              {membership.active ? <ConfirmAction action={setStoreMemberActive} hidden={{ store_id: store.id, user_id: membership.user_id, active: "false" }} label="Desativar" warning="O acesso desta pessoa é bloqueado na hora." confirmLabel="Confirmo a desativação" /> : <form action={setStoreMemberActive}><input type="hidden" name="store_id" value={store.id} /><input type="hidden" name="user_id" value={membership.user_id} /><input type="hidden" name="active" value="true" /><button className="button-secondary !min-h-8 !px-3" type="submit">Reativar</button></form>}
              {canAdmin && membership.active && <ConfirmAction action={endUserSessions} hidden={{ user_id: membership.user_id, return_to: `/operador/lojas/${store.id}` }} label="Encerrar sessões" warning="Desconecta a pessoa em todos os aparelhos. Ela precisa entrar de novo em até cerca de 1 hora." confirmLabel="Confirmo o encerramento" />}
              </div>
            </div>)}</div>
          </section>
          {registration && <section className="detail-card" id="cadastro">
            <div className="flex flex-wrap items-start justify-between gap-2"><div><h2>Dados cadastrais</h2><p className="mt-1 text-[11px] text-muted">{registration.person_type === "pf" ? "Pessoa física" : "Pessoa jurídica"}{registration.segment ? ` · ${registration.segment === "outro" ? registration.segment_other ?? "Outro" : STORE_SEGMENTS[registration.segment] ?? registration.segment}` : ""}</p></div>{canAdmin && <Link className="button-secondary" href={editHref}>Editar cadastro</Link>}</div>
            <div className="detail-data-grid mt-3">
              <Data label={registration.person_type === "pf" ? "CPF do titular" : "CNPJ"} value={registration.person_type === "pf" ? (registration.owner_cpf ? formatCpf(registration.owner_cpf) : "—") : (registration.cnpj ? fmtCnpj(registration.cnpj) : "—")} />
              <Data label={registration.person_type === "pf" ? "Titular" : "Razão social"} value={registration.legal_name ?? "—"} />
              <Data label="Inscrição estadual" value={registration.state_registration ?? "—"} />
              <Data label="Início das atividades" value={registration.opening_date ? formatDay(registration.opening_date) : "—"} />
              <Data label="Faturamento mensal" value={registration.monthly_revenue_cents == null ? "—" : formatCents(Number(registration.monthly_revenue_cents))} />
              <Data label="Responsável" value={registration.responsible_name ?? "—"} />
              <Data label="CPF do responsável" value={registration.responsible_cpf ? formatCpf(registration.responsible_cpf) : "—"} />
              <Data label="Celular do responsável" value={fmtPhone(registration.responsible_phone)} />
              <Data label="E-mail do responsável" value={registration.responsible_email ?? "—"} />
              <Data label="Telefone da loja" value={registration.phone ?? "—"} />
              <Data label="WhatsApp" value={fmtPhone(registration.whatsapp)} />
              <Data label="E-mail da loja" value={registration.email ?? "—"} />
              <Data label="Site / Instagram" value={registration.website ?? "—"} />
              <Data label="Endereço" value={[registration.address_line, registration.address_number, registration.address_complement].filter(Boolean).join(", ") || "—"} />
              <Data label="Bairro / cidade" value={[registration.neighborhood, registration.city && `${registration.city}/${registration.state ?? ""}`].filter(Boolean).join(" · ") || "—"} />
              <Data label="CEP" value={registration.postal_code ? registration.postal_code.replace(/^(\d{5})(\d{3})$/, "$1-$2") : "—"} />
            </div>
          </section>}
          <section className="detail-card" id="credenciamento">
            <h2>Credenciamento</h2><p>Checklist da entrada da loja no crediário.{query.credenciamento ? " Salvo." : ""}</p>
            <StoreOnboardingProgress storeId={store.id} />
            <form action={saveOnboarding} className="decision-form">
              <input type="hidden" name="store_id" value={id} />
              {([["contrato", "Contrato da loja assinado"], ["documentos", "Documentos da loja conferidos (CNPJ, sócios)"], ["dados_bancarios", "Revisão manual dos dados bancários"], ["treinamento", "Equipe treinada"], ["material", "Material de divulgação entregue"], ["visita", "Visita à loja feita"]] as const).map(([key, label]) => <label key={key} className="cancel-confirm"><input type="checkbox" name={`item_${key}`} value="yes" defaultChecked={Boolean((onboarding?.items as Record<string, boolean> | undefined)?.[key])} /> {label}</label>)}
              <textarea name="notes" rows={2} maxLength={2000} defaultValue={onboarding?.notes ?? ""} placeholder="Observações" />
              <button className="button-secondary" type="submit">Salvar checklist</button>
            </form>
            <p className="status-explainer">Equipe: {new Set((terms ?? []).map((row) => row.user_id)).size} aceitaram o termo · {new Set((training ?? []).map((row) => row.user_id)).size} fizeram treinamento ({(training ?? []).length} módulo(s)).{(nps ?? []).length ? ` Satisfação (0–10): ${(nps ?? []).map((row) => row.score).join(", ")}.` : ""}</p>
            {query.prova === "conferida" && <p className="info-banner" role="status">Conferência registrada.</p>}
            {query.prova === "abrir" && <ErrorNote>Abra o arquivo antes de registrar a conferência.</ErrorNote>}
            {query.prova === "motivo" && <ErrorNote>Informe o motivo da recusa.</ErrorNote>}
            {(query.prova === "erro" || termProofs.error) && <ErrorNote>Não foi possível consultar ou conferir os documentos de representação.</ErrorNote>}
            {Boolean(termProofs.data?.length) && <div className="mt-3">
              <h3>Poderes de representação</h3>
              {termProofs.data?.map(proof => <div className="mt-3" key={proof.id}>
                <p>{proof.kind === "contrato_social" ? "Contrato social" : proof.kind === "ccmei" ? "Certificado do MEI" : "Procuração"} · {formatDateTime(proof.created_at)} · {proof.status === "pending" ? "Em conferência" : proof.status === "approved" ? "Conferido" : "Recusado"}</p>
                <a className="button-secondary" href={`/api/operador/lojas/poderes/${proof.id}`} target="_blank" rel="noreferrer">Abrir documento</a>
                {proof.status === "pending" && <form action={reviewStoreTermsRepresentation} className="decision-form">
                  <input type="hidden" name="store_id" value={id} /><input type="hidden" name="proof_id" value={proof.id} />
                  <div className="form-field"><label htmlFor={`review-proof-${proof.id}`}>Motivo, caso recuse</label><input id={`review-proof-${proof.id}`} name="review_note" maxLength={500} /></div>
                  <div className="inline-actions"><SettingsSubmitButton name="decision" value="approve" className="button-primary">Confirmar poderes</SettingsSubmitButton>
                    <SettingsSubmitButton name="decision" value="reject" className="button-secondary">Recusar documento</SettingsSubmitButton></div>
                </form>}
              </div>)}
            </div>}
            {termAcceptances.error && <ErrorNote>Não foi possível consultar os aceites do credenciamento.</ErrorNote>}
            {Boolean(termAcceptances.data?.length) && <div className="mt-3">
              <h3>Aceites recentes</h3>
              <ul className="is-list">{termAcceptances.data?.map(item => <li className="action-item" key={item.id}>
                <div><strong>Versão {item.document_version}</strong><small>Aceita em {formatDateTime(item.accepted_at)}</small></div>
                <a className="button-secondary" href={`/api/contratos-loja/${item.id}`} download>Baixar PDF</a>
              </li>)}</ul>
            </div>}
          </section>
          {canAdmin && !store.parent_store_id && (networkAdmin.data || (branches ?? []).length > 0) && (
            <section className="detail-card" id="gestao-da-rede">
              <h2>Administração da matriz e filiais</h2>
              <p>Conceda à conta responsável da matriz a visão consolidada e a gestão de equipe das filiais vinculadas.</p>
              {query.rede && <p role="status" className={query.rede === "erro" ? "form-error" : "info-banner"}>
                {query.rede === "ativada" ? "Administração da rede ativada." : query.rede === "desativada" ? "Administração da rede desativada." : "Não foi possível alterar a administração da rede."}
              </p>}
              {networkAdmin.error ? <p className="form-error" role="alert">Não foi possível consultar a conta responsável pela rede.</p> : <>
                {networkAdmin.data && <p>Conta autorizada <strong>{emailById.get(String(networkAdmin.data)) ?? "Conta da matriz"}</strong></p>}
                {canSetNetworkAdmin && <form action={setStoreNetworkAdmin} className="target-form">
                  <input type="hidden" name="store_id" value={id} />
                  <label htmlFor="network-admin">Conta da matriz</label>
                  <select id="network-admin" name="user_id" defaultValue={String(networkAdmin.data ?? "")} required>
                    <option value="">Escolha uma conta</option>
                    {networkCandidates.map((member) => <option key={member.user_id} value={member.user_id}>{emailById.get(member.user_id)}</option>)}
                  </select>
                  <button className="button-secondary" type="submit">Salvar administração da rede</button>
                </form>}
                {networkAdmin.data && <ConfirmAction action={setStoreNetworkAdmin} hidden={{ store_id: id, remove: "yes" }} label="Desativar gestão da rede"
                  warning="A conta da matriz perde a administração herdada das filiais." confirmLabel="Confirmo a desativação" />}
              </>}
            </section>
          )}
          <section className="detail-card" id="filiais">
            <h2>Acesso de usuários de outras lojas</h2><p>Dono ou gerente de mais de uma loja: libere esta loja para o usuário dele. Ele troca de loja em “Minha conta”.</p>
            {query.filial && <p className={query.filial === "ok" || query.filial === "removida" ? "info-banner" : "form-error"} role="status">{BRANCH_MESSAGES[query.filial] ?? "Não foi possível salvar."}</p>}
            <ul className="action-list">{branchLinks.map((link) => <li key={link.user_id} className="action-item"><div className="min-w-0"><strong>{link.email}</strong><small>{link.role === "store_admin" ? "Responsável" : "Funcionário"} · usando agora: {link.current_store ?? "—"}</small></div>
              {canAdmin && <ConfirmAction action={revokeBranchAccess} hidden={{ store_id: id, user_id: link.user_id }} label="Remover" warning="O usuário perde o acesso a esta loja." confirmLabel="Confirmo a remoção do acesso" />}</li>)}</ul>
            {!canAdmin ? <p className="status-explainer">Só administradores liberam ou removem acessos.</p> : <form action={grantBranchAccess} className="target-form mt-2"><input type="hidden" name="store_id" value={id} />
              <input name="email" type="email" required placeholder="E-mail do usuário de outra loja" aria-label="E-mail" />
              <select name="role" defaultValue="store_admin" aria-label="Papel nesta loja"><option value="store_admin">Responsável</option><option value="store_staff">Funcionário</option></select>
              <button className="button-secondary" type="submit">Liberar acesso</button></form>}
          </section>
          <section className="detail-card" id="notas">
            <h2>Notas internas</h2><p>Visíveis só para a CredMaisPay (combinados, contatos, alertas).{controls?.updated_at ? ` Atualizado em ${formatDateTime(controls.updated_at)}.` : ""}</p>
            <form action={saveStoreNotes} className="decision-form"><input type="hidden" name="store_id" value={store.id} />
              <div className="form-field"><label htmlFor="store-notes" className="screen-reader-only">Notas</label><textarea id="store-notes" name="notes" rows={4} maxLength={4000} defaultValue={controls?.internal_notes ?? ""} /></div>
              <div><button className="button-secondary" type="submit">Salvar notas</button></div>
            </form>
          </section>
        </div>

        <aside className="grid gap-3">
          {feeCard}
          {canAdmin && <section className="detail-card" id="carteira">
            <h2>Teto da carteira da loja</h2>
            {query.carteira && <p className="info-banner" role="status">Teto da carteira salvo.</p>}
            {query.erro === "carteira" && <ErrorNote>Não foi possível salvar o teto. Confira o valor e tente novamente.</ErrorNote>}
            <p>Compras acima do teto seguem para decisão humana.{portfolio ? ` Principal em aberto ${formatCents(portfolio.open_cents)}.` : ""}</p>
            {portfolioError ? <ErrorNote retry>Não foi possível consultar a carteira.</ErrorNote> : <form action={saveStoreCreditPortfolio} className="decision-form">
              <input type="hidden" name="store_id" value={store.id} />
              <div className="form-field"><label htmlFor="store-credit-portfolio">Teto (R$)</label>
                <input id="store-credit-portfolio" name="limit" inputMode="decimal" defaultValue={portfolio ? (portfolio.limit_cents / 100).toFixed(2).replace(".", ",") : ""} />
                <small className="form-microcopy">Deixe vazio para retirar o teto desta unidade.</small>
              </div>
              <button type="submit" className="button-primary">Salvar teto da carteira</button>
            </form>}
          </section>}
          <section className="detail-card" id="condicoes">
            <h2>Condições desta loja</h2>
            <p>Em uso: comissão {percentText(store.commission_rate_bps ?? billing?.commission_rate_bps ?? 0)}, mensalidade {(store.monthly_fee_cents ?? billing?.monthly_fee_cents) === 0 ? "R$ 0,00 (isenta)" : formatCents(Number(store.monthly_fee_cents ?? billing?.monthly_fee_cents ?? 0))} e setup {(store.setup_fee_cents ?? billing?.setup_fee_cents) === 0 ? "R$ 0,00 (isento)" : formatCents(Number(store.setup_fee_cents ?? billing?.setup_fee_cents ?? 0))}{store.monthly_fee_since ? ` (mensalidade desde ${formatDay(store.monthly_fee_since)})` : ""}. Padrão da plataforma: {percentText(billing?.commission_rate_bps ?? 0)}, {formatCents(Number(billing?.monthly_fee_cents ?? 0))} por mês e {formatCents(Number(billing?.setup_fee_cents ?? 0))} de setup.</p>
            {canAdmin ? <form action={saveStoreFees} className="decision-form">
              <input type="hidden" name="store_id" value={store.id} />
              <div className="form-field"><label htmlFor="store-commission">Comissão (%)</label><div className="percent-input"><input id="store-commission" name="commission_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={store.commission_rate_bps == null ? "" : (store.commission_rate_bps / 100).toFixed(2).replace(".", ",")} placeholder={`Padrão: ${(Number(billing?.commission_rate_bps ?? 0) / 100).toFixed(2).replace(".", ",")}`} /><span>%</span></div><small className="form-microcopy">Vazio = padrão da plataforma. Vale para as próximas vendas.</small></div>
              <div className="form-field"><label htmlFor="store-monthly-fee">Mensalidade (R$)</label><input id="store-monthly-fee" name="monthly_fee" inputMode="decimal" defaultValue={store.monthly_fee_cents == null ? "" : (Number(store.monthly_fee_cents) / 100).toFixed(2).replace(".", ",")} placeholder={`Padrão: ${(Number(billing?.monthly_fee_cents ?? 0) / 100).toFixed(2).replace(".", ",")}`} /><small className="form-microcopy">Vazio = padrão; 0 = isenta. Vale a partir de hoje.</small></div>
              <div className="form-field"><label htmlFor="store-setup-fee">Taxa de setup (R$)</label><input id="store-setup-fee" name="setup_fee" inputMode="decimal" defaultValue={store.setup_fee_cents == null ? "" : (Number(store.setup_fee_cents) / 100).toFixed(2).replace(".", ",")} placeholder={`Padrão: ${(Number(billing?.setup_fee_cents ?? 0) / 100).toFixed(2).replace(".", ",")}`} /><small className="form-microcopy">Vazio = padrão da plataforma; 0 = isenta.</small></div>
              <button className="button-primary" type="submit">Salvar condições</button>
            </form> : <p className="status-explainer">Só administradores mudam as condições da loja.</p>}
          </section>
          <section className="detail-card" id="conta">
            <h2>Conta de recebimento das antecipações</h2>
            {query.repasse && <div className="info-banner" role="status">Conta de recebimento salva.</div>}
            {query.erro === "repasse" && <ErrorNote>{messages.repasse}</ErrorNote>}
            {query.erro === "repasse-em-envio" && <ErrorNote>Há uma antecipação com segundo aval na fila de envio ou em processamento. Aguarde o resultado para alterar a conta.</ErrorNote>}
            <p>A CredMaisPay antecipa à loja o valor da venda menos a comissão, por Pix, em até 24 h após o aceite do contrato e a entrada paga.</p>
            {store.parent_store_id ? <p className="status-explainer">Esta filial recebe pela chave Pix da matriz. {parentStore && <Link className="table-link" href={operatorStoreHref(parentStore.id, { aba: "config", voltar }, "#conta")}>Ver conta de recebimento de {parentStore.name}</Link>}</p> : payoutAccountError ? <ErrorNote retry>Não foi possível consultar a conta de recebimento.</ErrorNote> : store.payout_destination ? <div className="status-explainer">
              <p>{store.payout_method === "pix" ? "Chave Pix cadastrada" : "Conta CredMaisPay cadastrada"} · ••••{store.payout_destination.slice(-4)}</p>
              <p>O responsável por administrar a loja inicia a troca no painel de antecipações da loja.</p>
              {canFinance && <Link className="table-link" href="/operador/financeiro/contas-pix">Consultar solicitações de troca</Link>}
            </div> : !canAdmin ? <p className="status-explainer">O administrador cadastra a primeira conta de recebimento.</p> : <form action={setStorePayoutDestination} className="decision-form">
              <input type="hidden" name="store_id" value={store.id} />
              {voltar !== undefined && <input type="hidden" name="voltar" value={voltar} />}
              <div className="form-field"><label htmlFor="payout-method">Forma de envio da antecipação</label><select id="payout-method" name="payout_method" defaultValue={store.payout_method ?? "transfer"}><option value="transfer">Conta Asaas vinculada (WalletId)</option><option value="pix">Pix para a chave da loja</option></select></div>
              <div className="form-field"><label htmlFor="payout-destination">WalletId Asaas ou chave Pix</label><input id="payout-destination" name="payout_destination" required minLength={2} maxLength={140} autoComplete="off" /></div>
              <div className="form-field"><label htmlFor="payout-key-type">Tipo da chave Pix</label><select id="payout-key-type" name="payout_pix_key_type" defaultValue={store.payout_pix_key_type ?? ""}><option value="">Não se aplica (transferência)</option><option value="CNPJ">CNPJ</option><option value="CPF">CPF</option><option value="EMAIL">E-mail</option><option value="PHONE">Telefone</option><option value="RANDOM">Chave aleatória</option></select><small className="form-microcopy">Obrigatório só para Pix.</small></div>
              <label className="cancel-confirm"><input type="checkbox" required /> Conferi a conta com a loja. As próximas antecipações vão para ela.</label>
              <button className="button-primary" type="submit">Salvar conta de recebimento</button>
            </form>}
          </section>
          {(blocked === true || unblockActive) && <section className={`detail-card ${unblockActive ? "" : "action-card"}`}>
            <h2>Bloqueio por taxa de adesão em atraso</h2>
            <p>{unblockActive ? `Desbloqueada temporariamente até ${formatDay(controls!.unblocked_until!)}${controls?.unblock_reason ? ` (${controls.unblock_reason})` : ""}.` : "A loja está bloqueada e só acessa Mensalidade e Suporte."}</p>
            {canFinance && <form action={setStoreUnblock} className="decision-form"><input type="hidden" name="store_id" value={store.id} />
              {!unblockActive && <><div className="form-field"><label htmlFor="unblock-until">Liberar até</label><input id="unblock-until" name="until" type="date" min={today} max={addDays(today, 30)} required /></div>
              <div className="form-field"><label htmlFor="unblock-reason">Motivo</label><input id="unblock-reason" name="reason" minLength={5} maxLength={300} required placeholder="Ex.: pagamento combinado para sexta" /></div>
              <button className="button-primary" type="submit">Desbloquear temporariamente</button></>}
              {unblockActive && <button className="button-secondary" type="submit" name="end" value="1">Encerrar desbloqueio agora</button>}
            </form>}
          </section>}
          <section className="detail-card" id="status">
            <h2>Status da loja</h2><p>{store.active ? "Usuários ativos podem entrar e operar esta loja." : "A loja está suspensa e seus usuários não podem entrar."}</p>
            {store.active && blocked === true && <p className="decision-reason mt-3" role="alert">Bloqueada: adesão em atraso. A loja só acessa a página de mensalidade até o pagamento ser confirmado (Pix, boleto ou baixa manual em Mensalidades).</p>}
            <div className="detail-data-grid"><Data label="Nome" value={store.name} /><Data label="Identificador" value={store.slug} /><Data label="Cadastrada em" value={new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" }).format(new Date(store.created_at))} /></div>
            <div className="mt-4">{!canAdmin ? <p className="status-explainer">Só administradores suspendem ou reativam lojas.</p> : store.active ? <ConfirmAction action={setStoreActive} hidden={{ store_id: store.id, active: "false" }} label="Suspender loja" warning="Todos os usuários da loja perdem o acesso até a reativação." confirmLabel="Confirmo a suspensão"><label>Motivo (fica no histórico da loja)<input name="reason" required minLength={5} maxLength={300} placeholder="Ex.: pedido do responsável, suspeita de fraude" /></label></ConfirmAction> : <form action={setStoreActive} className="decision-form"><input type="hidden" name="store_id" value={store.id} /><input type="hidden" name="active" value="true" /><div className="form-field"><label htmlFor="reactivate-reason">Motivo (opcional)</label><input id="reactivate-reason" name="reason" maxLength={300} placeholder="Ex.: pendência resolvida" /></div><div><button className="button-secondary" type="submit">Reativar loja</button></div></form>}</div>
          </section>
        </aside>
      </div></>}
  </div>;
}

function Data({ label, value }: { label: string; value: string }) { return <div className="data-item"><small>{label}</small><strong>{value}</strong></div>; }
