import Link from "next/link";
import { IntentLink } from "@/components/intent-link";
import { ArrowRight, BookOpen, CheckCircle2, Circle, Clock3, FilePlus2, Hourglass, Receipt, ShoppingBag } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { PageHeader } from "@/components/chronicle/page-header";
import { Widget, WidgetHeader, WidgetValue } from "@/components/chronicle/widget";
import { WaitTimer } from "@/components/wait-timer";
import { OverviewPriorities, type StorePriorityItem } from "./overview-priorities";
import { QueuePauseNotice, loadQueuePause } from "@/components/store/queue-pause-notice";
import { acceptStaffTerms } from "@/app/actions/wave3";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { requireStore } from "@/lib/store/context";
import { loadStoreHome } from "@/lib/store/load-home";
import { storeCan } from "@/lib/store/permissions";
import { storeSetupProgress } from "@/lib/store/setup-progress.mjs";
import { applicationStatusClass, formatCents, formatDay, STORE_APPLICATION_STATUS_LABELS, todayInBrazil } from "@/lib/ui/labels";
import "./chronicle-overview.css";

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
    { key: "recebimento", label: "Conferir a conta de recebimento", done: receivingAccount?.verified === true, href: receivingAccount?.href ?? "/loja/perfil#credenciamento", guide: "recebimentos", hint: receivingAccount?.error ? "Abra o credenciamento para consultar de novo." : "Confira a conta cadastrada para receber antecipações." },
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
      customer: <span className="overview-record"><span className="overview-avatar" aria-hidden>{initials(name)}</span><span><IntentLink href={href} className="table-link" aria-label={`Abrir solicitação ${row.protocol} de ${name}`}>{name}</IntentLink><small>{row.protocol}</small></span></span>,
      product: <>{row.sale_description ?? "Produto não informado"}<small>{row.proposed_installment_count} parcelas · {PAYMENT_FREQUENCY_LABELS[row.proposed_payment_frequency].toLowerCase()}</small></>,
      status: <span className="chronicle-status-badge" data-tone={applicationStatusClass(row.status)}><span aria-hidden />{STORE_APPLICATION_STATUS_LABELS[row.status] ?? row.status}</span>,
      amount: formatCents(row.proposed_sale_amount_cents),
      action: readyToComplete ? <Link className="chronicle-button" data-primary href={`${href}/venda#confirmar-venda`}>Concluir venda</Link>
        : row.status === "needs_information" ? <Link className="chronicle-button" href={`${href}#pendencia`}>Ver pendência</Link> : null,
    };
  });

  const notices = [
    dueSetup && <div key="setup" className="form-error" role="alert">A taxa de adesão venceu em {formatDay(dueSetup.due_on)}. Se não for paga, a loja é bloqueada para novas solicitações e vendas. <Link href="/loja/mensalidade" className="font-bold underline action-control">Pagar agora</Link></div>,
    !dueSetup && dueFees.length > 0 && <div key="fees" className="form-error" role="alert"><span className="inline-flex" aria-hidden><Receipt size={18} /></span><span className="grid gap-1"><strong>{dueFees.length === 1 ? "Mensalidade do sistema vencida" : `${dueFees.length} mensalidades do sistema vencidas`}</strong><small>Total de {formatCents(dueFees.reduce((sum, fee) => sum + Number(fee.amount_cents), 0))}</small></span><Link href="/loja/mensalidade" className="chronicle-button">Pagar com Pix</Link></div>,
  ];

  const updates = [
    seesMoney && payoutInReview > 0 && <Link key="payout-review" href="/loja/repasses?filtro=revisao" className="info-banner">Envio com problema: {formatCents(payoutInReview)}. A CredCompras está resolvendo e nada foi perdido. <strong>Ver as vendas</strong></Link>,
    canRead && Boolean(newForms) && <Link key="forms" href="/loja/fichas" className="info-banner">{newForms === 1 ? "1 ficha online nova" : `${newForms} fichas online novas`} aguardando atendimento. <strong>Abrir fichas</strong></Link>,
    !summaryUnavailable && lateSales > 0 && <Link key="late" href="/loja/clientes?filtro=atraso" className="info-banner">{lateSales} venda(s) com parcela em atraso. A CredCompras está cobrando; se o cliente procurar a loja, oriente o pagamento. <strong>Ver clientes</strong></Link>,
  ].filter(Boolean);

  const caption = "As 5 solicitações mais recentes, conforme seu perfil";

  return <div className="chronicle-page chronicle-overview store-home">
    <PageHeader title={greeting}
      description={<>{storeName} · {dayLabel} · atualizado às <time dateTime={consultedAt}>{new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(consultedAt))}</time></>}
      actions={<>
        {storeCan(membership, "clientes_ler") && <Link href="/loja/clientes" className="chronicle-button">Clientes</Link>}
        {storeCan(membership, "propostas_criar") && <Link href="/loja/solicitacoes/nova" className="chronicle-button" data-primary><FilePlus2 size={16} aria-hidden /> Nova solicitação</Link>}
      </>} />

    <div className="overview-alerts">
      {(summaryUnavailable || inReview.error || payoutUnavailable) && <ErrorNote retry>Alguns indicadores não puderam ser carregados. Os valores indisponíveis aparecem como —.</ErrorNote>}
      {noPermission && <div className="form-error" role="alert">Seu perfil não tem acesso a essa área. Fale com o responsável da loja.</div>}
      {!terms && <form action={acceptStaffTerms} className="chronicle-widget">
        <WidgetHeader title="Termo de responsabilidade" />
        <p>Ao usar o painel, você se compromete a: cadastrar dados verdadeiros conforme os documentos; não compartilhar dados de clientes (LGPD); não cobrar parcelas no caixa nem emitir boletos próprios; e informar à CredCompras qualquer suspeita de fraude.</p>
        <div><button className="chronicle-button" data-primary type="submit">Li e aceito</button></div>
      </form>}
      {notices}
      {updates.length > 0 && <Widget className="overview-updates" aria-label="Avisos">
        <WidgetHeader title="Avisos" />
        <ul>{updates.map((item) => item && <li key={item.key}>{item}</li>)}</ul>
      </Widget>}
    </div>

    <div className="overview-main">
      <Widget className="overview-focus" aria-label="Atendimento e pendências">
        <WidgetHeader title="Acompanhar hoje" icon={Clock3} action={canRead && <Link className="chronicle-button" href="/loja/solicitacoes">Solicitações <ArrowRight size={14} aria-hidden /></Link>} />
        <QueuePauseNotice client={client} />
        {recent.error ? <ErrorNote retry>Não foi possível consultar os atendimentos. Atualize a página.</ErrorNote> : counterRequest ? <div className="overview-counter">
          <div><p>{counterRequest.protocol} · {counterRequest.status === "in_review" ? "em análise" : "aguardando operador"}</p><strong>{counterName}</strong></div>
          <p>{counterRequest.sale_description ?? "Produto não informado"} · {counterRequest.proposed_installment_count} × {formatCents(counterRequest.proposed_installment_cents)} · {PAYMENT_FREQUENCY_LABELS[counterRequest.proposed_payment_frequency].toLowerCase()}</p>
          <p>Próxima ação: CredCompras</p>
          <div className="chronicle-header-actions"><Link className="chronicle-button" data-primary href={`/loja/solicitacoes/${counterRequest.id}`}>Acompanhar solicitação</Link><WaitTimer since={counterRequest.submitted_at ?? counterRequest.created_at} /></div>
        </div> : <p className="overview-muted">Nenhum cliente aguardando análise agora.</p>}
        <section id="pendencias" className="overview-pending" aria-labelledby="store-next-actions">
          <h3 id="store-next-actions">Pendências para resolver <span>{todosUnavailable ? "—" : todos.length}</span></h3>
          {todosUnavailable && <ErrorNote retry>Não foi possível carregar todas as pendências.</ErrorNote>}
          {!todosUnavailable && <OverviewPriorities items={todos} />}
        </section>
      </Widget>

      <div className="overview-indicators">
        <Widget aria-label="Em análise">
          <WidgetHeader title="Em análise" icon={Clock3} action={canRead && <Link className="chronicle-button" href="/loja/solicitacoes?filtro=andamento" aria-label="Abrir solicitações em análise"><ArrowRight size={15} aria-hidden /></Link>} />
          <WidgetValue value={inReview.error ? "—" : Number(inReview.count ?? 0)} caption={inReview.error ? "Contagem indisponível" : "Com a CredCompras"} />
        </Widget>
        <Widget aria-label="Aguardando na loja">
          <WidgetHeader title="Aguardando na loja" icon={Hourglass} action={canRead && <Link className="chronicle-button" href="/loja/solicitacoes?filtro=andamento&loja=1" aria-label="Abrir solicitações de clientes aguardando na loja"><ArrowRight size={15} aria-hidden /></Link>} />
          <WidgetValue value={summaryUnavailable ? "—" : waitingNow} caption={summaryUnavailable ? "Contagem indisponível" : "Clientes aguardando análise"} />
        </Widget>
      </div>
    </div>

    <section className="overview-metrics" aria-label={`Movimento de hoje, ${formatDay(today)}`}>
      <Widget aria-label="Vendas de hoje">
        <WidgetHeader title="Vendas hoje" icon={ShoppingBag} />
        <WidgetValue value={summaryUnavailable ? "—" : todaySalesCount} caption={summaryUnavailable ? "Resumo indisponível" : formatCents(todaySoldCents)} />
      </Widget>
      {seesMoney ? <Widget aria-label="Valor a receber">
        <WidgetHeader title="Ainda vai cair na sua conta" icon={Receipt} action={<Link href="/loja/repasses" className="chronicle-button" aria-label="Abrir antecipações"><ArrowRight size={15} aria-hidden /></Link>} />
        <WidgetValue value={payoutUnavailable ? "—" : formatCents(toReceive)} caption={payoutUnavailable ? "Valor indisponível" : "Em conferência pela CredCompras ou já a caminho"} />
      </Widget> : <Widget aria-label="Prontas para concluir">
        <WidgetHeader title="Prontas para concluir" icon={CheckCircle2} action={canRead && <Link className="chronicle-button" href="/loja/solicitacoes?filtro=acao" aria-label="Abrir solicitações prontas para concluir"><ArrowRight size={15} aria-hidden /></Link>} />
        <WidgetValue value={actionable.error || approvalValidityError ? "—" : approvedToComplete} caption="Análises aprovadas dentro do prazo" />
      </Widget>}
    </section>

    <div className="overview-activity">
      <Widget className="overview-recent" aria-labelledby="store-recent-applications">
        <WidgetHeader title={<span id="store-recent-applications">Solicitações recentes</span>} icon={FilePlus2} action={canRead && <Link href="/loja/solicitacoes" className="chronicle-button">Ver todas <ArrowRight size={14} aria-hidden /></Link>} />
        {recent.error && <ErrorNote retry>Não foi possível carregar as solicitações. Atualize a página ou procure o administrador.</ErrorNote>}
        {!recent.error && !recentRequests.length && <p className="overview-muted">As solicitações da loja aparecerão aqui.</p>}
        {!recent.error && recentRequests.length > 0 && <>
          <div className="overview-table-scroll" role="region" tabIndex={0} aria-label={caption}>
            <table className="overview-table">
              <caption className="screen-reader-only">{caption}</caption>
              <thead><tr><th scope="col">Cliente</th><th scope="col">Produto</th><th scope="col">Situação</th><th scope="col" className="overview-amount">Valor</th><th scope="col"><span className="screen-reader-only">Ação</span></th></tr></thead>
              <tbody>{recentRequests.map(({ id, customer, product, status, amount, action }) => <tr key={id}><td>{customer}</td><td>{product}</td><td>{status}</td><td className="overview-amount">{amount}</td><td>{action}</td></tr>)}</tbody>
            </table>
          </div>
          <ol className="overview-recent-list" role="list" aria-labelledby="store-recent-applications">{recentRequests.map(({ id, customer, product, status, amount, action }) => <li key={id}>
            <div>{customer}<dl><div><dt className="screen-reader-only">Situação</dt><dd>{status}</dd></div><div><dt className="screen-reader-only">Produto</dt><dd>{product}</dd></div><div><dt className="screen-reader-only">Valor</dt><dd>{amount}</dd></div></dl></div>
            {action}
          </li>)}</ol>
        </>}
      </Widget>

      {showSetup && <Widget className="overview-setup" aria-labelledby="store-start-title">
        <WidgetHeader title={<span id="store-start-title">Primeiros passos</span>} icon={CheckCircle2} action={<span>{setupDone} de {setupSteps.length}</span>} />
        <div className="overview-checklist">
          {nextSetup && <p>Próximo: {nextSetup.label}. {nextSetup.hint}</p>}
          <progress value={setupDone} max={setupSteps.length} aria-label="Primeiros passos concluídos" />
          <ol>{setupSteps.map((step) => <li key={step.key}>
            {step.done ? <CheckCircle2 size={16} aria-hidden /> : <Circle size={16} aria-hidden />}
            <span className="grow">{step.done ? step.label : <Link href={step.href}>{step.label}</Link>}<span className="screen-reader-only">{step.done ? ", feito" : ", pendente"}</span></span>
            <Link className="chronicle-button" href={`/loja/tutorial/${step.guide}`} aria-label={`Guia: ${step.label}`}><BookOpen size={14} aria-hidden /> Guia</Link>
          </li>)}</ol>
          {membership.role === "store_admin" && <div className="chronicle-header-actions"><Link className="chronicle-button" href="/loja/equipe">Convidar equipe</Link><Link className="chronicle-button" href="/loja/divulgacao">Divulgar ficha online</Link></div>}
        </div>
      </Widget>}
    </div>
  </div>;
}
