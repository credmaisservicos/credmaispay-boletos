import Link from "next/link";
import { ArrowRight, Banknote, Calculator, CheckCircle2, Clock3, FilePlus2, Repeat, ShoppingBag } from "lucide-react";
import { ApplicationStatus, ErrorNote, Metric } from "@/components/ui";
import { CpfLookup } from "@/components/store/cpf-lookup";
import { QueuePauseNotice } from "@/components/store/queue-pause-notice";
import { acceptStaffTerms, sendStoreNps } from "@/app/actions/wave3";
import { MonthBars } from "@/components/month-bars";
import { addDays } from "@/lib/ui/dates";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { loadSaleContexts } from "@/lib/queries/billing";
import { loadApplicationRows, loadApprovalValidity } from "@/lib/queries/applications";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { STORE_PAYOUT_STATUS, formatCents, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";

/** True when the instant is older than `days` days. */
const olderThanDays = (iso: string, days: number) => Date.parse(iso) < Date.now() - days * 86_400_000;

export default async function StoreHomePage({ searchParams }: { searchParams: Promise<{ permissao?: string }> }) {
  const { client, storeId, user, membership } = await requireStore();
  const noPermission = Boolean((await searchParams).permissao);
  const today = todayInBrazil();
  const sixMonthsAgo = `${addDays(today, -185).slice(0, 7)}-01`;
  const since90 = `${addDays(today, -90)}T00:00:00-03:00`;
  const todayStart = new Date(`${today}T00:00:00-03:00`).toISOString();
  // Every independent read in one parallel round trip (they were 10 sequential waves).
  const [
    [{ data: announcements }, { data: announcementReads }],
    [{ data: storeInsights }, { data: benchmarkData }],
    [{ data: terms }, { data: lastNps }],
    { data: pinned },
    { count: newForms },
    [recent, actionable, inReview, completed, payoutSummary, recentPayouts, lateFees],
    [{ data: monthSales }, { data: monthPayouts }],
    [{ data: decided }, { data: submittedApps }],
    { data: lateRows },
    [todayApps, todayApprovals, todaySales, todayPayouts],
    { data: repurchase },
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
    loadApplicationRows(client, { storeId, limit: 8, ascending: false }),
    loadApplicationRows(client, { storeId, limit: 200, ascending: false, statuses: ["needs_information", "approved"] }),
    client.from("applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).in("status", ["submitted", "in_review"]),
    client.from("applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("status", "sale_completed"),
    client.rpc("payout_summary", { p_store_id: storeId }),
    client.from("store_payouts").select("id, sale_id, source, amount_cents, status, created_at")
      .eq("store_id", storeId).order("created_at", { ascending: false }).limit(6),
    client.from("store_fees").select("id, kind, amount_cents, due_on").eq("store_id", storeId).eq("status", "open").lte("due_on", today),
   ]),
   // Last 6 months: sales (sold value) and payouts generated, for the two charts.
   Promise.all([
    client.from("sales").select("sale_amount_cents, created_at, status").eq("store_id", storeId).gte("created_at", `${sixMonthsAgo}T00:00:00-03:00`).limit(5000),
    client.from("store_payouts").select("amount_cents, created_at, status").eq("store_id", storeId).gte("created_at", `${sixMonthsAgo}T00:00:00-03:00`).limit(10000),
   ]),
   Promise.all([
    client.from("application_decisions").select("application_id, action, created_at").eq("store_id", storeId).gte("created_at", since90).order("created_at").limit(2000),
    client.from("applications").select("id, submitted_at, created_at").eq("store_id", storeId).gte("created_at", since90).limit(2000),
   ]),
   client.from("installments").select("sale_id").eq("store_id", storeId).not("status", "in", "(paid,cancelled)").lt("due_on", today).limit(5000),
   // "Today" widgets: since midnight in Brazil, as on the TV panel.
   Promise.all([
    client.from("applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).gte("submitted_at", todayStart),
    client.from("application_decisions").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("action", "approved").gte("created_at", todayStart),
    client.from("sales").select("sale_amount_cents").eq("store_id", storeId).neq("status", "cancelled").gte("created_at", todayStart).limit(500),
    client.from("store_payouts").select("amount_cents").eq("store_id", storeId).neq("status", "cancelled").gte("created_at", todayStart).limit(1000),
   ]),
   client.rpc("store_repurchase_candidates"),
  ]);
  const unread = (announcements ?? []).filter((item) => !(announcementReads ?? []).some((row) => row.announcement_id === item.id));
  const bench = benchmarkData as { approvals_expiring: number; month_to_date_cents: number; last_month_same_day_cents: number } | null;
  const salesDrop = bench && Number(bench.last_month_same_day_cents) > 0 && Number(bench.month_to_date_cents) < Number(bench.last_month_same_day_cents) * 0.6;
  const storeGoal = ((storeInsights as { goals?: { user_id: string | null; target_cents: number; done_cents: number }[] } | null)?.goals ?? []).find((goal) => goal.user_id === null);
  const askNps = membership.role === "store_admin" && (!lastNps || olderThanDays(lastNps.created_at, 90));
  // Money (payouts) only for who has the financial profile; sellers see sales and pending actions.
  const seesMoney = storeCan(membership, "financeiro");
  const repurchaseCount = Array.isArray(repurchase) ? repurchase.length : 0;

  const monthKeys = Array.from({ length: 6 }, (_, index) => { const date = new Date(`${today.slice(0, 7)}-15T12:00:00Z`); date.setUTCMonth(date.getUTCMonth() - (5 - index)); return date.toISOString().slice(0, 7); });
  const monthOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso)).slice(0, 7);
  const monthLabel = (key: string) => new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${key}-15T12:00:00Z`)).replace(".", "");
  const sumBy = (rows: { amount: number; created_at: string }[]) => monthKeys.map((key) => ({ key, label: monthLabel(key), value: rows.filter((row) => monthOf(row.created_at) === key).reduce((sum, row) => sum + row.amount, 0) }));
  const soldByMonth = sumBy((monthSales ?? []).filter((row) => row.status !== "cancelled").map((row) => ({ amount: Number(row.sale_amount_cents), created_at: row.created_at })));
  const paidByMonth = sumBy((monthPayouts ?? []).filter((row) => row.status !== "cancelled").map((row) => ({ amount: Number(row.amount_cents), created_at: row.created_at })));

  const firstDecision = new Map<string, { action: string; at: string }>();
  for (const row of decided ?? []) if (!firstDecision.has(row.application_id)) firstDecision.set(row.application_id, { action: row.action, at: row.created_at });
  const finals = (decided ?? []).filter((row) => row.action !== "needs_information");
  const approvedCount = finals.filter((row) => row.action === "approved").length;
  const approvalRate = finals.length ? Math.round(approvedCount / finals.length * 100) : null;
  const waits = (submittedApps ?? []).flatMap((app) => { const decision = firstDecision.get(app.id); return decision ? [(Date.parse(decision.at) - Date.parse(app.submitted_at ?? app.created_at)) / 60000] : []; }).filter((minutes) => minutes >= 0);
  const avgWait = waits.length ? Math.round(waits.reduce((sum, value) => sum + value, 0) / waits.length) : null;
  const lateSales = new Set((lateRows ?? []).map((row) => row.sale_id)).size;

  const todaySoldCents = (todaySales.data ?? []).reduce((sum, row) => sum + Number(row.sale_amount_cents), 0);
  const todayPaidCents = (todayPayouts.data ?? []).reduce((sum, row) => sum + Number(row.amount_cents), 0);

  const approvedIds = actionable.rows.filter((row) => row.status === "approved").map((row) => row.id);

  const dueFees = lateFees.data ?? [];
  const dueSetup = dueFees.find((fee) => fee.kind === "setup");
  const payoutRows = (payoutSummary.data ?? []) as { status: string; payout_count: number; amount_cents: number }[];
  const payoutTotal = (statuses: string[]) => payoutRows.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const toReceive = payoutTotal(["pending", "processing", "failed"]);
  const payouts = recentPayouts.data ?? [];
  const [validUntil, saleContexts] = await Promise.all([loadApprovalValidity(client, approvedIds), loadSaleContexts(client, payouts.map((item) => item.sale_id))]);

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

  // Notices in priority order (the approvals about to expire are already in "Precisa da sua ação").
  const notices = [
    dueSetup && <div key="setup" className="form-error mb-3" role="alert">A taxa de adesão venceu em {formatDay(dueSetup.due_on)}. Se não for paga, a loja é bloqueada para novas solicitações e vendas. <Link href="/loja/mensalidade" className="font-bold underline">Pagar agora</Link></div>,
    !dueSetup && dueFees.length > 0 && <div key="fees" className="form-error mb-3" role="alert">Há {dueFees.length} mensalidade(s) do sistema vencida(s), no total de {formatCents(dueFees.reduce((sum, fee) => sum + Number(fee.amount_cents), 0))}. <Link href="/loja/mensalidade" className="font-bold underline">Pagar agora</Link></div>,
    Boolean(newForms) && <Link key="forms" href="/loja/fichas" className="info-banner home-forms-banner">{newForms} ficha(s) online nova(s) de clientes esperando atendimento. <strong>Abrir fichas</strong></Link>,
    unread.length > 0 && <Link key="news" href="/loja/comunicados" className="info-banner home-forms-banner">Comunicado da CredMaisPay: {unread[0].title}{unread.length > 1 ? ` (+${unread.length - 1})` : ""}. <strong>Ler</strong></Link>,
    lateSales > 0 && <Link key="late" href="/loja/clientes?filtro=atraso" className="info-banner home-forms-banner">{lateSales} venda(s) com parcela em atraso. A CredMaisPay já está cobrando; se o cliente aparecer na loja, oriente o pagamento. <strong>Ver clientes</strong></Link>,
    salesDrop && <Link key="drop" href="/loja/recompra" className="info-banner home-forms-banner">As vendas deste mês estão abaixo do mesmo período do mês passado ({formatCents(Number(bench!.month_to_date_cents))} contra {formatCents(Number(bench!.last_month_same_day_cents))}). <strong>Ver clientes para nova compra</strong></Link>,
    pinned && <Link key="board" href="/loja/mural" className="info-banner home-forms-banner">📌 Mural: {pinned.body.slice(0, 140)}{pinned.body.length > 140 ? "…" : ""}</Link>,
  ].filter(Boolean);

  return <div className="page-content">
    <div className="page-heading">
      <div><p className="eyebrow">Área da loja</p><h1>Visão geral</h1><p>Solicitações que pedem ação, análises em andamento, vendas e repasses da CredMaisPay.</p></div>
      <div className="inline-actions flex-wrap"><Link className="button-secondary tv-link" href="/loja/tv">Painel para TV</Link><Link className="button-secondary" href="/loja/simulador"><Calculator size={15} /> Simular parcelas</Link><Link className="button-primary" href="/loja/solicitacoes/nova"><FilePlus2 size={15} /> Nova solicitação</Link></div>
    </div>

    {noPermission && <div className="form-error mb-4" role="alert">Seu perfil não tem acesso a essa área. Fale com o responsável da loja.</div>}
    <section className="panel mb-3">
      <div className="panel-header"><div><h2>Precisa da sua ação</h2><p>Aprovações a concluir e pedidos de complemento</p></div><span className="count-pill">{actions.length}</span></div>
      {actions.length === 0
        ? <p className="side-empty"><CheckCircle2 size={15} /> Nada pendente para a loja agora.</p>
        : <ul className="action-list">{actions.slice(0, 6).map(({ row, name, tone, title, href, cta }) => <li key={row.id} className={`action-item is-${tone}`}>
          <div className="min-w-0"><strong>{name}</strong><small>{title}</small><small>{row.protocol} · {formatCents(row.proposed_sale_amount_cents)}</small></div>
          <Link href={href} className="button-secondary shrink-0">{cta}</Link>
        </li>)}</ul>}
      {actions.length > 6 && <Link href="/loja/solicitacoes?status=acao" className="panel-more">Ver as {actions.length} pendências <ArrowRight size={13} /></Link>}
    </section>
    {notices.slice(0, 3)}
    {notices.length > 3 && <details className="mb-3"><summary className="table-link cursor-pointer">Ver mais {notices.length - 3} aviso(s)</summary><div className="mt-2">{notices.slice(3)}</div></details>}
    {storeGoal && <Link href="/loja/desempenho" className="goal-banner"><span>Meta do mês: <strong>{formatCents(Number(storeGoal.done_cents))}</strong> de {formatCents(Number(storeGoal.target_cents))}</span><span className="progress-line"><span style={{ width: `${Math.min(100, Math.round(Number(storeGoal.done_cents) / Number(storeGoal.target_cents) * 100))}%` }} /></span></Link>}
    {!terms && <form action={acceptStaffTerms} className="detail-card terms-card mb-3"><strong>Termo de responsabilidade</strong><p>Ao usar o painel, você se compromete a: cadastrar dados verdadeiros conforme os documentos; não compartilhar dados de clientes (LGPD); não cobrar parcelas no caixa nem emitir boletos próprios; e informar à CredMaisPay qualquer suspeita de fraude.</p><button className="button-primary" type="submit">Li e aceito</button></form>}
    {askNps && terms && <form action={sendStoreNps} className="detail-card nps-card mb-3"><strong>De 0 a 10, quanto você recomendaria o crediário CredMaisPay para outra loja?</strong><div className="nps-scale">{Array.from({ length: 11 }, (_, value) => <label key={value}><input type="radio" name="score" value={value} required /><span>{value}</span></label>)}</div><input name="comment" maxLength={1000} placeholder="Comentário (opcional)" /><button className="button-secondary" type="submit">Enviar</button></form>}
    <QueuePauseNotice client={client} />
    <CpfLookup compact />
    {repurchaseCount > 0 && <Link href="/loja/recompra" className="info-banner home-forms-banner mb-3"><Repeat size={15} className="mr-1 inline" />{repurchaseCount} cliente(s) com bom histórico podem comprar de novo. <strong>Ver e chamar no WhatsApp</strong></Link>}
    <section className="metric-grid" aria-label="Hoje na loja">
      <Metric label="Enviadas hoje" value={todayApps.count ?? 0} note="solicitações para análise" icon={<FilePlus2 size={16} />} href="/loja/solicitacoes" />
      <Metric label="Aprovadas hoje" value={todayApprovals.count ?? 0} note="pelo operador CredMaisPay" icon={<CheckCircle2 size={16} />} href="/loja/solicitacoes?status=acao" />
      <Metric label="Vendas hoje" value={(todaySales.data ?? []).length} note={formatCents(todaySoldCents)} icon={<ShoppingBag size={16} />} href="/loja/solicitacoes?status=vendidas" />
      {seesMoney && <Metric label="Repasses hoje" value={formatCents(todayPaidCents)} note={`${(todayPayouts.data ?? []).length} repasse(s) gerado(s)`} icon={<Banknote size={16} />} href="/loja/repasses" />}
    </section>
    <section className="metric-grid" aria-label="Resumo da loja">
      <Metric label="Em análise" value={inReview.count ?? 0} note="com o operador CredMaisPay" icon={<Clock3 size={16} />} href="/loja/solicitacoes?status=andamento" />
      <Metric label="Vendas concluídas" value={completed.count ?? 0} note="no crediário CredMaisPay" icon={<ShoppingBag size={16} />} href="/loja/solicitacoes?status=vendidas" />
      {seesMoney && <Metric label="Liberado, aguardando envio" value={formatCents(toReceive)} note={`já repassado: ${formatCents(payoutTotal(["completed"]))}`} icon={<Banknote size={16} />} href="/loja/repasses" />}
    </section>

    {(approvalRate !== null || avgWait !== null) && <p className="page-footnote !mt-0 mb-3">Últimos 90 dias: {approvalRate !== null ? `${approvalRate}% das análises aprovadas` : "sem decisões"}{avgWait !== null ? ` · resposta da análise em ${avgWait < 60 ? `${avgWait} min` : `${Math.round(avgWait / 6) / 10} h`.replace(".", ",")} em média` : ""}.</p>}
    <div className="settings-columns mb-3">
      <section className="panel p-4"><MonthBars title="Vendas por mês" caption="Valor vendido no crediário · últimos 6 meses" points={soldByMonth.map((row) => ({ ...row, display: formatCents(row.value) }))} /></section>
      {seesMoney && <section className="panel p-4"><MonthBars title="Repasses por mês" caption="Gerados quando o cliente paga · últimos 6 meses" points={paidByMonth.map((row) => ({ ...row, display: formatCents(row.value) }))} /></section>}
    </div>

    <div className="content-grid">
      <section className="panel">
        <div className="panel-header"><div><h2>Solicitações recentes</h2><p>Somente registros desta loja</p></div><Link href="/loja/solicitacoes" className="button-secondary">Ver todas <ArrowRight size={13} /></Link></div>
        {recent.error && <ErrorNote>Não foi possível carregar as solicitações. Atualize a página ou procure o administrador.</ErrorNote>}
        {!recent.error && recent.rows.length === 0 && <div className="empty-state"><p>Nenhuma solicitação enviada ainda.</p><Link href="/loja/solicitacoes/nova" className="button-primary mt-4"><FilePlus2 size={14} /> Criar primeira solicitação</Link></div>}
        {recent.rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[640px]">
          <thead><tr><th>Cliente / protocolo</th><th>Proposta</th><th>Status</th><th>Criada em</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
          <tbody>{recent.rows.map((row) => <tr key={row.id}>
            <td><strong className="block">{recent.customers.get(row.customer_id) ?? "Cliente"}</strong><small>{row.protocol}{row.customer_waiting && row.status === "submitted" ? " · cliente na loja" : ""}</small><Link href={`/loja/solicitacoes/${row.id}`} className="button-primary !min-h-8 !px-3 !mt-1.5 md:!hidden">Abrir</Link></td>
            <td><strong className="block">{formatCents(row.proposed_sale_amount_cents)}</strong><small>{row.proposed_installment_count} × {formatCents(row.proposed_installment_cents)} · {PAYMENT_FREQUENCY_LABELS[row.proposed_payment_frequency]}</small></td>
            <td><ApplicationStatus status={row.status} store /></td>
            <td className="text-muted">{formatDateTime(row.created_at)}</td>
            <td className="text-right"><Link href={`/loja/solicitacoes/${row.id}`} className="table-link">Abrir</Link></td>
          </tr>)}</tbody>
        </table></div>}
      </section>

      {seesMoney && <div className="side-stack">
        <section className="panel">
          <div className="panel-header"><div><h2>Repasses recentes</h2><p>Entrada e principal das parcelas pagas à CredMaisPay</p></div><Banknote size={16} className="text-muted" /></div>
          {recentPayouts.error && <ErrorNote>Não foi possível carregar os repasses.</ErrorNote>}
          {!recentPayouts.error && payouts.length === 0 && <p className="side-empty"><CheckCircle2 size={15} /> Nenhum repasse ainda. Eles aparecem quando o cliente paga a entrada ou uma parcela.</p>}
          {payouts.length > 0 && <ul className="due-list">{payouts.map((payout) => {
            const sale = saleContexts.get(payout.sale_id);
            const status = STORE_PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
            return <li key={payout.id}>
              <span className="due-date">{formatDateTime(payout.created_at).slice(0, 5)}</span>
              <span className="min-w-0"><strong>{sale?.customerName ?? "Cliente"}</strong><small>{payout.source === "entry" ? "Entrada" : payout.source === "agreement" ? "Acordo" : "Parcela"} · {sale?.protocol ?? ""}</small></span>
              <span className="text-right"><strong>{formatCents(payout.amount_cents)}</strong><small>{payout.status === "failed" ? "Em revisão pela CredMaisPay" : status.label}</small></span>
            </li>;
          })}</ul>}
          <Link href="/loja/repasses" className="panel-more">Abrir repasses <ArrowRight size={13} /></Link>
        </section>
      </div>}
    </div>
  </div>;
}
