import "./operator-inbox.css";
import Link from "next/link";
import { ArrowRight, Play, Search } from "lucide-react";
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
      <>
        <AdminLiveRefresh seconds={60} />
        <OperatorInboxLive />
        <div className="screen-head">
          <div className="titles">
            <h1>Precisa de você</h1>
            <div className="lede">{greeting}. Isto é o que espera ação sua hoje.</div>
          </div>
        </div>
        {flash && <AdminAlert tone="success">{FLASH[flash]}</AdminAlert>}
        {params.erro && ERRORS[params.erro] && <AdminAlert tone="danger">{ERRORS[params.erro]}</AdminAlert>}
        {failedSources.length > 0 && (
          <AdminAlert tone="warning">
            Não foi possível carregar: {failedSources.join(", ")}. Os itens e contadores podem estar incompletos.
          </AdminAlert>
        )}
        <div style={{ marginBottom: 12 }}>
          <div className="tabs" role="tablist">
            <Link className={`tab${onReminders ? "" : " active"}`} href="/operador/caixa" role="tab" aria-selected={!onReminders}>
              Precisa de você<span className="t-count">{needTotal}</span>
            </Link>
            <Link className={`tab${onReminders ? " active" : ""}`} href="/operador/caixa?tipo=meus" role="tab" aria-selected={onReminders}>
              Meus lembretes<span className="t-count">{reminders.length}</span>
            </Link>
            <Link className="tab" href="/operador/caixa?lista=1" role="tab" aria-selected={false}>
              Lista completa<span className="t-count">{active.length}</span>
            </Link>
          </div>
        </div>
        <div className="grid-main-side">
          <div className="card">
            <div className="task-list">
              {onReminders ? (
                reminders.length ? (
                  reminders.map((item) => (
                    <div className="task-row" key={item.key}>
                      <div className="task-icon" style={{ background: "var(--neutral-bg)", color: "var(--muted)" }}>
                        <Icon name="clock" size={19} />
                      </div>
                      <div className="task-body">
                        <div className="task-title">{item.title}</div>
                        <div className="task-sub">{item.deadline ?? waitLabel(item.at)}</div>
                      </div>
                      <Link className="btn btn-primary" href={item.href} prefetch={false}>
                        {item.action}
                      </Link>
                    </div>
                  ))
                ) : (
                  <div className="empty">
                    <h3>Nenhum lembrete vencido</h3>
                    <p>Os lembretes criados por você aparecem aqui quando chega o horário.</p>
                  </div>
                )
              ) : kindRows.length ? (
                kindRows.map((kind) => {
                  const open = expandedKind === kind.key;
                  return (
                    <div key={kind.key}>
                      {(open ? kind.rows : kind.rows.slice(0, 1)).map((item) => taskRow(item, kind.key))}
                      {kind.rows.length > 1 && (
                        <div className="task-more-row">
                          <Link
                            className="btn btn-sm btn-ghost"
                            href={open ? "/operador/caixa" : `/operador/caixa?ver=${kind.key}`}
                            scroll={false}
                          >
                            {open ? "Mostrar só o primeiro" : `Ver todos os ${kind.rows.length} desta categoria`}
                          </Link>
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="empty">
                  <h3>Nada esperando por você</h3>
                  <p>Quando uma ficha, antecipação, cobrança ou conversa precisar de ação, ela aparece aqui com o botão que resolve.</p>
                </div>
              )}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="card card-pad">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <h2 className="section-title" style={{ flex: 1 }}>
                  Avisos
                </h2>
                {unreadCount ? (
                  <span className="badge b-red">{unreadCount} não lido(s)</span>
                ) : (
                  <span className="badge b-green">Tudo lido</span>
                )}
              </div>
              {unread.length ? (
                <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8, fontSize: 13 }}>
                  {unread.map((item) => (
                    <Link
                      key={item.id}
                      href={notificationHref(item, "operator")}
                      prefetch={false}
                      style={{ color: "inherit", textDecoration: "none" }}
                    >
                      <b>{notificationText(item, "operator")}</b>
                      <div className="small muted">{waitLabel(item.created_at)}</div>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="small muted" style={{ margin: "8px 0 0" }}>
                  Nada novo esperando você.
                </p>
              )}
              <Link className="btn btn-sm" style={{ marginTop: 12 }} href="/operador/notificacoes">
                <Icon name="bell" size={14} />
                Abrir central de avisos
              </Link>
            </div>
            <div className="card card-pad">
              <h2 className="section-title">Hoje na operação</h2>
              <div className="section-sub">Atualizado a cada minuto</div>
              <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 9, fontSize: 13.5 }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="muted">Itens abertos</span>
                  <b>{active.length}</b>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="muted">Esperando há mais de 2 dias</span>
                  <b>{old}</b>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="muted">Clientes aguardando na loja</span>
                  <b>{inStore}</b>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="muted">Dinheiro aguardando</span>
                  <b>{money(moneyWaiting)}</b>
                </div>
                <Link
                  href="/operador/saude"
                  style={{ display: "flex", justifyContent: "space-between", color: "inherit", textDecoration: "none" }}
                >
                  <span className="muted">Rotinas automáticas</span>
                  <b style={jobProblems.length ? { color: "var(--red)" } : undefined}>
                    {jobProblems.length ? `${jobProblems.length} com problema` : "Em dia"}
                  </b>
                </Link>
              </div>
            </div>
            <div className="card card-pad">
              <h2 className="section-title">Atalhos</h2>
              <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8, fontSize: 13, color: "var(--muted)" }}>
                <div>
                  <span className="kbd">Ctrl K</span>&nbsp; buscar qualquer tela, cliente ou ação
                </div>
                <div>
                  <span className="kbd">J</span> <span className="kbd">K</span>&nbsp; navegar nas filas
                </div>
                <div>
                  <span className="kbd">A</span> <span className="kbd">I</span> <span className="kbd">R</span>&nbsp; selecionar decisão na
                  análise
                </div>
                <div>
                  <span className="kbd">Esc</span>&nbsp; fechar painel
                </div>
              </div>
            </div>
          </div>
        </div>
      </>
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
