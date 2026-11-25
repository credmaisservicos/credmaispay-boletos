import { StoreCommercialAlerts, loadStoreCommercialAlerts } from "@/components/commercial-alerts";
import Link from "next/link";
import { IntentLink } from "@/components/intent-link";
import { ArrowRight, BookOpen, Cake, CheckCircle2, Circle, Clock3, FilePlus2, Hourglass, Receipt, ShoppingBag } from "lucide-react";
import { ApplicationStatus, ErrorNote } from "@/components/ui";
import { WaitTimer } from "@/components/wait-timer";
import { CountUp } from "@/components/operator/count-up";
import { StorePriorityList, type StorePriorityItem } from "@/components/store/priority-list";
import { CpfLookup } from "@/components/store/cpf-lookup";
import { HomeShortcuts } from "@/components/store/home-shortcuts";
import { QueuePauseNotice, loadQueuePause } from "@/components/store/queue-pause-notice";
import { acceptStaffTerms, sendStoreNps } from "@/app/actions/wave3";
import { LineChart } from "@/components/charts";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { loadSaleContexts } from "@/lib/queries/billing";
import { loadApplicationRows, loadApprovalValidity } from "@/lib/queries/applications";
import { loadStoreFirstName, requireStore } from "@/lib/store/context";
import { MoneyHint } from "@/components/store/money-hint";
import { storeCan } from "@/lib/store/permissions";
import { storeSetupProgress } from "@/lib/store/setup-progress.mjs";
import { STORE_PAYOUT_STATUS, formatCents, formatDateTime, formatDay, todayInBrazil, payoutSourceLabel } from "@/lib/ui/labels";
import type { CSSProperties } from "react";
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
  const isAdmin = membership.role === "store_admin";
  const canSell = storeCan(membership, "vender");
  // The pause notice and the commercial alerts render below; start their reads now instead of after this wave.
  void loadQueuePause(client);
  if (canSell) void loadStoreCommercialAlerts();
  // Every independent read in one parallel round trip (they were 10 sequential waves).
  const [
    [{ data: announcements }, { data: announcementReads }],
    [{ data: storeInsights }, { data: benchmarkData }],
    [{ data: terms }, { data: lastNps }],
    { data: newFormRows, count: newForms },
    [recent, actionable, inReview, completed, payoutSummary, recentPayouts, lateFees],
    { data: summaryData, error: summaryError },
    [todayApps, todayApprovals],
    [{ data: reminders, error: remindersError }, { data: entryPending, error: entryPendingError }, { data: contractPending, error: contractPendingError }, { data: birthdays }],
    { data: repurchase },
    setup,
    firstName,
  ] = await Promise.all([
   Promise.all([
    client.from("store_announcements").select("id, title").order("created_at", { ascending: false }).limit(20),
    client.from("store_announcement_reads").select("announcement_id").eq("user_id", user.id),
   ]),
   // store_insights only feeds the goal gauge, NPS only the admin survey, the forms strip and repurchase only who sells.
   Promise.all([isAdmin ? client.rpc("store_insights", { p_days: 30 }) : { data: null }, client.rpc("store_benchmarks")]),
   Promise.all([
    client.from("staff_terms").select("accepted_at").eq("user_id", user.id).limit(1).maybeSingle(),
    isAdmin ? client.from("store_nps").select("created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle() : { data: null },
   ]),
   // New online forms: the count plus the 3 oldest names for the avatars on the waiting card.
   canSell ? client.from("pre_applications").select("id, full_name", { count: "exact" }).eq("store_id", storeId).eq("status", "new").order("created_at").limit(3) : { data: null, count: null },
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
    client.from("sales").select("id, created_at, entry_charge_method").eq("store_id", storeId).eq("status", "active").eq("entry_status", "pending").lt("created_at", twoDaysAgo).order("created_at").limit(20),
    client.from("sale_contracts").select("sale_id, created_at").eq("store_id", storeId).eq("status", "pending").lt("created_at", twoDaysAgo).order("created_at").limit(20),
    client.rpc("store_customer_list", { p_store_id: storeId, p_query: "", p_filter: "aniversario_hoje", p_neighborhood: "", p_min_spent_cents: null, p_page: 1, p_page_size: 1 }),
   ]),
   canSell ? client.rpc("store_repurchase_candidates") : { data: null },
   // First steps of a new store (owner only).
   isAdmin ? Promise.all([
    client.from("stores").select("phone, whatsapp, address_line").eq("id", storeId).maybeSingle(),
    client.from("store_products").select("id", { count: "exact", head: true }).eq("store_id", storeId),
    client.from("applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).not("submitted_at", "is", null),
   ]) : Promise.resolve(null),
   loadStoreFirstName(),
  ]);
  const unread = (announcements ?? []).filter((item) => !(announcementReads ?? []).some((row) => row.announcement_id === item.id));
  const bench = benchmarkData as { approvals_expiring: number; month_to_date_cents: number; last_month_same_day_cents: number } | null;
  const salesDrop = bench && Number(bench.last_month_same_day_cents) > 0 && Number(bench.month_to_date_cents) < Number(bench.last_month_same_day_cents) * 0.6;
  const storeGoal = ((storeInsights as { goals?: { user_id: string | null; target_cents: number; done_cents: number }[] } | null)?.goals ?? []).find((goal) => goal.user_id === null);
  const askNps = isAdmin && (!lastNps || olderThanDays(lastNps.created_at, 90));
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
  const toReceive = payoutTotal(["awaiting_approval", "pending", "processing"]);
  const payoutInReview = payoutTotal(["failed"]);
  const payoutUnavailable = seesMoney && (Boolean(payoutSummary.error) || !Array.isArray(payoutSummary.data));
  const payouts = recentPayouts.data ?? [];
  const followSaleIds = [...(entryPending ?? []).map((row) => row.id), ...(contractPending ?? []).map((row) => row.sale_id)];
  const [validUntil, saleContexts] = await Promise.all([loadApprovalValidity(client, approvedIds), loadSaleContexts(client, [...payouts.map((item) => item.sale_id), ...followSaleIds])]);

  // Expired approvals keep status "approved" forever; they are not actionable and stay out of this list.
  type ActionItem = { row: (typeof actionable.rows)[number]; name: string; tone: "info" | "approved"; title: string; href: string; cta: string };
  const actions = actionable.rows.flatMap((row): ActionItem[] => {
    const name = actionable.customers.get(row.customer_id) ?? "Cliente";
    if (row.status === "needs_information") {
      return [{ row, name, tone: "info", title: "Operador pediu informações", href: `/loja/solicitacoes/${row.id}#conversa`, cta: "Responder" }];
    }
    const until = validUntil.get(row.id);
    if (!until || until < today) return [];
    const left = Math.round((Date.parse(`${until}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
    return [{ row, name, tone: "approved", title: `Aprovada · conclua até ${formatDay(until)}${left <= 2 ? (left === 0 ? " (vence hoje!)" : ` (faltam ${left} dia(s))`) : ""}`, ...(canSell ? { href: `/loja/solicitacoes/${row.id}/venda`, cta: "Concluir venda" } : { href: `/loja/solicitacoes/${row.id}`, cta: "Ver pedido" }) }];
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
    ...(entryPending ?? []).flatMap((row) => followUp(row.id, "entradas", `${row.entry_charge_method === "store_pix" ? "Repasse da loja pendente" : "Entrada não paga"} desde ${formatDay(localDay(row.created_at))}`, "entrada", row.entry_charge_method === "store_pix" ? "Fazer repasse" : "Ver entrada")),
    ...(contractPending ?? []).flatMap((row) => followUp(row.sale_id, "contratos", `Contrato aguardando aceite desde ${formatDay(localDay(row.created_at))}`, "aceite", "Fazer aceite")),
    ...(reminders ?? []).map((note) => {
      const customer = note.customers as unknown as { full_name: string } | null;
      return { key: note.id, kind: "lembretes" as const, name: customer?.full_name ?? "Cliente", tone: "info" as const, title: note.remind_on! < today ? `Lembrete de ${formatDay(note.remind_on!)}` : "Lembrete para hoje", detail: note.body.length > 100 ? `${note.body.slice(0, 100)}…` : note.body, href: `/loja/clientes/${note.customer_id}`, cta: "Abrir cliente" };
    }),
  ];
  const progress = setup ? storeSetupProgress({ addressLine: setup[0].data?.address_line, phone: setup[0].data?.phone, whatsapp: setup[0].data?.whatsapp,
    productCount: setup[1].count ?? 0, submittedApplicationsCount: setup[2].count ?? 0 }) : null;
  const setupSteps = progress ? [
    { key: "dados", label: "Completar os dados da loja", done: progress.storeData, href: "/loja/perfil", guide: "dados-da-loja", hint: "Endereço e WhatsApp aparecem no carnê e no link da ficha online." },
    { key: "produto", label: "Cadastrar um produto", done: progress.product, href: "/loja/produtos/novo", guide: "cadastrar-produto", hint: "Com o preço cadastrado, a simulação e a solicitação já vêm preenchidas." },
    { key: "simulacao", label: "Fazer a primeira simulação", done: progress.simulation, href: "/loja/simulador", guide: "simular-parcelas", hint: "Mostre ao cliente a entrada e as parcelas antes de pedir os documentos." },
    { key: "solicitacao", label: "Enviar a primeira solicitação", done: progress.request, href: "/loja/solicitacoes/nova", guide: "nova-solicitacao", hint: "Preencha a ficha com o cliente e anexe os documentos." },
  ] : [];
  // New store (no sale yet): the checklist leads the page until every step is done.
  const setupDone = setupSteps.filter((step) => step.done).length;
  const showSetup = !completed.error && (completed.count ?? 0) === 0 && setupDone < setupSteps.length;
  const nextSetup = setupSteps.find((step) => !step.done);
  const consultedAt = new Date().toISOString();
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(new Date(consultedAt)));
  const greeting = `${hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite"}${firstName ? `, ${firstName}` : ""}`;
  const monthSoldCents = soldByMonth[soldByMonth.length - 1].value;
  // Month so far vs. the same days of last month (same rule as the sales-drop notice); hidden without last month's sales.
  const lastSameDays = Number(bench?.last_month_same_day_cents ?? 0);
  const monthChange = lastSameDays > 0 ? Math.round((Number(bench!.month_to_date_cents) - lastSameDays) / lastSameDays * 100) : null;
  const payoutParts = [
    { label: "Aguardando aprovação", cents: payoutTotal(["awaiting_approval"]), tone: " is-soft" },
    { label: "Aguardando envio", cents: payoutTotal(["pending"]), tone: "" },
    { label: "Em processamento", cents: payoutTotal(["processing"]), tone: " is-mid" },
  ];
  const summaryUnavailable = Boolean(summaryError || !summary);
  const todosUnavailable = Boolean(actionable.error || remindersError || entryPendingError || contractPendingError);
  const goalTarget = Number(storeGoal?.target_cents ?? 0);
  const goalDone = Math.max(0, Number(storeGoal?.done_cents ?? 0));
  const goalProgress = goalTarget > 0 ? Math.min(100, Math.round(goalDone / goalTarget * 100)) : 0;
  // Header shortcuts this profile may open (same rules as the menu); the rest of the list never reaches the browser.
  const shortcutKeys = [...(canSell ? ["simulador", "consulta"] : []), "clientes", "fichas", "produtos", ...(seesMoney ? ["recebimentos"] : [])];
  const counterRequest = recent.rows.find(row => row.customer_waiting && ["submitted", "in_review"].includes(row.status));
  const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
  const formNames = (newFormRows ?? []).slice(0, 3).map((row) => row.full_name.trim().split(/\s+/)[0]).filter(Boolean);

  // Notices in priority order (the approvals about to expire are already in "Próximas ações").
  const notices = [
    dueSetup && <div key="setup" className="form-error mb-3" role="alert">A taxa de adesão venceu em {formatDay(dueSetup.due_on)}. Se não for paga, a loja é bloqueada para novas solicitações e vendas. <Link href="/loja/mensalidade" className="font-bold underline action-control">Pagar agora</Link></div>,
    !dueSetup && dueFees.length > 0 && <div key="fees" className="ob-card store-strip is-bad" role="alert"><span className="store-strip-icon" aria-hidden><Receipt size={18} /></span><span className="store-strip-text"><strong>{dueFees.length === 1 ? "Mensalidade do sistema vencida" : `${dueFees.length} mensalidades do sistema vencidas`}</strong><small>Total de {formatCents(dueFees.reduce((sum, fee) => sum + Number(fee.amount_cents), 0))}</small></span><Link href="/loja/mensalidade" className="ob-btn is-dark">Pagar com Pix</Link></div>,
    canSell && Boolean(newForms) && <section key="forms" className="ob-card store-strip" aria-labelledby="store-forms-title"><span className="store-strip-avatars" aria-hidden>{(newFormRows ?? []).slice(0, 3).map((row) => <i key={row.id}>{initials(row.full_name)}</i>)}{(newForms ?? 0) > 3 && <i>+{(newForms ?? 0) - 3}</i>}</span><span className="store-strip-text"><strong id="store-forms-title">{newForms === 1 ? "1 ficha online nova" : `${newForms} fichas online novas`}</strong><small>{formNames.length ? `${formNames.join(", ")}${(newForms ?? 0) > formNames.length ? " e outros" : ""} esperando atendimento` : "Clientes esperando atendimento"}</small></span><Link href="/loja/fichas" className="ob-btn is-dark">Abrir fichas</Link></section>,
    unread.length > 0 && <Link key="news" href="/loja/comunicados" className="info-banner home-forms-banner">Comunicado da CredMaisPay: {unread[0].title}{unread.length > 1 ? ` (+${unread.length - 1})` : ""}. <strong>Ler</strong></Link>,
    birthdayCount > 0 && <Link key="birthday" href="/loja/clientes?filtro=aniversario_hoje" className="info-banner home-forms-banner"><Cake size={15} className="mr-1 inline" />{birthdayCount} cliente(s) fazem aniversário hoje. <strong>Mandar parabéns</strong></Link>,
    lateSales > 0 && <Link key="late" href="/loja/clientes?filtro=atraso" className="info-banner home-forms-banner">{lateSales} venda(s) com parcela em atraso. A CredMaisPay já está cobrando; se o cliente aparecer na loja, oriente o pagamento. <strong>Ver clientes</strong></Link>,
    salesDrop && canSell && <Link key="drop" href="/loja/recompra" className="info-banner home-forms-banner">As vendas deste mês estão abaixo do mesmo período do mês passado ({formatCents(Number(bench!.month_to_date_cents))} contra {formatCents(Number(bench!.last_month_same_day_cents))}). <strong>Ver clientes para nova compra</strong></Link>,
  ].filter(Boolean);

  const extraNotices = notices.filter((notice) => notice && !["setup", "fees", "forms"].includes(String(notice.key)));
  const nextTodos = todos.slice(0, 3);
  const otherTodos = todos.slice(nextTodos.length);
  const renderTodo = (todo: TodoItem, index: number) => (
    <li key={todo.key}>
      <div className={index === 0 ? "is-hot" : undefined}>
        <span className="ob-ico" aria-hidden>{index + 1}</span>
        <span className="ob-txt"><strong>{todo.title}</strong><small>{todo.name}</small></span>
        <Link href={todo.href} className="ob-btn bento-next-action" aria-label={`${todo.cta}: ${todo.name}`}>{todo.cta}</Link>
      </div>
    </li>
  );
  const counterName = counterRequest && !recent.error ? recent.customers.get(counterRequest.customer_id) ?? "Cliente" : null;

  // Sparkline (month sales) and month bars, both in ink: the current month is the solid one.
  const monthMax = Math.max(1, ...soldByMonth.map((row) => row.value));
  const sparkPoints = soldByMonth.map((row, index) => `${index * 20},${38 - Math.round(row.value / monthMax * 32)}`).join(" ");
  const inReviewCount = Number(inReview.count ?? 0);
  const dayLabel = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" }).format(new Date(consultedAt));

  // Bento grid: every card has a fixed area per breakpoint (store-dashboard.css), so rows close without gaps.
  return <div className="page-content store-home store-bento ob-page">
    <header className="ob-hello">
      <div><p>{dayLabel} · {storeName} · atualizado às <time dateTime={consultedAt}>{new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(consultedAt))}</time></p><h1>{greeting}</h1></div>
      <div className="ob-acts">
        {canSell ? <>
          <Link className="ob-btn is-dark" href="/loja/solicitacoes/nova">Nova solicitação <ArrowRight size={16} aria-hidden /></Link>
          <Link className="ob-btn" href="/loja/solicitacoes?filtro=acao">Precisa de ação</Link>
        </> : <Link className="ob-btn is-dark" href={seesMoney ? "/loja/financeiro" : "/loja/solicitacoes"}>{seesMoney ? "Visão financeira" : "Ver solicitações"} <ArrowRight size={16} aria-hidden /></Link>}
        <Link className="ob-chip" href="/loja/modulos">Todos os módulos</Link>
      </div>
    </header>

    {showSetup && <section className="ob-card bento-start" aria-labelledby="store-start-title">
      <div className="ob-head"><div><h2 id="store-start-title">Primeiros passos</h2>{nextSetup && <p>Próximo: {nextSetup.label}. {nextSetup.hint}</p>}</div><span className="count-pill">{setupDone} de {setupSteps.length}</span></div>
      <span className="bento-start-bar" role="progressbar" aria-valuemin={0} aria-valuemax={setupSteps.length} aria-valuenow={setupDone} aria-label="Primeiros passos concluídos"><span className="om-grow" style={{ width: `${setupDone / setupSteps.length * 100}%` }} /></span>
      <ol className="bento-start-list">{setupSteps.map((step) => <li key={step.key} className={step.done ? "is-done" : step === nextSetup ? "is-next" : undefined}>
        {step.done ? <CheckCircle2 size={18} aria-hidden /> : <Circle size={18} aria-hidden />}
        <span>{step.done ? step.label : <Link href={step.href}>{step.label}</Link>}<span className="screen-reader-only">{step.done ? ", feito" : ", pendente"}</span></span>
        <Link className="ob-chip" href={`/loja/tutorial/${step.guide}`} aria-label={`Guia: ${step.label}`}><BookOpen size={16} aria-hidden /> Guia</Link>
      </li>)}</ol>
    </section>}

    <div className="bento-attention">
      {(summaryUnavailable || inReview.error || payoutUnavailable || (!seesMoney && todayApprovals.error)) && <ErrorNote retry>Alguns indicadores não puderam ser carregados. Os valores indisponíveis aparecem como —.</ErrorNote>}
      {noPermission && <div className="form-error" role="alert">Seu perfil não tem acesso a essa área. Fale com o responsável da loja.</div>}
      <QueuePauseNotice client={client} />
      {notices.filter((notice) => notice && notice.key === "setup")}
      {/* Fee and online-form strips share one row on desktop and stack on phones. */}
      {notices.some((notice) => notice && ["fees", "forms"].includes(String(notice.key))) && <div className="bento-strips">{notices.filter((notice) => notice && ["fees", "forms"].includes(String(notice.key)))}</div>}
      {!terms && <form action={acceptStaffTerms} className="detail-card terms-card"><strong>Termo de responsabilidade</strong><p>Ao usar o painel, você se compromete a: cadastrar dados verdadeiros conforme os documentos; não compartilhar dados de clientes (LGPD); não cobrar parcelas no caixa nem emitir boletos próprios; e informar à CredMaisPay qualquer suspeita de fraude.</p><button className="button-primary" type="submit">Li e aceito</button></form>}
    </div>

    <div className={`bento-grid${seesMoney ? " has-money" : ""}`}>
      <h2 className="screen-reader-only">O movimento da loja hoje, {formatDay(today)}</h2>
      <section className="ob-card ob-dark bento-focus" aria-labelledby="store-counter-title">
        <div className="ob-head"><h2 id="store-counter-title">Agora no balcão</h2>{counterRequest && !recent.error ? <WaitTimer since={counterRequest.submitted_at ?? counterRequest.created_at} /> : <span className="ob-quiet"><span className="om-live" aria-hidden="true" /> ao vivo</span>}</div>
        {recent.error ? <ErrorNote retry>Não foi possível consultar os atendimentos. Atualize a página.</ErrorNote> : counterRequest ? <div className="store-counter-focus">
          <div className="bento-counter-title"><small>{counterRequest.protocol} · {counterRequest.status === "in_review" ? "em análise" : "aguardando operador"}</small><strong className="ob-dark-title">{counterName}</strong></div>
          <p>{counterRequest.sale_description ?? "Produto não informado"} · {counterRequest.proposed_installment_count} × {formatCents(counterRequest.proposed_installment_cents)} · {PAYMENT_FREQUENCY_LABELS[counterRequest.proposed_payment_frequency].toLowerCase()}</p>
          <ol className="bento-steps" aria-label="Etapas do atendimento"><li className="is-done">Enviada</li><li className={counterRequest.status === "in_review" ? "is-current" : ""} aria-current={counterRequest.status === "in_review" ? "step" : undefined}>Em análise</li><li>Resposta</li><li>Venda</li></ol>
          <Link className="ob-white-btn" href={`/loja/solicitacoes/${counterRequest.id}`}>Acompanhar {formatCents(counterRequest.proposed_sale_amount_cents)} <ArrowRight size={16} aria-hidden /></Link>
        </div> : <div className="store-counter-focus is-empty">
          <small>Ninguém esperando agora</small><strong className="ob-dark-title">Balcão livre</strong>
          <p>Quando um cliente aguardar a análise na loja, ele aparece aqui com o tempo de espera.</p>
        </div>}
        <div className="bento-next">
          <div className="ob-head"><h3>Próximas ações</h3><span className="count-pill">{todos.length}</span></div>
          {todosUnavailable && <ErrorNote retry>Não foi possível carregar todas as próximas ações.</ErrorNote>}
          {nextTodos.length === 0 && !todosUnavailable && <p className="ob-quiet"><CheckCircle2 size={16} aria-hidden /> Nada pendente agora. Aprovações, entradas e lembretes aparecem aqui.</p>}
          {nextTodos.length > 0 && <ol className="ob-list om-stagger">{nextTodos.map(renderTodo)}</ol>}
          {otherTodos.length > 0 && <details className="bento-fold">
            <summary>{otherTodos.length === 1 ? "Mais 1 ação" : `Mais ${otherTodos.length} ações`}</summary>
            <ol className="ob-list" start={nextTodos.length + 1}>{otherTodos.map((todo, index) => renderTodo(todo, nextTodos.length + index))}</ol>
          </details>}
          {todos.length > 3 && <Link href="#pendencias" className="table-link">Ver todas as {todos.length} ações <ArrowRight size={14} aria-hidden /></Link>}
        </div>
      </section>

      <section className="ob-card bento-m1" aria-labelledby="store-month-title">
        <div className="ob-head"><div className="st-hint-row"><h2 id="store-month-title">Vendas no mês</h2><MoneyHint term="Vendas no mês">Soma do valor dos produtos vendidos neste mês (horário de Brasília), sem as vendas canceladas. É o valor da venda, não o que a loja recebe.</MoneyHint></div>{summaryUnavailable ? <ShoppingBag size={17} aria-hidden /> : <svg className="bento-spark" viewBox="0 0 100 40" aria-hidden="true"><polyline className="om-draw" pathLength={1000} points={sparkPoints} fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /></svg>}</div>
        <div className="ob-kpi"><div><strong className="ob-big">{summaryUnavailable ? "—" : formatCents(monthSoldCents)}</strong>{!summaryUnavailable && monthChange !== null && <small className={`st-change${monthChange < 0 ? " is-down" : ""}`}>{monthChange > 0 ? "+" : monthChange < 0 ? "−" : ""}{Math.abs(monthChange)}% vs. os mesmos dias do mês passado</small>}<small>{summaryUnavailable ? "Valor indisponível" : <>Hoje: <CountUp value={todaySalesCount} /> venda(s), {formatCents(todaySoldCents)}</>}</small></div></div>
      </section>
      <Link className="ob-card om-lift bento-m2" href="/loja/solicitacoes?filtro=andamento">
        <div className="ob-head"><h2>Em análise</h2><span className="ob-arrow"><Clock3 size={15} aria-hidden /></span></div>
        <div className="ob-kpi"><div><strong className="ob-big">{inReview.error ? "—" : <CountUp value={inReviewCount} />}</strong><small>Na fila da CredMaisPay</small></div><span className="ob-ticks" aria-hidden="true">{Array.from({ length: 12 }, (_, index) => <i key={index} className={index < inReviewCount ? "is-on" : undefined} />)}</span></div>
      </Link>
      <Link className="ob-card om-lift bento-m3" href={"/loja/solicitacoes?filtro=andamento&loja=1"}>
        <div className="ob-head"><h2>Esperando na loja</h2>{!summaryUnavailable && waitingNow > 0 ? <span className="om-live" aria-label="Ao vivo" /> : <span className="ob-arrow"><Hourglass size={15} aria-hidden /></span>}</div>
        <div className="ob-kpi"><div><strong className="ob-big">{summaryUnavailable ? "—" : <CountUp value={waitingNow} />}</strong><small>{waitingNow > 0 ? "Cliente(s) aguardando a análise agora" : "Ninguém aguardando a análise agora"}</small></div></div>
      </Link>

      {seesMoney ? <section className="ob-card bento-money" aria-labelledby="store-payout-overview-title">
        <div className="ob-head"><div className="st-hint-row"><h2 id="store-payout-overview-title">A receber</h2><MoneyHint term="A receber">Soma das antecipações em aprovação, liberadas ou em envio. Os envios que precisam de conferência aparecem em Em revisão.</MoneyHint></div><Link href="/loja/repasses" className="ob-arrow" aria-label="Abrir recebimentos"><ArrowRight size={16} aria-hidden /></Link></div>
        {payoutUnavailable ? <ErrorNote retry>Não foi possível consultar os valores das antecipações.</ErrorNote> : <>
          <strong className="ob-big">{formatCents(toReceive)}</strong>
          <div className="bento-split om-grow" aria-hidden="true">{toReceive > 0 && payoutParts.filter((part) => part.cents > 0).map((part) => <i key={part.label} className={part.tone} style={{ width: `${part.cents / toReceive * 100}%` }} />)}</div>
          <dl className="bento-legend">{payoutParts.map((part) => <div key={part.label}><dt><i className={part.tone} aria-hidden />{part.label}</dt><dd>{formatCents(part.cents)}</dd></div>)}</dl>
          {payoutRows.some((row) => row.status === "failed" && Number(row.payout_count) > 0) && <Link className="row-subtle-link" href="/loja/repasses?filtro=revisao#extrato">Em revisão · {formatCents(payoutInReview)}</Link>}
        </>}
      </section> : <Link className="ob-card om-lift bento-money" href="/loja/solicitacoes?filtro=acao">
        <div className="ob-head"><h2>Aprovadas hoje</h2><span className="ob-arrow"><CheckCircle2 size={15} aria-hidden /></span></div>
        <div className="ob-kpi"><div><strong className="ob-big">{todayApprovals.error ? "—" : <CountUp value={Number(todayApprovals.count ?? 0)} />}</strong><small>Consulte a validade para concluir a venda</small></div></div>
      </Link>}

      <section id="resultados" className="ob-card bento-chart" aria-labelledby="store-evolution">
        <div className="ob-head"><div><h2 id="store-evolution">Vendas por mês</h2><p>{summaryUnavailable ? "Histórico indisponível" : `${formatCents(monthSoldCents)} neste mês`}</p></div><span className="ob-chip">{chartPeriod}</span></div>
        {summaryUnavailable ? <ErrorNote retry>Não foi possível carregar o histórico mensal.</ErrorNote> : <ol className="ob-hist bento-hist" aria-label={`Valor vendido por mês, ${chartPeriod}`}>{soldByMonth.map((row, index) => <li key={row.key} className={index === soldByMonth.length - 1 ? "is-on" : undefined} tabIndex={0} aria-label={`${row.label}: ${formatCents(row.value)}`} data-tip={`${row.label}
${formatCents(row.value)}`}>
          <b>{row.value ? formatCents(row.value).replace(/,\d{2}$/, "") : "—"}</b><i className="om-grow-y" style={{ height: Math.max(4, Math.round(row.value / monthMax * 120)), animationDelay: `${index * 0.06}s` }} />{row.label}</li>)}</ol>}
        {!summaryUnavailable && (approvalRate !== null || avgWait !== null) && <p className="ob-quiet">Análises dos últimos 90 dias: {approvalRate !== null ? `${approvalRate}% aprovadas` : "sem decisões"}{avgWait !== null ? ` · primeira resposta em ${avgWait < 60 ? `${avgWait} min` : `${Math.round(avgWait / 6) / 10} h`.replace(".", ",")} em média` : ""}.</p>}
      </section>

      <section className="ob-card bento-recent" aria-labelledby="store-recent-applications">
        <div className="ob-head"><div><h2 id="store-recent-applications">Solicitações recentes</h2><p>As 8 últimas, da mais nova para a mais antiga</p></div><Link href="/loja/solicitacoes" className="ob-chip">Ver todas <ArrowRight size={16} aria-hidden /></Link></div>
        {recent.error && <ErrorNote retry>Não foi possível carregar as solicitações. Atualize a página ou procure o administrador.</ErrorNote>}
        {!recent.error && recent.rows.length === 0 && <div className="bento-empty"><div className="ob-ghost">Cada solicitação enviada aparece aqui com o cliente, o produto, a situação e o valor.</div>{canSell && <Link href="/loja/solicitacoes/nova" className="ob-btn is-dark"><span className="ob-btn-icon"><FilePlus2 size={16} aria-hidden /></span> Criar primeira solicitação</Link>}</div>}
        {recent.rows.length > 0 && <table className="data-table bento-table">
          <caption className="screen-reader-only">Até 8 solicitações mais recentes, conforme seu perfil</caption>
          <thead><tr><th scope="col">Cliente</th><th scope="col">Produto</th><th scope="col">Situação</th><th scope="col" className="is-money">Valor</th><th scope="col"><span className="screen-reader-only">Ação</span></th></tr></thead>
          <tbody className="om-stagger">{recent.rows.map((row) => {
            const canComplete = canSell && row.status === "approved" && (validUntil.get(row.id) ?? "") >= today;
            const name = recent.customers.get(row.customer_id) ?? "Cliente";
            return <tr key={row.id}>
              <td><span className="screen-reader-only">Cliente: </span><span className="bento-who"><span aria-hidden>{initials(name)}</span><span><IntentLink href={`/loja/solicitacoes/${row.id}`} className="table-link" aria-label={`Abrir solicitação ${row.protocol} de ${name}`}>{name}</IntentLink><small>{row.protocol}</small></span></span></td>
              <td><span className="screen-reader-only">Produto: </span>{row.sale_description ?? "Produto não informado"}<small>{row.proposed_installment_count} parcelas · {PAYMENT_FREQUENCY_LABELS[row.proposed_payment_frequency].toLowerCase()}</small></td>
              <td><span className="screen-reader-only">Situação: </span><ApplicationStatus status={row.status} store /></td>
              <td className="is-money"><span className="screen-reader-only">Valor: </span>{formatCents(row.proposed_sale_amount_cents)}</td>
              <td><span className="screen-reader-only">Ação: </span>{canComplete ? <Link className="button-primary" href={`/loja/solicitacoes/${row.id}`}>Concluir venda</Link> : row.status === "needs_information" ? <Link className="button-secondary" href={`/loja/solicitacoes/${row.id}`}>Ver pedido</Link> : null}</td>
            </tr>;
          })}</tbody>
        </table>}
      </section>

      <aside className="ob-card bento-tools" aria-label="Ferramentas de atendimento">
        {canSell ? <CpfLookup compact allowPaidConsultation={storeCan(membership, "consultas")} /> : <><div className="ob-head"><h2>Hoje na loja</h2></div><dl className="bento-legend">
          <div><dt>Solicitações enviadas</dt><dd>{todayApps.error ? "—" : todayApps.count ?? 0}</dd></div>
          <div><dt>Vendas concluídas · total</dt><dd>{completed.error ? "—" : completed.count ?? 0}</dd></div>
        </dl></>}
      </aside>

      {todos.length > 3 && <section id="pendencias" className="ob-card bento-todos" aria-labelledby="store-next-actions">
        <div className="ob-head"><div><h2 id="store-next-actions">Todas as próximas ações</h2><p>Aprovações, documentos, entradas, contratos, lembretes e retiradas ópticas.</p></div><span className="count-pill" aria-label={`${todos.length} ações carregadas`}>{todos.length}</span></div>
        <StorePriorityList items={todos} />
      </section>}

      <section className="ob-card bento-extras" aria-labelledby="store-extras-title">
        <div className="ob-head"><h2 id="store-extras-title">Mais da loja</h2></div>
        {canSell && repurchaseCount > 0 && <Link href="/loja/recompra" className="bento-row"><span>Prontos para nova compra <small>{repurchaseCount} cliente(s) com bom histórico</small></span><ArrowRight size={15} aria-hidden /></Link>}
        <details className="bento-fold"><summary>Resultados do dia <span>Atividade e totais</span></summary><dl className="bento-legend">
          <div><dt>Solicitações enviadas hoje</dt><dd>{todayApps.error ? "Indisponível" : todayApps.count ?? 0}</dd></div>
          {seesMoney && <div><dt>Solicitações aprovadas hoje</dt><dd>{todayApprovals.error ? "Indisponível" : todayApprovals.count ?? 0}</dd></div>}
          <div><dt>Vendas concluídas · todo o histórico</dt><dd><Link href="/loja/solicitacoes?filtro=vendidas">{completed.error ? "Indisponível" : completed.count ?? 0}</Link></dd></div>
          {seesMoney && <><div><dt>Antecipações geradas hoje</dt><dd>{summaryUnavailable ? "Indisponível" : `${formatCents(todayPaidCents)} · ${todayPayoutCount}`}</dd></div><div><dt>Antecipações concluídas · total</dt><dd><Link href="/loja/repasses">{payoutUnavailable ? "Indisponível" : formatCents(payoutTotal(["completed"]))}</Link></dd></div></>}
        </dl></details>
        {seesMoney && <details className="bento-fold" open={Boolean(recentPayouts.error)}><summary>Antecipações recentes <span>Últimos 6 registros</span></summary><section aria-labelledby="store-recent-payouts"><h3 id="store-recent-payouts" className="screen-reader-only">Antecipações recentes</h3>
          {recentPayouts.error && <ErrorNote retry>Não foi possível carregar as antecipações.</ErrorNote>}
          {!recentPayouts.error && payouts.length === 0 && <p className="ob-quiet">Nenhuma antecipação ainda. Ela aparece quando a venda é concluída (contrato aceito e entrada paga).</p>}
          {payouts.length > 0 && <ul className="bento-list">{payouts.map((payout) => {
            const sale = saleContexts.get(payout.sale_id);
            const status = STORE_PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
            return <li key={payout.id}><span><strong>{sale?.customerName ?? "Cliente"}</strong><small>{payoutSourceLabel(payout.source)}{sale?.protocol ? ` · ${sale.protocol}` : ""} · {formatDateTime(payout.created_at)}</small></span><span><strong>{formatCents(payout.amount_cents)}</strong><span className={`status-pill ${status.tone}`}>{payout.status === "failed" ? "Em revisão" : status.label}</span></span></li>;
          })}</ul>}
          </section><details className="bento-fold-inner"><summary>Evolução das antecipações</summary><LineChart title="Antecipações geradas" caption={`Valores gerados, exceto cancelados · ${chartPeriod}`} points={paidByMonth.map((row) => ({ ...row, display: formatCents(row.value) }))} /></details>
        </details>}
        {canSell && <details className="bento-fold"><summary>Contatos para acompanhar <span>Orçamentos, retornos e interesses</span></summary><StoreCommercialAlerts /></details>}
        {extraNotices.length > 0 && <details className="bento-fold"><summary>Novidades e oportunidades <span>Comunicados e oportunidades</span></summary><div className="bento-notices">{extraNotices}</div></details>}
        {askNps && terms && <details className="bento-fold"><summary>Como está sua experiência? <span>Avalie o crediário CredMaisPay</span></summary><form action={sendStoreNps} className="nps-card"><fieldset><legend>De 0 a 10, quanto você recomendaria o crediário CredMaisPay para outra loja?</legend><div className="nps-scale">{Array.from({ length: 11 }, (_, value) => <label key={value}><input type="radio" name="score" value={value} required /><span>{value}</span></label>)}</div></fieldset><label htmlFor="store-nps-comment">Comentário (opcional)</label><input id="store-nps-comment" name="comment" maxLength={1000} /><button className="button-secondary" type="submit">Enviar avaliação</button></form></details>}
      </section>
    </div>
    <section className="ob-card bento-shortcuts" aria-labelledby="store-favorites-title">
      <div className="ob-head"><h2 id="store-favorites-title">Atalhos favoritos</h2></div>
      <HomeShortcuts allowed={shortcutKeys} defaults={shortcutKeys.slice(0, 2)} />
    </section>
    {membership.role === "store_admin" && goalTarget > 0 && <section className="ob-card bento-goal" aria-labelledby="store-goal-title">
      <svg className="bento-gauge" viewBox="0 0 220 124" role="img" aria-label={`${goalProgress}% da meta do mês`}><path d="M20 114 A90 90 0 0 1 200 114" stroke="var(--surface-soft)" strokeWidth="16" fill="none" strokeLinecap="round" /><path className="om-draw" style={{ "--om-to": 1000 - goalProgress * 10 } as CSSProperties} d="M20 114 A90 90 0 0 1 200 114" stroke="var(--ink)" strokeWidth="16" fill="none" strokeLinecap="round" pathLength={1000} /><text x="110" y="106" textAnchor="middle">{goalProgress}%</text></svg>
      <div><h2 id="store-goal-title">Meta da loja no mês</h2><p className="bento-goal-money">{formatCents(goalDone)} <span>de {formatCents(goalTarget)}</span></p><small>{goalDone < goalTarget ? `Faltam ${formatCents(goalTarget - goalDone)} para a meta.` : "Meta atingida."}</small></div>
      {membership.role === "store_admin" && <Link className="ob-chip" href="/loja/desempenho">Ver meta da loja <ArrowRight size={16} aria-hidden /></Link>}
    </section>}
  </div>;
}
