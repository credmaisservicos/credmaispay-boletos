import "./operator-inbox.css";
import "./orbyn-inbox.css";
import Link from "next/link";
import { ArrowRight, Bell, Clock3, Inbox, Play, Search, Users } from "lucide-react";
import {
  AdminAlert,
  AdminBadge,
  AdminEmpty,
  AdminHeading,
  AdminMetric,
  AdminMetrics,
  AdminPanel,
  AdminScreen,
} from "@/components/operator/admin-ui";
import { OrbynCard, OrbynCardContent, OrbynCardDescription, OrbynCardFooter, OrbynCardHeader, OrbynCardTitle, OrbynPageHeader } from "@/components/orbyn/primitives";
import { AdminLiveRefresh } from "@/components/operator/admin-live-refresh";
import { snoozeInboxItem } from "@/app/actions/inbox";
import { Icon } from "@/components/op/icon";
import { notificationHref, notificationText } from "@/lib/ui/notifications";
import { waitLabel } from "@/lib/ui/labels";
import { OperatorInboxDocumentSearch, OperatorInboxLive } from "./operator-inbox-live";
import { loadInboxView, Params, FLASH, ERRORS, GROUPS, NEED_KINDS } from "./inbox-view";
import { InboxWorkList } from "./inbox-work-list";
import { InboxSecondary } from "./inbox-secondary";

export default async function OperatorInboxPage({ searchParams }: { searchParams: Promise<Params> }) {
  const view = await loadInboxView({ searchParams });
  const {
    params,
    group,
    listView,
    sourceLabels,
    failedSources,
    limited,
    sourceHrefs,
    cutSources,
    unreadCount,
    money,
    active,
    backHref,
    waited,
    moneyWaiting,
    inStore,
    old,
    next,
    groupCounts,
    done,
    doneTotal,
    jobProblems,
    flash,
    greeting,
    reminders,
    needTotal,
    unread,
    taskRow,
    expandedKind,
  } = view;
  if (!listView) {
    const kindRows = NEED_KINDS.flatMap((kind) => {
      const rows = active
        .filter((item) => (kind.kinds as readonly string[]).includes(item.kind) && item.group !== "meus")
        .sort(
          (a, b) =>
            Number(b.kind === "Cliente aguardando na loja") - Number(a.kind === "Cliente aguardando na loja") ||
            Date.parse(a.at) - Date.parse(b.at),
        );
      return rows.length ? [{ key: kind.key, rows }] : [];
    });
    const onReminders = group === "meus";
    return (
      <div className="orbyn-inbox">
        <AdminLiveRefresh seconds={60} />
        <OperatorInboxLive />
        <OrbynPageHeader title="Precisa de você" description={`${greeting}. Isto é o que espera ação sua hoje.`}>
          <Link className="ob-inbox-button" href="/operador/caixa?lista=1">Lista completa <ArrowRight size={15} aria-hidden /></Link>
          <Link className="ob-inbox-button" data-primary href={next?.href ?? "/operador/fila"} prefetch={false}>
            <Play size={15} aria-hidden />{next ? "Começar pelo mais antigo" : "Abrir fila de análise"}
          </Link>
        </OrbynPageHeader>
        {flash && <AdminAlert tone="success">{FLASH[flash]}</AdminAlert>}
        {params.erro && ERRORS[params.erro] && <AdminAlert tone="danger">{ERRORS[params.erro]}</AdminAlert>}
        {failedSources.length > 0 && (
          <AdminAlert tone="warning">
            Não foi possível carregar: {failedSources.join(", ")}. Os itens e contadores podem estar incompletos.
          </AdminAlert>
        )}
        {limited && (
          <AdminAlert tone="warning">
            Esta caixa carrega até 100 registros por fonte. A busca e os contadores usam esse recorte.
            {cutSources.map((index) => <Link key={index} href={sourceHrefs[index]}> Abrir {sourceLabels[index]}</Link>)}
          </AdminAlert>
        )}
        <section className="ob-inbox-metrics" aria-label="Resumo da caixa">
          {[
            { label: "Itens abertos", value: active.length, hint: `${groupCounts.filter((row) => row.count).length} áreas com pendências`, icon: Inbox },
            { label: "Esperando há mais de 2 dias", value: old, hint: old ? "Priorize os mais antigos" : "Nenhum item atrasado", icon: Clock3 },
            { label: "Clientes aguardando na loja", value: inStore, hint: "Atendimento presencial em espera", icon: Users },
            { label: "Avisos não lidos", value: unreadCount, hint: unreadCount ? "Novidades na central de avisos" : "Todos os avisos lidos", icon: Bell },
          ].map(({ label, value, hint, icon: MetricIcon }) => (
            <OrbynCard key={label} className="ob-inbox-metric">
              <OrbynCardContent>
                <div className="ob-inbox-metric-label"><span>{label}</span><MetricIcon size={16} aria-hidden /></div>
                <strong className="ob-inbox-value">{value}</strong>
                <p className="ob-inbox-muted">{hint}</p>
              </OrbynCardContent>
            </OrbynCard>
          ))}
        </section>
        <div className="ob-inbox-grid">
          <OrbynCard className="ob-inbox-queue" aria-labelledby="ob-inbox-queue-title">
            <OrbynCardHeader>
              <OrbynCardTitle id="ob-inbox-queue-title">{onReminders ? "Meus lembretes" : "Fila de trabalho"}</OrbynCardTitle>
              <OrbynCardDescription>{onReminders ? "Lembretes que chegaram ao horário marcado." : "Uma próxima ação por categoria. Expanda para ver os demais itens."}</OrbynCardDescription>
            </OrbynCardHeader>
            <nav className="ob-inbox-tabs" aria-label="Visões da caixa">
              <Link href="/operador/caixa" aria-current={!onReminders ? "page" : undefined}>Precisa de você <span>{needTotal}</span></Link>
              <Link href="/operador/caixa?tipo=meus" aria-current={onReminders ? "page" : undefined}>Meus lembretes <span>{reminders.length}</span></Link>
              <Link href="/operador/caixa?lista=1">Lista completa <span>{active.length}</span></Link>
            </nav>
            <OrbynCardContent className="ob-inbox-queue-content">
              <div className="task-list">
                {onReminders ? (
                  reminders.length ? reminders.map((item) => (
                    <div className="task-row" key={item.key}>
                      <div className="task-icon"><Icon name="clock" size={19} /></div>
                      <div className="task-body">
                        <div className="task-title">{item.title}</div>
                        <div className="task-sub">{item.deadline ?? waitLabel(item.at)}</div>
                      </div>
                      <Link className="ob-inbox-button" data-primary href={item.href} prefetch={false}>{item.action}</Link>
                    </div>
                  )) : <div className="ob-inbox-empty"><h3>Nenhum lembrete vencido</h3><p>Os lembretes criados por você aparecem aqui quando chega o horário.</p></div>
                ) : kindRows.length ? kindRows.map((kind) => {
                  const open = expandedKind === kind.key;
                  return (
                    <div className="ob-inbox-category" key={kind.key}>
                      {(open ? kind.rows : kind.rows.slice(0, 1)).map((item) => taskRow(item, kind.key))}
                      {kind.rows.length > 1 && <div className="ob-inbox-more">
                        <Link className="ob-inbox-text-link" href={open ? "/operador/caixa" : `/operador/caixa?ver=${kind.key}`} scroll={false}>
                          {open ? "Mostrar só o primeiro" : `Ver todos os ${kind.rows.length} desta categoria`}<ArrowRight size={14} aria-hidden />
                        </Link>
                      </div>}
                    </div>
                  );
                }) : <div className="ob-inbox-empty"><h3>Nada esperando por você</h3><p>Quando uma ficha, antecipação, cobrança ou conversa precisar de ação, ela aparece aqui com o botão que resolve.</p></div>}
              </div>
            </OrbynCardContent>
            <OrbynCardFooter>
              <span className="ob-inbox-muted">Atualizado a cada minuto</span>
            </OrbynCardFooter>
          </OrbynCard>
          <div className="ob-inbox-side">
            <OrbynCard aria-labelledby="ob-inbox-notices-title">
              <OrbynCardHeader>
                <div className="ob-inbox-card-heading"><OrbynCardTitle id="ob-inbox-notices-title">Avisos</OrbynCardTitle><span className="ob-inbox-badge">{unreadCount ? `${unreadCount} não lido(s)` : "Tudo lido"}</span></div>
                <OrbynCardDescription>Atualizações da operação</OrbynCardDescription>
              </OrbynCardHeader>
              <OrbynCardContent>
                {unread.length ? <ul className="ob-inbox-notices">{unread.map((item) => (
                  <li key={item.id}>
                    <span className="ob-inbox-notice-icon"><Bell size={15} aria-hidden /></span>
                    <Link href={notificationHref(item, "operator")} prefetch={false}>
                      <strong>{notificationText(item, "operator")}</strong><span>{waitLabel(item.created_at)}</span>
                    </Link>
                  </li>
                ))}</ul> : <p className="ob-inbox-muted">Nada novo esperando você.</p>}
              </OrbynCardContent>
              <OrbynCardFooter><Link className="ob-inbox-text-link" href="/operador/notificacoes">Abrir central de avisos <ArrowRight size={14} aria-hidden /></Link></OrbynCardFooter>
            </OrbynCard>
            <OrbynCard aria-labelledby="ob-inbox-operation-title">
              <OrbynCardHeader><OrbynCardTitle id="ob-inbox-operation-title">Hoje na operação</OrbynCardTitle><OrbynCardDescription>Andamento do trabalho e das rotinas</OrbynCardDescription></OrbynCardHeader>
              <OrbynCardContent>
                <dl className="ob-inbox-summary">
                  <div><dt>Concluídos hoje</dt><dd>{done} de {doneTotal}</dd></div>
                  <div><dt>Dinheiro aguardando</dt><dd>{money(moneyWaiting)}</dd></div>
                </dl>
                <Link className="ob-inbox-health" href="/operador/saude"><span>Rotinas automáticas</span><strong>{jobProblems.length ? `${jobProblems.length} com problema` : "Em dia"}</strong><ArrowRight size={14} aria-hidden /></Link>
              </OrbynCardContent>
            </OrbynCard>
            <OrbynCard aria-labelledby="ob-inbox-shortcuts-title">
              <OrbynCardHeader><OrbynCardTitle id="ob-inbox-shortcuts-title">Atalhos de teclado</OrbynCardTitle></OrbynCardHeader>
              <OrbynCardContent>
                <ul className="ob-inbox-shortcuts">
                  <li><kbd>Ctrl K</kbd><span>Buscar tela, cliente ou ação</span></li>
                  <li><span><kbd>J</kbd> <kbd>K</kbd></span><span>Navegar nas filas</span></li>
                  <li><span><kbd>A</kbd> <kbd>I</kbd> <kbd>R</kbd></span><span>Selecionar decisão na análise</span></li>
                  <li><kbd>Esc</kbd><span>Fechar painel</span></li>
                </ul>
              </OrbynCardContent>
            </OrbynCard>
          </div>
        </div>
      </div>
    );
  }
  return (
    <AdminScreen>
      <AdminLiveRefresh seconds={60} />
      <OperatorInboxLive />
      <AdminHeading
        title="Precisa de você"
        description={`${greeting}. Isto é o que espera ação sua hoje: cada item se resolve no botão.`}
        actions={
          <>
            <OperatorInboxDocumentSearch className="a2-inbox-document-search" role="search" aria-label="Consultar CPF ou CNPJ">
              <Search size={15} aria-hidden="true" />
              <label htmlFor="quick-document" className="screen-reader-only">
                CPF ou CNPJ
              </label>
              <input
                id="quick-document"
                name="documento"
                required
                inputMode="text"
                autoComplete="off"
                placeholder="Consultar CPF ou CNPJ"
                maxLength={18}
              />
              <button className="a2-button" type="submit">
                Consultar
              </button>
            </OperatorInboxDocumentSearch>
            <Link className="a2-button is-primary" href={next?.href ?? "/operador/fila"} prefetch={false}>
              <Play size={14} aria-hidden="true" />
              {next ? "Começar pelo mais antigo" : "Abrir fila de análise"}
            </Link>
          </>
        }
      />
      {flash && <AdminAlert tone="success">{FLASH[flash]}</AdminAlert>}
      {params.erro && ERRORS[params.erro] && <AdminAlert tone="danger">{ERRORS[params.erro]}</AdminAlert>}
      {failedSources.length > 0 && (
        <AdminAlert tone="warning">
          Não foi possível carregar: {failedSources.join(", ")}. Os itens e contadores podem estar incompletos.
        </AdminAlert>
      )}
      {limited && (
        <AdminAlert tone="warning">
          Esta caixa carrega até 100 registros por fonte. A busca e os contadores usam esse recorte.
          {cutSources.map((index) => (
            <Link key={index} className="a2-text-link" href={sourceHrefs[index]}>
              {" "}
              Abrir {sourceLabels[index]}
            </Link>
          ))}
        </AdminAlert>
      )}

      <nav className="op-need-tabs" aria-label="Visões da caixa">
        <Link href="/operador/caixa" aria-current={!listView && group !== "meus" ? "page" : undefined}>
          Precisa de você<span>{needTotal}</span>
        </Link>
        <Link href="/operador/caixa?tipo=meus" aria-current={!listView && group === "meus" ? "page" : undefined}>
          Meus lembretes<span>{reminders.length}</span>
        </Link>
        <Link href="/operador/caixa?lista=1" aria-current={listView ? "page" : undefined}>
          Lista completa<span>{active.length}</span>
        </Link>
      </nav>

      <AdminMetrics>
        <AdminMetric
          label="Itens abertos"
          value={active.length}
          hint={`${groupCounts.filter((row) => row.count).length} áreas com pendências`}
        />
        <AdminMetric label="Esperando há mais de 2 dias" value={old} hint={old ? "Priorize os mais antigos" : "Nenhum item atrasado"} />
        <AdminMetric label="Clientes aguardando na loja" value={inStore} />
        <AdminMetric label="Concluídos hoje" value={`${done} de ${doneTotal}`} />
      </AdminMetrics>

      <AdminPanel
        title="Próximo item"
        description={
          next
            ? `${next.kind} · ${GROUPS[next.group]} · aguardando ${waitLabel(next.at)}${next.owner ? ` · responsável: ${next.owner}` : ""}${next.deadline ? ` · prazo: ${next.deadline}` : ""}`
            : "Nada aguardando agora."
        }
        actions={
          next && (
            <AdminBadge tone={waited(next) >= 172_800_000 ? "danger" : waited(next) >= 86_400_000 ? "warning" : "neutral"}>
              {waitLabel(next.at)}
            </AdminBadge>
          )
        }
        className="a2-inbox-next"
      >
        {next ? (
          <div className="a2-inbox-next-content">
            <div>
              <h2>{next.title}</h2>
              {next.detail && <p>{next.detail}</p>}
            </div>
            <div className="a2-inbox-next-actions">
              <Link className="a2-button is-primary" href={next.href} prefetch={false}>
                {next.action}
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
              <form action={snoozeInboxItem}>
                <input type="hidden" name="item_key" value={next.key} />
                <input type="hidden" name="until" value="1h" />
                <input type="hidden" name="back" value={backHref} />
                <button type="submit" className="a2-button is-secondary">
                  Pular por 1 hora
                </button>
              </form>
            </div>
          </div>
        ) : (
          <AdminEmpty
            title="Caixa zerada"
            description="Quando chegar uma análise, antecipação, pedido de cliente ou chamado, o item mais antigo aparecerá aqui."
            action={
              <Link className="a2-button is-primary" href="/operador/fila">
                Abrir fila de análise
              </Link>
            }
          />
        )}
      </AdminPanel>

      <InboxWorkList view={view} />

      <InboxSecondary view={view} />
      <nav className="a2-inbox-shortcuts" aria-label="Atalhos de operação">
        <Link href="/operador/pendencias#nova-tarefa">Nova tarefa</Link>
        <Link href="/operador/tarefas">Meus lembretes</Link>
        <Link href="/operador/fila">Fila de análise</Link>
        <Link href="/operador/cobranca-hoje">Cobrança de hoje</Link>
        <Link href="/operador/atendimentos">Atendimento ao cliente</Link>
        <Link href="/operador/suporte">Suporte às lojas</Link>
      </nav>
    </AdminScreen>
  );
}
