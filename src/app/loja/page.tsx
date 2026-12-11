import Link from "next/link";
import { IntentLink } from "@/components/intent-link";
import { ArrowRight, BookOpen, CheckCircle2, Circle, Clock3, FilePlus2, Hourglass, Receipt, ShoppingBag } from "lucide-react";
import { ApplicationStatus, ErrorNote } from "@/components/ui";
import { PageHeader } from "@/components/ui/page-header";
import { DataTable } from "@/components/ui/data-table";
import { WaitTimer } from "@/components/wait-timer";
import { CountUp } from "@/components/operator/count-up";
import { StorePriorityList, type StorePriorityItem } from "@/components/store/priority-list";
import { QueuePauseNotice, loadQueuePause } from "@/components/store/queue-pause-notice";
import { DashboardWidget, DashboardWidgetHeader, DashboardWidgetValue } from "@/components/store/dashboard-widgets";
import { acceptStaffTerms } from "@/app/actions/wave3";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { requireStore } from "@/lib/store/context";
import { loadStoreHome } from "@/lib/store/load-home";
import { MoneyHint } from "@/components/store/money-hint";
import { storeCan } from "@/lib/store/permissions";
import { storeSetupProgress } from "@/lib/store/setup-progress.mjs";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";
import "./store-dashboard.css";

export default async function StoreHomePage({ searchParams }: { searchParams: Promise<{ permissao?: string }> }) {
  const context = await requireStore();
  const { client, storeName, membership, mfaEnabled } = context;
  const seesMoney = storeCan(membership, "financeiro");
  const noPermission = Boolean((await searchParams).permissao);
  const today = todayInBrazil();
  const canComplete = storeCan(membership, "vendas_concluir");
  const canAccept = storeCan(membership, "propostas_aceite") && storeCan(membership, "documentos_ler");
  const canComplement = storeCan(membership, "propostas_complementar");
  const canRead = storeCan(membership, "propostas_ler");
  void loadQueuePause(client);

  const {
    terms, newForms, recent, actionable, inReview, completed, payoutSummary, lateFees, summaryData, summaryError,
    reminders, remindersError, entryPending, entryPendingError, contractPending, contractPendingError,
    setup, firstName, followSaleIds, validUntil, approvalValidityError, saleContexts, saleContextError,
  } = await loadStoreHome(context, today);

  const summary = summaryData as { today_sales: { count: number; cents: number }; late_sales: number; waiting_now: number } | null;
  const summaryUnavailable = Boolean(summaryError || !summary);
  const todaySalesCount = Number(summary?.today_sales.count ?? 0);
  const todaySoldCents = Number(summary?.today_sales.cents ?? 0);
  const lateSales = Number(summary?.late_sales ?? 0);
  const waitingNow = Number(summary?.waiting_now ?? 0);
  const dueFees = lateFees.data ?? [];
  const dueSetup = dueFees.find((fee) => fee.kind === "setup");
  const payoutRows = (payoutSummary.data ?? []) as { status: string; amount_cents: number }[];
  const toReceive = payoutRows.filter((row) => ["awaiting_approval", "pending", "processing"].includes(row.status))
    .reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const payoutInReview = payoutRows.filter((row) => row.status === "failed")
    .reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const payoutUnavailable = seesMoney && (Boolean(payoutSummary.error) || !Array.isArray(payoutSummary.data));

  type ActionItem = { row: (typeof actionable.rows)[number]; name: string; tone: "info" | "approved"; title: string; href: string; cta: string };
  const actions = actionable.rows.flatMap((row): ActionItem[] => {
    const name = actionable.customers.get(row.customer_id) ?? "Cliente";
    if (row.status === "needs_information") {
      return [{ row, name, tone: "info", title: "Operador pediu informações", href: `/loja/solicitacoes/${row.id}#pendencia`, cta: canComplement ? "Responder" : "Ver pendência" }];
    }
    const until = validUntil.get(row.id);
    if (!until || until < today) return [];
    const left = Math.round((Date.parse(`${until}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
    return [{ row, name, tone: "approved", title: `Aprovada até ${formatDay(until)}${left === 0 ? " · vence hoje" : ""}`, ...(canComplete ? { href: `/loja/solicitacoes/${row.id}/venda#confirmar-venda`, cta: "Concluir venda" } : { href: `/loja/solicitacoes/${row.id}`, cta: "Ver pedido" }) }];
  });

  const localDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  const followUp = (saleId: string, kind: "entradas" | "contratos", title: string, suffix: string, cta: string, owner: StorePriorityItem["owner"]): StorePriorityItem[] => {
    const sale = saleContexts.get(saleId);
    return sale ? [{ key: `${kind}-${saleId}`, kind, name: sale.customerName, tone: "info", title, owner, detail: sale.protocol, href: `/loja/solicitacoes/${sale.applicationId}${suffix}`, cta }] : [];
  };
  const todos: StorePriorityItem[] = [
    ...actions.sort((a, b) => {
      const deadline = (item: ActionItem) => item.tone === "approved" ? validUntil.get(item.row.id)! : "9999-12-31";
      return deadline(a).localeCompare(deadline(b));
    }).map(({ row, name, tone, title, href, cta }): StorePriorityItem => ({ key: row.id, kind: tone === "approved" ? "aprovadas" : "documentos", name, tone, title, owner: "Loja", detail: `${row.protocol} · ${formatCents(row.proposed_sale_amount_cents)}`, href, cta })),
    ...(contractPending ?? []).flatMap((row) => followUp(row.sale_id, "contratos", `Contrato aguardando aceite desde ${formatDay(localDay(row.created_at))}`, canAccept ? "/venda#contrato" : "#contrato-status", canAccept ? "Enviar link de aceite" : "Ver contrato", "Cliente e loja")),
    ...(entryPending ?? []).flatMap((row) => followUp(row.id, "entradas", `${row.entry_charge_method === "store_pix" ? "Envio da entrada pendente" : "Entrada não paga"} desde ${formatDay(localDay(row.created_at))}`, "#entrada", row.entry_charge_method === "store_pix" ? "Enviar entrada" : "Ver entrada", row.entry_charge_method === "store_pix" ? "Loja" : "Cliente")),
    ...(reminders ?? []).map((note): StorePriorityItem => {
      const customer = note.customers as unknown as { full_name: string } | null;
      return { key: note.id, kind: "lembretes", name: customer?.full_name ?? "Cliente", tone: "info", title: note.remind_on! < today ? `Lembrete de ${formatDay(note.remind_on!)}` : "Lembrete para hoje", owner: "Loja", detail: note.body.length > 100 ? `${note.body.slice(0, 100)}…` : note.body, href: `/loja/clientes/${note.customer_id}`, cta: "Abrir cliente" };
    }),
  ];
  const todosUnavailable = Boolean(actionable.error || remindersError || entryPendingError || contractPendingError || approvalValidityError || (followSaleIds.length && saleContextError));
  const approvedToComplete = actions.filter((item) => item.tone === "approved").length;

  const progress = setup ? storeSetupProgress({ addressLine: setup[0].data?.address_line, phone: setup[0].data?.phone, whatsapp: setup[0].data?.whatsapp,
    productCount: setup[1].count ?? 0, submittedApplicationsCount: setup[2].count ?? 0 }) : null;
  const receivingAccount = setup?.[3];
  const setupSteps = progress ? [
    { key: "recebimento", label: "Conferir a conta de recebimento", done: receivingAccount?.verified === true, href: receivingAccount?.href ?? "/loja/conta#credenciamento", guide: "recebimentos", hint: receivingAccount?.error ? "Abra o credenciamento para consultar de novo." : "Confira a conta cadastrada para receber antecipações." },
    { key: "seguranca", label: "Ativar a verificação em duas etapas", done: Boolean(mfaEnabled), href: "/loja/conta", guide: "verificacao-duas-etapas", hint: "Proteja o acesso às vendas e aos documentos dos clientes." },
    { key: "dados", label: "Completar os dados da loja", done: progress.storeData, href: "/loja/perfil", guide: "dados-da-loja", hint: "Endereço e WhatsApp aparecem no carnê e no link da ficha online." },
  ] : [];
  const setupDone = setupSteps.filter((step) => step.done).length;
  const showSetup = !completed.error && (completed.count ?? 0) === 0 && setupDone < setupSteps.length;
  const nextSetup = setupSteps.find((step) => !step.done);
  const consultedAt = new Date().toISOString();
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(new Date(consultedAt)));
  const greeting = `${hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite"}${firstName ? `, ${firstName}` : ""}`;
  const dayLabel = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" }).format(new Date(consultedAt));
  const counterRequest = recent.rows.find((row) => row.customer_waiting && ["submitted", "in_review"].includes(row.status));
  const counterName = counterRequest && !recent.error ? recent.customers.get(counterRequest.customer_id) ?? "Cliente" : null;
  const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
  const recentRequests = recent.rows.map((row) => {
    const readyToComplete = canComplete && row.status === "approved" && (validUntil.get(row.id) ?? "") >= today;
    const name = recent.customers.get(row.customer_id) ?? "Cliente";
    const href = `/loja/solicitacoes/${row.id}`;
    return {
      id: row.id,
      customer: <span className="bento-who"><span aria-hidden>{initials(name)}</span><span><IntentLink href={href} className="table-link" aria-label={`Abrir solicitação ${row.protocol} de ${name}`}>{name}</IntentLink><small>{row.protocol}</small></span></span>,
      product: <>{row.sale_description ?? "Produto não informado"}<small>{row.proposed_installment_count} parcelas · {PAYMENT_FREQUENCY_LABELS[row.proposed_payment_frequency].toLowerCase()}</small></>,
      status: <ApplicationStatus status={row.status} store />,
      amount: formatCents(row.proposed_sale_amount_cents),
      action: readyToComplete ? <Link className="button-primary" href={`${href}/venda#confirmar-venda`}>Concluir venda</Link>
        : row.status === "needs_information" ? <Link className="button-secondary" href={`${href}#pendencia`}>Ver pendência</Link> : null,
    };
  });

  const notices = [
    dueSetup && <div key="setup" className="form-error" role="alert">A taxa de adesão venceu em {formatDay(dueSetup.due_on)}. Se não for paga, a loja é bloqueada para novas solicitações e vendas. <Link href="/loja/mensalidade" className="font-bold underline action-control">Pagar agora</Link></div>,
    !dueSetup && dueFees.length > 0 && <div key="fees" className="ob-card store-strip is-bad" role="alert"><span className="store-strip-icon" aria-hidden><Receipt size={18} /></span><span className="store-strip-text"><strong>{dueFees.length === 1 ? "Mensalidade do sistema vencida" : `${dueFees.length} mensalidades do sistema vencidas`}</strong><small>Total de {formatCents(dueFees.reduce((sum, fee) => sum + Number(fee.amount_cents), 0))}</small></span><Link href="/loja/mensalidade" className="ob-btn is-dark">Pagar com Pix</Link></div>,
    seesMoney && payoutInReview > 0 && <Link key="payout-review" href="/loja/repasses?filtro=revisao" className="info-banner home-forms-banner">{formatCents(payoutInReview)} em recebimentos precisam de revisão. <strong>Abrir recebimentos</strong></Link>,
    canRead && Boolean(newForms) && <Link key="forms" href="/loja/fichas" className="info-banner home-forms-banner">{newForms === 1 ? "1 ficha online nova" : `${newForms} fichas online novas`} aguardando atendimento. <strong>Abrir fichas</strong></Link>,
    !summaryUnavailable && lateSales > 0 && <Link key="late" href="/loja/clientes?filtro=atraso" className="info-banner home-forms-banner">{lateSales} venda(s) com parcela em atraso. A CredMaisPay está cobrando; se o cliente procurar a loja, oriente o pagamento. <strong>Ver clientes</strong></Link>,
  ];

  return <div className="page-content store-home store-bento ob-page">
    <PageHeader title={greeting} description={<>{storeName} · {dayLabel} · atualizado às <time dateTime={consultedAt}>{new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(consultedAt))}</time></>} />

    <div className="bento-attention">
      {(summaryUnavailable || inReview.error || payoutUnavailable) && <ErrorNote retry>Alguns indicadores não puderam ser carregados. Os valores indisponíveis aparecem como —.</ErrorNote>}
      {noPermission && <div className="form-error" role="alert">Seu perfil não tem acesso a essa área. Fale com o responsável da loja.</div>}
      {!terms && <form action={acceptStaffTerms} className="detail-card terms-card"><strong>Termo de responsabilidade</strong><p>Ao usar o painel, você se compromete a: cadastrar dados verdadeiros conforme os documentos; não compartilhar dados de clientes (LGPD); não cobrar parcelas no caixa nem emitir boletos próprios; e informar à CredMaisPay qualquer suspeita de fraude.</p><button className="button-primary" type="submit">Li e aceito</button></form>}
      {notices}
    </div>

    {showSetup && <section className="ob-card bento-start" aria-labelledby="store-start-title">
      <div className="ob-head"><div><h2 id="store-start-title">Primeiros passos</h2>{nextSetup && <p>Próximo: {nextSetup.label}. {nextSetup.hint}</p>}</div><span className="count-pill">{setupDone} de {setupSteps.length}</span></div>
      <span className="bento-start-bar" role="progressbar" aria-valuemin={0} aria-valuemax={setupSteps.length} aria-valuenow={setupDone} aria-label="Primeiros passos concluídos"><span className="om-grow" style={{ width: `${setupDone / setupSteps.length * 100}%` }} /></span>
      <ol className="bento-start-list">{setupSteps.map((step) => <li key={step.key} className={step.done ? "is-done" : step === nextSetup ? "is-next" : undefined}>
        {step.done ? <CheckCircle2 size={18} aria-hidden /> : <Circle size={18} aria-hidden />}
        <span>{step.done ? step.label : <Link href={step.href}>{step.label}</Link>}<span className="screen-reader-only">{step.done ? ", feito" : ", pendente"}</span></span>
        <Link className="ob-chip" href={`/loja/tutorial/${step.guide}`} aria-label={`Guia: ${step.label}`}><BookOpen size={16} aria-hidden /> Guia</Link>
      </li>)}</ol>
      {membership.role === "store_admin" && <div className="bento-start-links"><Link className="ob-chip" href="/loja/equipe">Convidar equipe</Link><Link className="ob-chip" href="/loja/divulgacao">Divulgar ficha online</Link></div>}
    </section>}

    <div className="bento-grid">
      <h2 className="screen-reader-only">Atendimento e movimento de hoje, {formatDay(today)}</h2>
      <DashboardWidget className="bento-focus" ariaLabel="Atendimento e pendências">
        <DashboardWidgetHeader title="Acompanhar hoje" icon={Clock3} action={canRead && <Link className="ob-chip" href="/loja/solicitacoes">Ver solicitações <ArrowRight size={16} aria-hidden /></Link>} />
        <QueuePauseNotice client={client} />
        {recent.error ? <ErrorNote retry>Não foi possível consultar os atendimentos. Atualize a página.</ErrorNote> : counterRequest ? <div className="store-counter-focus">
          <div className="bento-counter-title"><small>{counterRequest.protocol} · {counterRequest.status === "in_review" ? "em análise" : "aguardando operador"}</small><strong>{counterName}</strong></div>
          <p>{counterRequest.sale_description ?? "Produto não informado"} · {counterRequest.proposed_installment_count} × {formatCents(counterRequest.proposed_installment_cents)} · {PAYMENT_FREQUENCY_LABELS[counterRequest.proposed_payment_frequency].toLowerCase()}</p>
          <p>Próxima ação: <strong>CredMaisPay</strong></p>
          <div className="inline-actions"><Link className="button-primary" href={`/loja/solicitacoes/${counterRequest.id}`}>Acompanhar solicitação</Link><WaitTimer since={counterRequest.submitted_at ?? counterRequest.created_at} /></div>
        </div> : <p className="ob-quiet">Nenhum cliente aguardando análise agora.</p>}
        <section id="pendencias" className="bento-next bento-todos" aria-labelledby="store-next-actions">
          <div className="store-next-heading"><h3 id="store-next-actions">Pendências para resolver</h3><span>{todos.length}</span></div>
          {todosUnavailable && <ErrorNote retry>Não foi possível carregar todas as pendências.</ErrorNote>}
          {!todosUnavailable && <StorePriorityList items={todos} />}
        </section>
      </DashboardWidget>

      <DashboardWidget className="bento-m1" ariaLabel="Vendas de hoje">
        <DashboardWidgetHeader title="Vendas hoje" icon={ShoppingBag} />
        <DashboardWidgetValue value={summaryUnavailable ? "—" : <CountUp value={todaySalesCount} />} size="xl" caption={summaryUnavailable ? "Resumo indisponível" : formatCents(todaySoldCents)} />
      </DashboardWidget>
      <Link className="ob-card om-lift bento-m2" href="/loja/solicitacoes?filtro=andamento" aria-label={`Em análise: ${inReview.error ? "indisponível" : inReview.count ?? 0}`}>
        <DashboardWidgetHeader title="Em análise" icon={Clock3} action={<span className="ob-arrow"><ArrowRight size={15} aria-hidden /></span>} />
        <DashboardWidgetValue value={inReview.error ? "—" : <CountUp value={Number(inReview.count ?? 0)} />} size="xl" caption="Com a CredMaisPay" />
      </Link>
      <Link className="ob-card om-lift bento-m3" href="/loja/solicitacoes?filtro=andamento&loja=1" aria-label={`Aguardando na loja: ${summaryUnavailable ? "indisponível" : waitingNow}`}>
        <DashboardWidgetHeader title="Aguardando na loja" icon={Hourglass} action={!summaryUnavailable && waitingNow > 0 ? <span className="om-live" aria-label="Ao vivo" /> : <span className="ob-arrow"><ArrowRight size={15} aria-hidden /></span>} />
        <DashboardWidgetValue value={summaryUnavailable ? "—" : <CountUp value={waitingNow} />} size="xl" caption="Clientes aguardando análise" />
      </Link>
      {seesMoney ? <DashboardWidget className="bento-money" ariaLabel="Valor a receber">
        <DashboardWidgetHeader title="A receber" icon={Receipt} action={<><MoneyHint term="A receber">Antecipações em aprovação ou envio. Consulte recebimentos para ver cada repasse.</MoneyHint><Link href="/loja/repasses" className="ob-arrow" aria-label="Abrir recebimentos"><ArrowRight size={16} aria-hidden /></Link></>} />
        <DashboardWidgetValue value={payoutUnavailable ? "—" : formatCents(toReceive)} size="lg" caption={payoutUnavailable ? "Valor indisponível" : "Antecipações em andamento"} />
      </DashboardWidget> : <Link className="ob-card om-lift bento-money" href="/loja/solicitacoes?filtro=acao" aria-label={`Prontas para concluir: ${approvedToComplete}`}>
        <DashboardWidgetHeader title="Prontas para concluir" icon={CheckCircle2} action={<span className="ob-arrow"><ArrowRight size={15} aria-hidden /></span>} />
        <DashboardWidgetValue value={<CountUp value={approvedToComplete} />} size="xl" caption="Análises aprovadas dentro do prazo" />
      </Link>}

      <DashboardWidget className="bento-recent" labelledBy="store-recent-applications">
        <DashboardWidgetHeader title={<><span id="store-recent-applications">Solicitações recentes</span><small>Últimas 5</small></>} icon={FilePlus2} action={<Link href="/loja/solicitacoes" className="ob-chip">Ver todas <ArrowRight size={16} aria-hidden /></Link>} />
        {recent.error && <ErrorNote retry>Não foi possível carregar as solicitações. Atualize a página ou procure o administrador.</ErrorNote>}
        {!recent.error && recent.rows.length === 0 && <div className="bento-empty"><div className="ob-ghost">As solicitações da loja aparecerão aqui.</div></div>}
        {recentRequests.length > 0 && <>
          <DataTable caption="As 5 solicitações mais recentes, conforme seu perfil" className="data-table bento-table min-w-[560px]" scrollClassName="bento-recent-table">
            <thead><tr><th scope="col">Cliente</th><th scope="col">Produto</th><th scope="col">Situação</th><th scope="col" className="is-money">Valor</th><th scope="col"><span className="screen-reader-only">Ação</span></th></tr></thead>
            <tbody className="om-stagger">{recentRequests.map(({ id, customer, product, status, amount, action }) => <tr key={id}><td>{customer}</td><td>{product}</td><td>{status}</td><td className="is-money">{amount}</td><td>{action}</td></tr>)}</tbody>
          </DataTable>
          <ol className="bento-recent-cards" role="list" aria-labelledby="store-recent-applications">{recentRequests.map(({ id, customer, product, status, amount, action }) => <li key={id}>
            {customer}<dl><div><dt className="screen-reader-only">Situação</dt><dd>{status}</dd></div><div><dt className="screen-reader-only">Produto</dt><dd>{product}</dd></div><div><dt className="screen-reader-only">Valor</dt><dd>{amount}</dd></div></dl>{action}
          </li>)}</ol>
        </>}
      </DashboardWidget>
    </div>
  </div>;
}
