import { StoreCommercialAlerts } from "@/components/commercial-alerts";
import Link from "next/link";
import { IntentLink } from "@/components/intent-link";
import { ArrowRight, Banknote, Cake, Calculator, CheckCircle2, Clock3, FilePlus2, Hourglass, Search, ShoppingBag } from "lucide-react";
import { ApplicationStatus, ErrorNote, Metric } from "@/components/ui";
import { WaitTimer } from "@/components/wait-timer";
import { StorePriorityList, type StorePriorityItem } from "@/components/store/priority-list";
import { CpfLookup } from "@/components/store/cpf-lookup";
import { NextStepCard } from "@/components/store/next-step-card";
import { QueuePauseNotice } from "@/components/store/queue-pause-notice";
import { acceptStaffTerms, sendStoreNps } from "@/app/actions/wave3";
import { LineChart } from "@/components/charts";
import { MonthBars } from "@/components/month-bars";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { loadSaleContexts } from "@/lib/queries/billing";
import { loadApplicationRows, loadApprovalValidity } from "@/lib/queries/applications";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { STORE_PAYOUT_STATUS, formatCents, formatDateTime, formatDay, todayInBrazil, payoutSourceLabel } from "@/lib/ui/labels";
import "./store-dashboard.css";

/** True when the instant is older than `days` days. */
const olderThanDays = (iso: string, days: number) => Date.parse(iso) < Date.now() - days * 86_400_000;

export default async function StoreHomePage({ searchParams }: { searchParams: Promise<{ permissao?: string }> }) {
  const { client, storeId, storeName, user, membership } = await requireStore();
  // Money (payouts) only for who has the financial profile; sellers see sales and pending actions.
  const seesMoney = storeCan(membership, "financeiro");
  const noPermission = Boolean((await searchParams).permissao);
  const today = todayInBrazil();
  const todayStart = new Date(`${today}T00:00:00-03:00`).toISOString();
  // Follow-ups that waited more than 2 days (entry not paid, contract not accepted), counted from midnight.
  const twoDaysAgo = new Date(Date.parse(todayStart) - 2 * 86_400_000).toISOString();
  // Every independent read in one parallel round trip (they were 10 sequential waves).
  const [
    [{ data: announcements }, { data: announcementReads }],
    [{ data: storeInsights }, { data: benchmarkData }],
    [{ data: terms }, { data: lastNps }],
    { data: pinned },
    { count: newForms },
    [recent, actionable, inReview, completed, payoutSummary, recentPayouts, lateFees],
    { data: summaryData, error: summaryError },
    [todayApps, todayApprovals],
    [{ data: reminders, error: remindersError }, { data: entryPending, error: entryPendingError }, { data: contractPending, error: contractPendingError }, { data: birthdays }],
    { data: repurchase },
    setup,
  ] = await Promise.all([
   Promise.all([
    client.from("store_announcements").select("id, title").order("created_at", { ascending: false }).limit(20),
    client.from("store_announcement_reads").select("announcement_id").eq("user_id", user.id),
   ]),
   Promise.all([client.rpc("store_insights", { p_days: 30 }), client.rpc("store_benchmarks")]),
   Promise.all([
    client.from("staff_terms").select("accepted_at").eq("user_id", user.id).limit(1).maybeSingle(),
    client.from("store_nps").select("created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
   ]),
   client.from("store_board_posts").select("body").eq("pinned", true).order("created_at", { ascending: false }).limit(1).maybeSingle(),
   client.from("pre_applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("status", "new"),
   // Stores do not bill customers (CredMaisPay does): the overview shows sales and payouts instead.
   Promise.all([
    loadApplicationRows(client, { storeId, limit: 8, ascending: false, managementState: "active" }),
    loadApplicationRows(client, { storeId, limit: 200, ascending: false, managementState: "active", statuses: ["needs_information", "approved"] }),
    client.from("applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).in("status", ["submitted", "in_review"]),
    client.from("applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("status", "sale_completed"),
    seesMoney ? client.rpc("payout_summary", { p_store_id: storeId }) : { data: null, error: null },
    seesMoney ? client.from("store_payouts").select("id, sale_id, source, amount_cents, status, created_at")
      .eq("store_id", storeId).order("created_at", { ascending: false }).limit(6) : { data: null, error: null },
    client.from("store_fees").select("id, kind, amount_cents, due_on").eq("store_id", storeId).eq("status", "open").lte("due_on", today),
   ]),
   // Charts, "today" money tiles, late sales and analysis stats: summed in the database (lists are capped at 1000 rows).
   client.rpc("store_home_summary", { p_store_id: storeId }),
   // "Today" widgets: since midnight in Brazil, as on the TV panel.
   Promise.all([
    client.from("applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).gte("submitted_at", todayStart),
    client.from("application_decisions").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("action", "approved").gte("created_at", todayStart),
   ]),
   Promise.all([
    // Reminders due: the inner join keeps only customers this user may see (notes are store-wide).
    client.from("store_customer_notes").select("id, body, remind_on, customer_id, customers!inner(full_name)").eq("store_id", storeId).eq("done", false)
      .not("remind_on", "is", null).lte("remind_on", today).order("remind_on").limit(20),
    client.from("sales").select("id, created_at").eq("store_id", storeId).eq("status", "active").eq("entry_status", "pending").lt("created_at", twoDaysAgo).order("created_at").limit(20),
    client.from("sale_contracts").select("sale_id, created_at").eq("store_id", storeId).eq("status", "pending").lt("created_at", twoDaysAgo).order("created_at").limit(20),
    client.rpc("store_customer_list", { p_store_id: storeId, p_query: "", p_filter: "aniversario_hoje", p_neighborhood: "", p_min_spent_cents: null, p_page: 1, p_page_size: 1 }),
   ]),
   client.rpc("store_repurchase_candidates"),
   // First steps of a new store (owner only).
   membership.role === "store_admin" ? Promise.all([
    client.from("stores").select("phone, whatsapp, address_line").eq("id", storeId).maybeSingle(),
    client.from("user_memberships").select("user_id", { count: "exact", head: true }).eq("store_id", storeId),
    client.from("pre_applications").select("id", { count: "exact", head: true }).eq("store_id", storeId),
    client.from("applications").select("id", { count: "exact", head: true }).eq("store_id", storeId),
   ]) : Promise.resolve(null),
  ]);
  const unread = (announcements ?? []).filter((item) => !(announcementReads ?? []).some((row) => row.announcement_id === item.id));
  const bench = benchmarkData as { approvals_expiring: number; month_to_date_cents: number; last_month_same_day_cents: number } | null;
  const salesDrop = bench && Number(bench.last_month_same_day_cents) > 0 && Number(bench.month_to_date_cents) < Number(bench.last_month_same_day_cents) * 0.6;
  const storeGoal = ((storeInsights as { goals?: { user_id: string | null; target_cents: number; done_cents: number }[] } | null)?.goals ?? []).find((goal) => goal.user_id === null);
  const askNps = membership.role === "store_admin" && (!lastNps || olderThanDays(lastNps.created_at, 90));
  const canSell = storeCan(membership, "vender");
  const repurchaseCount = Array.isArray(repurchase) ? repurchase.length : 0;

  const monthKeys = Array.from({ length: 6 }, (_, index) => { const date = new Date(`${today.slice(0, 7)}-15T12:00:00Z`); date.setUTCMonth(date.getUTCMonth() - (5 - index)); return date.toISOString().slice(0, 7); });
  const monthLabel = (key: string) => new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${key}-15T12:00:00Z`)).replace(". de ", "/").replace(" de ", "/");
  const chartPeriod = `${monthLabel(monthKeys[0])} a ${monthLabel(monthKeys[5])}`;
  type MonthTotal = { month: string; cents: number };
  const summary = summaryData as { sold_by_month: MonthTotal[]; paid_by_month: MonthTotal[]; today_sales: { count: number; cents: number }; today_payouts: { count: number; cents: number };
    late_sales: number; decisions_final: number; decisions_approved: number; avg_wait_minutes: number | null; waiting_now: number } | null;
  const byMonth = (rows: MonthTotal[] | undefined) => monthKeys.map((key) => ({ key, label: monthLabel(key), value: Number(rows?.find((row) => row.month === key)?.cents ?? 0) }));
  const soldByMonth = byMonth(summary?.sold_by_month);
  const paidByMonth = byMonth(summary?.paid_by_month);

  const finals = Number(summary?.decisions_final ?? 0);
  const approvalRate = finals ? Math.round(Number(summary?.decisions_approved ?? 0) / finals * 100) : null;
  const avgWait = summary?.avg_wait_minutes == null ? null : Number(summary.avg_wait_minutes);
  const lateSales = Number(summary?.late_sales ?? 0);
  const waitingNow = Number(summary?.waiting_now ?? 0);
  const todaySalesCount = Number(summary?.today_sales.count ?? 0), todaySoldCents = Number(summary?.today_sales.cents ?? 0);
  const todayPayoutCount = Number(summary?.today_payouts.count ?? 0), todayPaidCents = Number(summary?.today_payouts.cents ?? 0);
  const birthdayCount = Number((birthdays as { total_count: number }[] | null)?.[0]?.total_count ?? 0);

  const approvedIds = actionable.rows.filter((row) => row.status === "approved").map((row) => row.id);

  const dueFees = lateFees.data ?? [];
  const dueSetup = dueFees.find((fee) => fee.kind === "setup");
  const payoutRows = (payoutSummary.data ?? []) as { status: string; payout_count: number; amount_cents: number }[];
  const payoutTotal = (statuses: string[]) => payoutRows.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const toReceive = payoutTotal(["awaiting_approval", "pending", "processing", "failed"]);
  const payouts = recentPayouts.data ?? [];
  const followSaleIds = [...(entryPending ?? []).map((row) => row.id), ...(contractPending ?? []).map((row) => row.sale_id)];
  const [validUntil, saleContexts] = await Promise.all([loadApprovalValidity(client, approvedIds), loadSaleContexts(client, [...payouts.map((item) => item.sale_id), ...followSaleIds])]);

  // Expired approvals keep status "approved" forever; they are not actionable and stay out of this list.
  type ActionItem = { row: (typeof actionable.rows)[number]; name: string; tone: "info" | "approved"; title: string; href: string; cta: string };
  const actions = actionable.rows.flatMap((row): ActionItem[] => {
    const name = actionable.customers.get(row.customer_id) ?? "Cliente";
    if (row.status === "needs_information") {
      return [{ row, name, tone: "info", title: "Operador pediu informações", href: `/loja/solicitacoes/${row.id}`, cta: "Ver pedido" }];
    }
    const until = validUntil.get(row.id);
    if (!until || until < today) return [];
    const left = Math.round((Date.parse(`${until}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
    return [{ row, name, tone: "approved", title: `Aprovada · conclua até ${formatDay(until)}${left <= 2 ? (left === 0 ? " (vence hoje!)" : ` (faltam ${left} dia(s))`) : ""}`, href: `/loja/solicitacoes/${row.id}`, cta: "Concluir venda" }];
  });
  // One list for the panel: requests first, then sales waiting for the entry or the contract, then reminders.
  // Sales the user may not see (staff limited to their own) have no context and stay out.
  const localDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  type TodoItem = StorePriorityItem;
  const followUp = (saleId: string, kind: "entradas" | "contratos", title: string, anchor: string, cta: string): TodoItem[] => {
    const sale = saleContexts.get(saleId);
    return sale ? [{ key: `${anchor}-${saleId}`, kind, name: sale.customerName, tone: "info", title, detail: sale.protocol, href: `/loja/solicitacoes/${sale.applicationId}#${anchor}`, cta }] : [];
  };
  const todos: TodoItem[] = [
    ...actions.sort((a, b) => {
      const deadline = (item: ActionItem) => item.tone === "approved" ? validUntil.get(item.row.id)! : "9999-12-31";
      return deadline(a).localeCompare(deadline(b));
    }).map(({ row, name, tone, title, href, cta }): TodoItem => ({ key: row.id, kind: tone === "approved" ? "aprovadas" : "documentos", name, tone, title, detail: `${row.protocol} · ${formatCents(row.proposed_sale_amount_cents)}`, href, cta })),
    ...(entryPending ?? []).flatMap((row) => followUp(row.id, "entradas", `Entrada não paga desde ${formatDay(localDay(row.created_at))}`, "entrada", "Ver entrada")),
    ...(contractPending ?? []).flatMap((row) => followUp(row.sale_id, "contratos", `Contrato aguardando aceite desde ${formatDay(localDay(row.created_at))}`, "aceite", "Fazer aceite")),
    ...(reminders ?? []).map((note) => {
      const customer = note.customers as unknown as { full_name: string } | null;
      return { key: note.id, kind: "lembretes" as const, name: customer?.full_name ?? "Cliente", tone: "info" as const, title: note.remind_on! < today ? `Lembrete de ${formatDay(note.remind_on!)}` : "Lembrete para hoje", detail: note.body.length > 100 ? `${note.body.slice(0, 100)}…` : note.body, href: `/loja/clientes/${note.customer_id}`, cta: "Abrir cliente" };
    }),
  ];
  const setupSteps = setup ? [
    { key: "dados", label: "Completar os dados da loja", done: Boolean(setup[0].data?.address_line && (setup[0].data?.whatsapp || setup[0].data?.phone)), href: "/loja/perfil", hint: "Endereço e WhatsApp aparecem no carnê e no link da ficha online." },
    { key: "equipe", label: "Convidar a equipe (opcional)", done: (setup[1].count ?? 0) > 1, href: "/loja/equipe", hint: "Cada vendedor com o próprio acesso: as vendas ficam registradas por pessoa." },
    { key: "link", label: "Divulgar o link da ficha online", done: (setup[2].count ?? 0) > 0, href: "/loja/divulgacao", hint: "O cliente preenche a ficha pelo celular e a loja só confere e envia." },
    { key: "solicitacao", label: "Enviar a primeira solicitação", done: (setup[3].count ?? 0) > 0, href: "/loja/solicitacoes/nova", hint: "Preencha a ficha com o cliente e anexe os documentos." },
    { key: "venda", label: "Concluir a primeira venda", done: (completed.count ?? 0) > 0, href: "/loja/solicitacoes?filtro=acao", hint: "Depois da aprovação, conclua a venda com o cliente na loja." },
  ] : [];
  // The card leaves once the essentials are done (the team and the link are optional).
  const showSetup = setupSteps.some((step) => ["dados", "solicitacao", "venda"].includes(step.key) && !step.done);
  const consultedAt = new Date().toISOString();
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(new Date(consultedAt)));
  const firstName = String(user.user_metadata?.full_name ?? "").trim().split(/\s+/)[0];
  const greeting = `${hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite"}${firstName ? `, ${firstName}` : ""}`;
  const monthSoldCents = soldByMonth[soldByMonth.length - 1].value;
  const payoutParts = [
    { label: "Aguardando aprovação", cents: payoutTotal(["awaiting_approval"]), tone: " is-soft" },
    { label: "Aguardando envio", cents: payoutTotal(["pending"]), tone: "" },
    { label: "Em processamento", cents: payoutTotal(["processing"]), tone: " is-mid" },
    { label: "Em revisão", cents: payoutTotal(["failed"]), tone: " is-hatch" },
  ];
  const summaryUnavailable = Boolean(summaryError || !summary);
  const todosUnavailable = Boolean(actionable.error || remindersError || entryPendingError || contractPendingError);
  const goalTarget = Number(storeGoal?.target_cents ?? 0);
  const goalProgress = goalTarget > 0 ? Math.max(0, Math.min(100, Math.round(Number(storeGoal?.done_cents ?? 0) / goalTarget * 100))) : 0;
  const counterRequest = recent.rows.find(row => row.customer_waiting && ["submitted", "in_review"].includes(row.status));

  // Notices in priority order (the approvals about to expire are already in "Próximas ações").
  const notices = [
    dueSetup && <div key="setup" className="form-error mb-3" role="alert">A taxa de adesão venceu em {formatDay(dueSetup.due_on)}. Se não for paga, a loja é bloqueada para novas solicitações e vendas. <Link href="/loja/mensalidade" className="font-bold underline action-control">Pagar agora</Link></div>,
    !dueSetup && dueFees.length > 0 && <div key="fees" className="form-error mb-3" role="alert">Há {dueFees.length} mensalidade(s) do sistema vencida(s), no total de {formatCents(dueFees.reduce((sum, fee) => sum + Number(fee.amount_cents), 0))}. <Link href="/loja/mensalidade" className="font-bold underline action-control">Pagar agora</Link></div>,
    canSell && Boolean(newForms) && <Link key="forms" href="/loja/fichas" className="info-banner home-forms-banner">{newForms} ficha(s) online nova(s) de clientes esperando atendimento. <strong>Abrir fichas</strong></Link>,
    unread.length > 0 && <Link key="news" href="/loja/comunicados" className="info-banner home-forms-banner">Comunicado da CredMaisPay: {unread[0].title}{unread.length > 1 ? ` (+${unread.length - 1})` : ""}. <strong>Ler</strong></Link>,
    birthdayCount > 0 && <Link key="birthday" href="/loja/clientes?filtro=aniversario_hoje" className="info-banner home-forms-banner"><Cake size={15} className="mr-1 inline" />{birthdayCount} cliente(s) fazem aniversário hoje. <strong>Mandar parabéns</strong></Link>,
    lateSales > 0 && <Link key="late" href="/loja/clientes?filtro=atraso" className="info-banner home-forms-banner">{lateSales} venda(s) com parcela em atraso. A CredMaisPay já está cobrando; se o cliente aparecer na loja, oriente o pagamento. <strong>Ver clientes</strong></Link>,
    salesDrop && canSell && <Link key="drop" href="/loja/recompra" className="info-banner home-forms-banner">As vendas deste mês estão abaixo do mesmo período do mês passado ({formatCents(Number(bench!.month_to_date_cents))} contra {formatCents(Number(bench!.last_month_same_day_cents))}). <strong>Ver clientes para nova compra</strong></Link>,
    pinned && <Link key="board" href="/loja/mural" className="info-banner home-forms-banner">📌 Mural: {pinned.body.slice(0, 140)}{pinned.body.length > 140 ? "…" : ""}</Link>,
  ].filter(Boolean);

  return <div className="page-content store-home store-dashboard">
    <header className="page-heading store-home-heading">
      <div><h1>{greeting}<small>{storeName}</small></h1><p className="store-dashboard-updated"><Clock3 size={14} aria-hidden /> Dados consultados em <time dateTime={consultedAt}>{formatDateTime(consultedAt)}</time></p></div>
      <div className="inline-actions store-dashboard-actions">{canSell && <Link className="button-primary" href="/loja/solicitacoes/nova"><FilePlus2 size={18} aria-hidden /> Nova solicitação</Link>}<Link className="button-secondary" href="/loja/simulador"><Calculator size={18} aria-hidden /> Simular parcelas</Link>{canSell && <Link className="button-secondary store-dashboard-cpf" href="/loja/consulta"><Search size={18} aria-hidden /> Consultar CPF</Link>}</div>
    </header>

    <section id="resumo" className="store-dashboard-section" aria-labelledby="store-today">
      <h2 id="store-today" className="screen-reader-only">O movimento da loja hoje, {formatDay(today)}</h2>
      {(summaryUnavailable || inReview.error || (seesMoney && payoutSummary.error) || (!seesMoney && todayApprovals.error)) && <ErrorNote retry>Alguns indicadores não puderam ser carregados. Os valores indisponíveis aparecem como —.</ErrorNote>}
      <div className="metric-grid store-dashboard-metrics">
        <Metric label="Vendas no mês" value={summaryUnavailable ? "—" : formatCents(monthSoldCents)} note={summaryUnavailable ? "Valor indisponível" : `Hoje: ${todaySalesCount} venda(s), ${formatCents(todaySoldCents)}`} icon={<ShoppingBag size={18} />} trend={summaryUnavailable ? undefined : soldByMonth.map((row) => row.value)} />
        <Metric label="Em análise" value={inReview.error ? "—" : inReview.count ?? 0} note="Na fila da CredMaisPay" icon={<Clock3 size={18} />} href="/loja/solicitacoes?filtro=andamento" />
        <Metric label="Esperando na loja" value={summaryUnavailable ? "—" : waitingNow} note="Aguardando a análise agora" icon={<Hourglass size={18} />} accent={!summaryUnavailable && waitingNow > 0} href="/loja/solicitacoes?filtro=andamento&loja=1" />
        {seesMoney
          ? <Metric label="A receber de antecipação" value={payoutSummary.error ? "—" : formatCents(toReceive)} note="Ainda não concluído" icon={<Banknote size={18} />} href="/loja/repasses" trend={summaryUnavailable ? undefined : paidByMonth.map((row) => row.value)} />
          : <Metric label="Aprovadas hoje" value={todayApprovals.error ? "—" : todayApprovals.count ?? 0} note="Consulte a validade para concluir a venda" icon={<CheckCircle2 size={18} />} />}
      </div>
    </section>

    <div className="store-dashboard-attention">
      {noPermission && <div className="form-error" role="alert">Seu perfil não tem acesso a essa área. Fale com o responsável da loja.</div>}
      <QueuePauseNotice client={client} />
      {notices.filter((notice) => notice && ["setup", "fees", "forms"].includes(String(notice.key)))}
      {!terms && <form action={acceptStaffTerms} className="detail-card terms-card"><strong>Termo de responsabilidade</strong><p>Ao usar o painel, você se compromete a: cadastrar dados verdadeiros conforme os documentos; não compartilhar dados de clientes (LGPD); não cobrar parcelas no caixa nem emitir boletos próprios; e informar à CredMaisPay qualquer suspeita de fraude.</p><button className="button-primary" type="submit">Li e aceito</button></form>}
    </div>

    <div className={`store-dashboard-workspace${seesMoney ? " has-money" : ""}`}>
    <section className="store-counter-panel" aria-labelledby="store-counter-title">
      <div className="panel-header store-counter-customer"><h2 id="store-counter-title">{counterRequest && !recent.error ? `${recent.customers.get(counterRequest.customer_id) ?? "Cliente"} está no balcão` : "Atendimento no balcão"}</h2>{counterRequest && !recent.error && <WaitTimer since={counterRequest.submitted_at ?? counterRequest.created_at} />}</div>
      {recent.error ? <ErrorNote retry>Não foi possível consultar os atendimentos. Atualize a página.</ErrorNote> : counterRequest ? <div className="store-counter-focus">
        <ol className="store-counter-steps" aria-label="Etapas do atendimento"><li className="is-done">Enviada<small>{formatDateTime(counterRequest.submitted_at ?? counterRequest.created_at)}</small></li><li className={counterRequest.status === "in_review" ? "is-current" : ""} aria-current={counterRequest.status === "in_review" ? "step" : undefined}>Em análise<small>{counterRequest.status === "in_review" ? "Em andamento" : "Aguardando operador"}</small></li><li>Resposta</li><li>Concluir venda</li></ol>
        <dl className="store-counter-facts"><div><dt>Produto</dt><dd>{counterRequest.sale_description ?? "Veja os detalhes da solicitação"}</dd></div><div><dt>Valor proposto</dt><dd>{formatCents(counterRequest.proposed_sale_amount_cents)}</dd></div><div><dt>Parcelas propostas</dt><dd>{counterRequest.proposed_installment_count} × {formatCents(counterRequest.proposed_installment_cents)}<small>{PAYMENT_FREQUENCY_LABELS[counterRequest.proposed_payment_frequency]}</small></dd></div></dl>
        <div className="store-counter-links"><Link className="table-link" href={`/loja/solicitacoes/${counterRequest.id}`}>Acompanhar {counterRequest.protocol} <ArrowRight size={14} aria-hidden /></Link><Link className="table-link" href="/loja/solicitacoes?filtro=andamento&loja=1">Ver atendimentos <ArrowRight size={14} aria-hidden /></Link></div>
      </div> : <><p className="side-empty"><CheckCircle2 size={18} aria-hidden /> Nenhum cliente aguardando nas solicitações recentes.</p><Link className="table-link" href="/loja/solicitacoes?filtro=andamento&loja=1">Ver atendimentos <ArrowRight size={14} aria-hidden /></Link></>}
    </section>
    {seesMoney && <section className="store-payout-overview" aria-labelledby="store-payout-overview-title"><div className="panel-header"><h2 id="store-payout-overview-title">Antecipações a receber</h2><span className="store-dashboard-period">Gerados, ainda não concluídos</span></div>
      {payoutSummary.error ? <ErrorNote retry>Não foi possível consultar o saldo das antecipações.</ErrorNote> : <><strong className="store-payout-overview-value">{formatCents(toReceive)}</strong>
        {toReceive > 0 && <div className="store-payout-stack" aria-hidden="true">{payoutParts.filter((part) => part.cents > 0).map((part) => <i key={part.label} className={part.tone} style={{ width: `${part.cents / toReceive * 100}%` }} data-tip={`${part.label}\n${formatCents(part.cents)}`} />)}</div>}
        <dl className="store-payout-breakdown">{payoutParts.map((part) => <div key={part.label}><dt className={`cx-tag${part.tone}`}>{part.label}</dt><dd>{formatCents(part.cents)}</dd></div>)}</dl></>}
      <Link href="/loja/repasses" className="table-link">Conferir antecipações <ArrowRight size={14} aria-hidden /></Link>
    </section>}
    <section id="resultados" className="store-dashboard-section" aria-labelledby="store-evolution">
      <div className="store-dashboard-section-heading"><h2 id="store-evolution">Vendas por mês</h2><span className="store-dashboard-period">{summaryUnavailable ? chartPeriod : `${formatCents(monthSoldCents)} neste mês`}</span></div>
      {summaryUnavailable ? <ErrorNote retry>Não foi possível carregar o histórico mensal.</ErrorNote> : <div className="store-dashboard-charts">
        <div className="panel store-dashboard-chart"><MonthBars title="Vendas no crediário" caption={`Valor vendido · ${chartPeriod}`} points={soldByMonth.map((row) => ({ ...row, display: formatCents(row.value) }))} /></div>
        {seesMoney && <details className="store-dashboard-more store-dashboard-payout-history"><summary>Evolução das antecipações <span>Valores gerados em 6 meses</span></summary><div className="store-dashboard-chart"><LineChart title="Antecipações geradas" caption={`Valores gerados, exceto cancelados · ${chartPeriod}`} points={paidByMonth.map((row) => ({ ...row, display: formatCents(row.value) }))} /></div></details>}
      </div>}
      {!summaryUnavailable && (approvalRate !== null || avgWait !== null) && <p className="page-footnote store-dashboard-analysis">Análises dos últimos 90 dias: {approvalRate !== null ? `${approvalRate}% aprovadas` : "sem decisões"}{avgWait !== null ? ` · primeira resposta em ${avgWait < 60 ? `${avgWait} min` : `${Math.round(avgWait / 6) / 10} h`.replace(".", ",")} em média` : ""}.</p>}
    </section>

    <div id="atividade" className={`store-dashboard-recent${seesMoney ? " has-payouts" : ""}`}>
      <section className="panel" aria-labelledby="store-recent-applications">
        <div className="panel-header"><h2 id="store-recent-applications">Solicitações recentes</h2><Link href="/loja/solicitacoes" className="button-secondary">Ver todas <ArrowRight size={15} aria-hidden /></Link></div>
        {recent.error && <ErrorNote retry>Não foi possível carregar as solicitações. Atualize a página ou procure o administrador.</ErrorNote>}
        {!recent.error && recent.rows.length === 0 && <div className="empty-state"><p>Nenhuma solicitação enviada ainda.</p>{canSell && <Link href="/loja/solicitacoes/nova" className="button-primary"><FilePlus2 size={16} aria-hidden /> Criar primeira solicitação</Link>}</div>}
        {recent.rows.length > 0 && <div className="overflow-x-auto"><table className="data-table store-dashboard-table">
          <caption className="screen-reader-only">Até 8 solicitações mais recentes, conforme seu perfil</caption>
          <thead><tr><th scope="col">Cliente</th><th scope="col">Produto</th><th scope="col">Situação</th><th scope="col" className="is-money">Valor</th><th scope="col"><span className="screen-reader-only">Ação</span></th></tr></thead>
          <tbody>{recent.rows.map((row) => {
            const canComplete = canSell && row.status === "approved" && (validUntil.get(row.id) ?? "") >= today;
            return <tr key={row.id}>
              <td><IntentLink href={`/loja/solicitacoes/${row.id}`} className="table-link" aria-label={`Abrir solicitação ${row.protocol} de ${recent.customers.get(row.customer_id) ?? "Cliente"}`}>{recent.customers.get(row.customer_id) ?? "Cliente"}</IntentLink><small>{row.protocol}</small></td>
              <td>{row.sale_description ?? "Produto não informado"}<small>{row.proposed_installment_count} parcelas · {PAYMENT_FREQUENCY_LABELS[row.proposed_payment_frequency].toLowerCase()}</small></td>
              <td><ApplicationStatus status={row.status} store /></td>
              <td className="is-money">{formatCents(row.proposed_sale_amount_cents)}</td>
              <td>{canComplete ? <Link className="button-primary" href={`/loja/solicitacoes/${row.id}`}>Concluir venda</Link> : row.status === "needs_information" ? <Link className="button-secondary" href={`/loja/solicitacoes/${row.id}`}>Ver pedido</Link> : null}</td>
            </tr>;
          })}</tbody>
        </table></div>}
      </section>

    </div>

    </div>

    <div id="pendencias" className={`store-dashboard-priority${canSell || showSetup ? " has-tools" : ""}`}>
      <section className="panel store-home-pending" aria-labelledby="store-next-actions">
        <div className="panel-header"><div><p className="eyebrow">Prioridade agora</p><h2 id="store-next-actions">Próximas ações</h2><p>Aprovações, documentos, entradas, contratos e lembretes.</p></div><span className="count-pill" aria-label={`${todos.length} ações carregadas`}>{todos.length}</span></div>
        {todosUnavailable && <ErrorNote retry>Não foi possível carregar todas as próximas ações. Atualize a página para consultar as pendências.</ErrorNote>}
        {todos.length === 0 && !todosUnavailable && <p className="side-empty"><CheckCircle2 size={18} aria-hidden /> Nenhuma ação pendente encontrada neste momento.</p>}
        {todos.length > 0 && <StorePriorityList items={todos} />}
        <Link href="/loja/solicitacoes?filtro=acao" className="panel-more">Acompanhar solicitações <ArrowRight size={15} aria-hidden /></Link>
      </section>
      {(canSell || showSetup) && <aside className="store-dashboard-tools" aria-label="Ferramentas de atendimento">
        {canSell && <CpfLookup compact />}
        {showSetup && <details className="panel store-dashboard-more store-dashboard-setup"><summary>Primeiros passos da loja <span>{setupSteps.filter((step) => step.done).length}/{setupSteps.length}</span></summary><NextStepCard steps={setupSteps} /></details>}
      </aside>}
    </div>


    <section className="store-dashboard-extras" aria-labelledby="store-extras-title">
      <h2 id="store-extras-title">Mais da loja</h2>
      {seesMoney && <details className="store-dashboard-more store-dashboard-recent-payouts" open={Boolean(recentPayouts.error)}><summary>Antecipações recentes <span>Últimos 6 registros da loja</span></summary><section className="panel" aria-labelledby="store-recent-payouts">
        <div className="panel-header"><div><h2 id="store-recent-payouts">Antecipações recentes</h2><p>Entrada e principal das parcelas pagas à CredMaisPay. Confira a situação de cada envio.</p></div><Banknote size={20} aria-hidden className="text-muted" /></div>
        {recentPayouts.error && <ErrorNote retry>Não foi possível carregar as antecipações.</ErrorNote>}
        {!recentPayouts.error && payouts.length === 0 && <p className="side-empty"><CheckCircle2 size={18} aria-hidden /> Nenhuma antecipação ainda. Ela aparece quando a venda é concluída (contrato aceito e entrada paga).</p>}
        {payouts.length > 0 && <ul className="store-dashboard-payouts">{payouts.map((payout) => {
          const sale = saleContexts.get(payout.sale_id);
          const status = STORE_PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
          return <li key={payout.id}>
            <div><strong>{sale?.customerName ?? "Cliente"}</strong><strong className="store-dashboard-payout-value">{formatCents(payout.amount_cents)}</strong></div>
            <small>{payoutSourceLabel(payout.source)}{sale?.protocol ? ` · ${sale.protocol}` : ""}</small>
            <div><time dateTime={payout.created_at}>Gerado em {formatDateTime(payout.created_at)}</time><span className={`status-pill ${status.tone}`}>{payout.status === "failed" ? "Em revisão pela CredMaisPay" : status.label}</span></div>
          </li>;
        })}</ul>}
        <Link href="/loja/repasses" className="panel-more">Ver todas as antecipações <ArrowRight size={15} aria-hidden /></Link>
      </section></details>}
      <details className="store-dashboard-more store-dashboard-results"><summary>Mais resultados <span>Atividade do dia e totais</span></summary><dl className="store-dashboard-result-list">
        <div><dt>Solicitações enviadas hoje</dt><dd>{todayApps.error ? "Indisponível" : todayApps.count ?? 0}</dd></div>
        {seesMoney && <div><dt>Solicitações aprovadas hoje</dt><dd>{todayApprovals.error ? "Indisponível" : todayApprovals.count ?? 0}</dd></div>}
        <div><dt>Vendas concluídas · todo o histórico</dt><dd><Link href="/loja/solicitacoes?filtro=vendidas">{completed.error ? "Indisponível" : completed.count ?? 0}</Link></dd></div>
        {seesMoney && <><div><dt>Antecipações geradas hoje · exceto canceladas</dt><dd>{summaryUnavailable ? "Indisponível" : `${formatCents(todayPaidCents)} · ${todayPayoutCount} antecipação(ões)`}</dd></div><div><dt>Antecipações concluídas · todo o histórico</dt><dd><Link href="/loja/repasses">{payoutSummary.error ? "Indisponível" : formatCents(payoutTotal(["completed"]))}</Link></dd></div></>}
      </dl></details>
      {storeGoal && membership.role === "store_admin" && <Link href="/loja/desempenho" className="store-dashboard-row"><span>Meta do mês <small>{formatCents(Number(storeGoal.done_cents))} de {formatCents(goalTarget)}{goalTarget > 0 ? ` · ${goalProgress}%` : " · meta sem valor definido"}</small></span><span className="progress-line"><span style={{ width: `${goalProgress}%` }} /></span><ArrowRight size={15} aria-hidden /></Link>}
      {canSell && <details className="store-dashboard-more store-dashboard-commercial"><summary>Contatos para acompanhar <span>Orçamentos, retornos e novos interesses</span></summary><StoreCommercialAlerts /></details>}
      {notices.some((notice) => notice && !["setup", "fees", "forms"].includes(String(notice.key))) && <details className="store-dashboard-more store-dashboard-news"><summary>Novidades e oportunidades <span>Comunicados, aniversários e mural</span></summary><div className="store-dashboard-notices">{notices.filter((notice) => notice && !["setup", "fees", "forms"].includes(String(notice.key)))}</div></details>}
      {canSell && repurchaseCount > 0 && <Link href="/loja/recompra" className="store-dashboard-row"><span>Prontos para nova compra <small>{repurchaseCount} cliente(s) com bom histórico</small></span><ArrowRight size={15} aria-hidden /></Link>}
      {askNps && terms && <details className="store-dashboard-more"><summary>Como está sua experiência? <span>Avalie o crediário CredMaisPay</span></summary><form action={sendStoreNps} className="detail-card nps-card"><fieldset><legend>De 0 a 10, quanto você recomendaria o crediário CredMaisPay para outra loja?</legend><div className="nps-scale">{Array.from({ length: 11 }, (_, value) => <label key={value}><input type="radio" name="score" value={value} required /><span>{value}</span></label>)}</div></fieldset><label htmlFor="store-nps-comment">Comentário (opcional)</label><input id="store-nps-comment" name="comment" maxLength={1000} /><button className="button-secondary" type="submit">Enviar avaliação</button></form></details>}
    </section>
  </div>;
}
