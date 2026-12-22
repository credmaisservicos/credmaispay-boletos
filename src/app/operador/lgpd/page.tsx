import { cpfHref, openDocument, sealDocument } from "@/lib/security/document-ref.mjs";
import { AdminManagementHistory, type AdminHistoryEntry } from "@/components/operator/admin-management-history";
import { correctLgpdRequest } from "@/app/actions/admin-management";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import Link from "next/link";
import type { ReactNode } from "react";
import { AlarmClock, Download } from "lucide-react";
import { createLgpdRequest, resolveLgpdRequest } from "@/app/actions/operator-tools";
import { remindLgpdRequest } from "@/app/actions/system-module";
import { anonymizeCustomer } from "@/app/actions/compliance";
import { ConfirmAction } from "@/components/confirm-action";
import { ModalAction } from "@/components/modal-action";
import { PendingSubmit } from "@/components/pending-submit";
import { operatorCan } from "@/lib/operator/permissions";
import { lgpdDeadline } from "@/lib/operator/system-module";
import { AdminAlert, AdminBadge, AdminEmpty, AdminScreen } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { formatCpf, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";
import "./operator-lgpd.css";
import { ProtoCard, ProtoHead, ProtoMetric } from "@/components/op/proto-primitives";

const KINDS: Record<string, string> = {
  acesso: "Acesso aos dados",
  correcao: "Correção",
  exclusao: "Exclusão",
  portabilidade: "Portabilidade",
  revogacao: "Revogação do consentimento",
  outro: "Outro",
};
function LgpdFilters({ filter, refValue, hasCpf }: { filter: string; refValue: string; hasCpf: boolean }) {
  return (
    <nav className="tabs" aria-label="Filtrar solicitações">
      <Link className={filter === "abertos" ? "tab active" : "tab"} href={refValue ? `/operador/lgpd?ref=${refValue}` : "/operador/lgpd"}>
        Em aberto
      </Link>
      <Link className={filter === "todos" ? "tab active" : "tab"} href={`/operador/lgpd?filtro=todos${refValue ? `&ref=${refValue}` : ""}`}>
        Todas
      </Link>
      {hasCpf && (
        <Link className="tab" href="/operador/lgpd">
          Limpar CPF
        </Link>
      )}
    </nav>
  );
}

type Row = {
  id: string;
  cpf: string;
  kind: string;
  channel: string | null;
  note: string | null;
  status: string;
  resolution: string | null;
  created_at: string;
  resolved_at: string | null;
  source: string;
  due_on: string;
};

/** Data subject requests (LGPD art. 18) as an inbox by legal deadline: answer, remind, export and correct. */
export default async function LgpdPage({
  searchParams,
}: {
  searchParams: Promise<{
    cpf?: string;
    ref?: string;
    filtro?: string;
    registrado?: string;
    resolvido?: string;
    erro?: string;
    anonimizacao?: string;
    reaberto?: string;
    corrigido?: string;
    lembrete?: string;
  }>;
}) {
  const { client, membership } = await requireOperator();
  const canAdmin = operatorCan(membership.operator_role, "admin");
  const today = todayInBrazil();
  const params = await searchParams;
  const cpf = (openDocument(params.ref) ?? params.cpf ?? "").replace(/\D/g, "");
  const ref = cpf.length === 11 ? (sealDocument(cpf) ?? "") : "";
  const filter = params.filtro === "todos" ? "todos" : "abertos";
  let query = client
    .from("lgpd_requests")
    .select("id, cpf, kind, channel, note, status, resolution, created_at, resolved_at, source, due_on")
    .limit(200);
  // Open requests: closest legal deadline first.
  if (cpf.length === 11) query = query.eq("cpf", cpf);
  query =
    filter === "abertos"
      ? query.eq("status", "open").order("due_on", { ascending: true })
      : query.order("created_at", { ascending: false });
  const { data } = await query;
  const rows = (data ?? []) as Row[];
  const requestIds = rows.map((row) => row.id);
  const { data: history } = requestIds.length
    ? await client
        .from("admin_management_history")
        .select("id, entity_id, operation, reason, before_data, after_data, actor_id, created_at")
        .eq("entity", "lgpd")
        .in("entity_id", requestIds)
        .order("created_at", { ascending: false })
        .limit(1000)
    : { data: [] };
  const open = rows.filter((row) => row.status === "open");
  const byTone = (tone: string) => open.filter((row) => lgpdDeadline(row.due_on, today).tone === tone);

  const card = (row: Row): ReactNode => {
    const deadline = lgpdDeadline(row.due_on, today);
    return (
      <article key={row.id} className={`lg-request is-${row.status === "open" ? deadline.tone : "closed"}`}>
        <div className="lg-request-head">
          <strong>{KINDS[row.kind] ?? row.kind}</strong>
          <AdminBadge
            tone={
              row.status === "open"
                ? deadline.tone === "late"
                  ? "danger"
                  : deadline.tone === "soon"
                    ? "warning"
                    : "info"
                : row.status === "done"
                  ? "success"
                  : "danger"
            }
          >
            {row.status === "open" ? deadline.label : row.status === "done" ? "Atendido" : "Negado"}
          </AdminBadge>
        </div>
        <p className="lg-request-meta">
          CPF {formatCpf(row.cpf)} · {formatDateTime(row.created_at)} · {row.source === "cliente" ? "pelo cliente (app)" : "pelo operador"}
          {row.channel ? ` · ${row.channel}` : ""} · prazo {formatDay(row.due_on)}
        </p>
        {row.note && <p className="lg-request-copy">{row.note}</p>}
        {row.resolution && <p className="lg-request-meta">Resposta: {row.resolution}</p>}
        <div className="lg-request-actions">
          {row.status === "open" && (
            <ModalAction
              label="Responder"
              title="Responder ao titular"
              subtitle={`${KINDS[row.kind] ?? row.kind} · prazo ${formatDay(row.due_on)}`}
            >
              <form action={resolveLgpdRequest} className="lg-decision-form">
                <input type="hidden" name="id" value={row.id} />
                <div className="form-field">
                  <label htmlFor={`res-${row.id}`}>Resposta dada ao titular</label>
                  <textarea id={`res-${row.id}`} name="resolution" rows={4} maxLength={2000} />
                </div>
                <label className="cancel-confirm">
                  <input type="checkbox" name="confirm" value="yes" /> Para negar: confirmo que há base legal e que ela está na resposta
                </label>
                <div className="inline-actions">
                  <button className="a2-button is-primary" type="submit" name="status" value="done">
                    Marcar como atendido
                  </button>
                  <button className="a2-button is-secondary" type="submit" name="status" value="denied">
                    Negado (com base legal)
                  </button>
                </div>
              </form>
            </ModalAction>
          )}
          {row.status === "open" && (
            <form action={remindLgpdRequest}>
              <input type="hidden" name="id" value={row.id} />
              <PendingSubmit className="a2-button is-secondary" pendingLabel="Criando…">
                <AlarmClock size={14} aria-hidden="true" /> Lembrar-me
              </PendingSubmit>
            </form>
          )}
          <Link className="a2-button is-secondary" href={cpfHref(row.cpf)}>
            Ver cliente
          </Link>
          <details className="lg-more-actions">
            <summary className="a2-button is-secondary">Mais ações</summary>
            <div className="lg-more-actions-content">
              {row.source !== "cliente" && (
                <details>
                  <summary className="a2-button is-secondary">Corrigir registro do operador</summary>
                  <form action={correctLgpdRequest} className="boleto-form">
                    <input type="hidden" name="id" value={row.id} />
                    <label>
                      CPF
                      <input name="cpf" defaultValue={formatCpf(row.cpf)} inputMode="numeric" required />
                    </label>
                    <label>
                      Tipo
                      <select name="kind" defaultValue={row.kind}>
                        {Object.entries(KINDS).map(([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Canal
                      <input name="channel" defaultValue={row.channel ?? ""} maxLength={60} />
                    </label>
                    <label>
                      Detalhes
                      <textarea name="note" defaultValue={row.note ?? ""} rows={3} maxLength={2000} />
                    </label>
                    <label>
                      Motivo da correção
                      <input name="reason" required minLength={3} maxLength={300} />
                    </label>
                    <AdminSubmit className="a2-button is-secondary">Salvar correção</AdminSubmit>
                  </form>
                </details>
              )}
              {row.status !== "open" && (
                <details>
                  <summary className="a2-button is-secondary">Reabrir pedido</summary>
                  <form action={correctLgpdRequest} className="boleto-form">
                    <input type="hidden" name="id" value={row.id} />
                    <input type="hidden" name="reopen" value="yes" />
                    <label>
                      Motivo
                      <input name="reason" minLength={3} maxLength={300} required />
                    </label>
                    <p className="form-microcopy">Mantém CPF, texto original do cliente, respostas e prazo inicial.</p>
                    <AdminSubmit className="a2-button is-secondary">Reabrir pedido</AdminSubmit>
                  </form>
                </details>
              )}
              <AdminManagementHistory entries={((history ?? []) as AdminHistoryEntry[]).filter((event) => event.entity_id === row.id)} />
              {row.status === "open" && row.kind === "exclusao" && canAdmin && (
                <ConfirmAction
                  action={anonymizeCustomer}
                  hidden={{ cpf: row.cpf, request_id: row.id }}
                  label="Anonimizar dados"
                  warning="A conferência exige verificar parcelas ou acordos em aberto, solicitações em andamento e o prazo de guarda. A anonimização remove nome, contatos, endereço, referências e sessões do app deste CPF em todas as lojas. Preserva o CPF e os registros financeiros obrigatórios. A operação é irreversível."
                  confirmLabel="Confirmo a anonimização"
                />
              )}
            </div>
          </details>
        </div>
      </article>
    );
  };

  return (
    <AdminScreen>
      {params.reaberto && <AdminAlert tone="success">Pedido reaberto; o prazo inicial e as respostas foram preservados.</AdminAlert>}
      {params.corrigido && <AdminAlert tone="success">Registro corrigido. A versão anterior está no histórico.</AdminAlert>}
      {params.registrado && <AdminAlert tone="success">Pedido registrado.</AdminAlert>}
      {params.resolvido && <AdminAlert tone="success">Pedido encerrado.</AdminAlert>}
      {params.lembrete && <AdminAlert tone="success">Lembrete criado em Meus lembretes.</AdminAlert>}
      {params.erro && <AdminAlert tone="danger">Não foi possível concluir. Confira os dados e as permissões.</AdminAlert>}
      {params.anonimizacao && (
        <AdminAlert tone={params.anonimizacao === "ok" ? "success" : "danger"}>
          {params.anonimizacao === "ok" ? "Dados pessoais anonimizados." : "Não foi possível anonimizar agora."}
        </AdminAlert>
      )}
      <ProtoHead
        title="LGPD"
        lede="Pedidos de clientes sobre os próprios dados e os consentimentos coletados. Prazo legal de resposta: 15 dias."
      />
      <div className="metrics">
        <ProtoMetric
          label="Pedidos abertos"
          value={open.length}
          note="Dentro do prazo de resposta"
          tone={(filter === "todos" ? rows : open).length ? "attn" : undefined}
        />
        <ProtoMetric
          label="Atrasados"
          value={byTone("late").length}
          note="Pedidos fora do prazo"
          tone={byTone("late").length ? "attn" : undefined}
        />
        <ProtoMetric label="Vencem em até 3 dias" value={byTone("soon").length} note="Priorize a resposta" />
        <ProtoMetric label="No prazo" value={byTone("ok").length} note="Pedidos em acompanhamento" />
      </div>
      <ProtoCard
        title="Solicitações"
        subtitle={`${(filter === "todos" ? rows : open).length} pedido(s) exibido(s)`}
        actions={<LgpdFilters filter={filter} refValue={ref} hasCpf={cpf.length === 11} />}
      >
        {(filter === "todos" ? rows : open).length ? (
          <div className="lg-request-list">{(filter === "todos" ? rows : open).map(card)}</div>
        ) : (
          <AdminEmpty
            title={filter === "todos" ? "Nenhum pedido registrado" : "Nenhum pedido aberto"}
            description="Novas solicitações dos titulares aparecerão aqui."
          />
        )}
      </ProtoCard>
      <div className="grid-2">
        <ProtoCard title="Registrar pedido" subtitle="Confirme a identidade do titular antes de entregar dados.">
          <form action={createLgpdRequest} className="lg-form">
            <label>
              CPF do titular
              <input name="cpf" inputMode="numeric" defaultValue={cpf ? formatCpf(cpf) : ""} required />
            </label>
            <label>
              Tipo de solicitação
              <select name="kind">
                {Object.entries(KINDS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Canal de recebimento
              <input name="channel" maxLength={60} placeholder="E-mail, WhatsApp ou carta" />
            </label>
            <label>
              Detalhes
              <textarea name="note" rows={3} maxLength={2000} />
            </label>
            <PendingSubmit className="btn btn-primary" pendingLabel="Registrando…">
              Registrar pedido
            </PendingSubmit>
          </form>
        </ProtoCard>
        {canAdmin && (
          <ProtoCard title="Exportar dados do titular" subtitle="A exportação é registrada na auditoria.">
            <form method="post" action="/operador/lgpd/exportar" className="lg-form">
              <label>
                CPF
                <input name="cpf" inputMode="numeric" defaultValue={cpf ? formatCpf(cpf) : ""} required />
              </label>
              <button className="btn" type="submit">
                <Download size={15} aria-hidden="true" /> Baixar arquivo
              </button>
            </form>
          </ProtoCard>
        )}
      </div>
    </AdminScreen>
  );
  /* legacy body retained below for the action/query migration
  return <AdminScreen><div className="rede-screen">
    <RedeHead eyebrow="Privacidade" title="Pedidos LGPD" description="Acompanhe solicitações dos titulares e responda dentro do prazo legal." />
    {params.reaberto && <AdminAlert tone="success">Pedido reaberto; o prazo inicial e as respostas foram preservados.</AdminAlert>}
    {params.corrigido && <AdminAlert tone="success">Registro corrigido. A versão anterior está no histórico.</AdminAlert>}
    {params.registrado && <AdminAlert tone="success">Pedido registrado.</AdminAlert>}{params.resolvido && <AdminAlert tone="success">Pedido encerrado.</AdminAlert>}{params.lembrete && <AdminAlert tone="success">Lembrete criado em Meus lembretes.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{params.erro === "negar" ? "Para negar, confirme a base legal e registre a justificativa na resposta." : params.erro === "encerrar" ? "Não foi possível encerrar. Atualize a lista e confira o status." : params.erro === "lembrete" ? "Não foi possível criar o lembrete. Confira se o pedido ainda está aberto." : "Não foi possível concluir. Confira os dados e as permissões."}</AdminAlert>}
    {error && <AdminAlert tone="danger"><ErrorNote retry>Não foi possível carregar os pedidos.</ErrorNote></AdminAlert>}
    {params.anonimizacao && (params.anonimizacao === "ok" ? <AdminAlert tone="success">{anonymizeMessages.ok}</AdminAlert> : <AdminAlert tone="danger">{anonymizeMessages[params.anonimizacao] ?? "Não foi possível anonimizar agora."}</AdminAlert>)}
    <RedeMetrics>
      <RedeMetric label="Prazo mais próximo" value={urgent ? `${Math.abs(urgentDeadline!.days)} ${urgentDeadline!.days < 0 ? "dia(s) em atraso" : urgentDeadline!.days === 0 ? "vence hoje" : "dia(s)"}` : "Sem urgências"} note={urgent ? `${KINDS[urgent.kind] ?? urgent.kind} · ${formatCpf(urgent.cpf)} · ${formatDay(urgent.due_on)}` : "Nenhum pedido aberto"} tone={urgentDeadline?.tone === "late" ? "risk" : undefined} />
      <RedeMetric label="Atrasados" value={byTone("late").length} note="Pedidos abertos fora do prazo" tone={byTone("late").length ? "risk" : undefined} />
      <RedeMetric label="Vencem em até 3 dias" value={byTone("soon").length} note="Priorize a resposta" />
      <RedeMetric label="No prazo" value={byTone("ok").length} note="Pedidos em acompanhamento" />
    </RedeMetrics>
    <div className="grid-main-side lg-workspace">
      <main className="lg-worklist">
        <AdminPanel title="Solicitações" description={cpf.length === 11 ? `Filtradas pelo CPF ${formatCpf(cpf)}.` : `${open.length} abertas${filter === "todos" ? ` · ${closed.length} encerradas` : ""}.`} actions={<nav className="lg-filter" aria-label="Filtrar solicitações"><Link aria-current={filter === "abertos" ? "page" : undefined} href={`/operador/lgpd${ref ? `?ref=${ref}` : ""}`}>Em aberto</Link><Link aria-current={filter === "todos" ? "page" : undefined} href={`/operador/lgpd?${new URLSearchParams({ filtro: "todos", ...(ref ? { ref } : {}) })}`}>Todas</Link>{cpf.length === 11 && <Link href={`/operador/lgpd${filter === "todos" ? "?filtro=todos" : ""}`}>Limpar CPF</Link>}</nav>}>
          {rows.length === 200 && <AdminAlert tone="warning">Mostrando os 200 pedidos mais recentes ou mais próximos do prazo.</AdminAlert>}
          {!error && open.length === 0 && <AdminEmpty title="Nenhum pedido em aberto" description="Novas solicitações dos titulares aparecerão aqui." />}
          {open.length > 0 && <div className="lg-deadline-groups">{COLUMNS.map(column => <section className={`lg-deadline-group is-${column.tone}`} key={column.tone}><header><h3>{column.title}</h3><AdminBadge tone={column.tone === "late" ? "danger" : column.tone === "soon" ? "warning" : "success"}>{byTone(column.tone).length}</AdminBadge></header>{byTone(column.tone).length ? <ul className="lg-request-list">{byTone(column.tone).map(card)}</ul> : <p>{column.empty}</p>}</section>)}</div>}
          {filter === "todos" && <section className="lg-closed-list"><h3>Encerrados <span>{closed.length}</span></h3>{closed.length ? <ul className="lg-request-list">{closed.map(card)}</ul> : <AdminEmpty title="Nenhum pedido encerrado" />}</section>}
        </AdminPanel>
      </main>
      <aside className="lg-tools">
        <AdminPanel title="Registrar pedido" description="Confirme a identidade do titular antes de entregar dados.">
          <form action={createLgpdRequest} className="lg-form"><label>CPF do titular<input name="cpf" inputMode="numeric" defaultValue={cpf ? formatCpf(cpf) : ""} required /></label><label>Tipo de solicitação<select name="kind">{Object.entries(KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label>Canal de recebimento<input name="channel" maxLength={60} placeholder="E-mail, WhatsApp ou carta" /></label><label>Detalhes<textarea name="note" rows={3} maxLength={2000} /></label><PendingSubmit className="a2-button is-primary" pendingLabel="Registrando…">Registrar pedido</PendingSubmit></form>
        </AdminPanel>
        {canAdmin && <AdminPanel title="Exportar dados do titular" description="O arquivo inclui cadastro, solicitações, decisões, vendas, parcelas e contatos. A exportação é registrada na auditoria."><form method="post" action="/operador/lgpd/exportar" className="lg-form"><label>CPF<input name="cpf" inputMode="numeric" defaultValue={cpf ? formatCpf(cpf) : ""} required /></label><button className="a2-button is-secondary" type="submit"><Download size={15} aria-hidden="true" /> Baixar arquivo</button></form><p className="lg-retention-note">Contratos e pagamentos podem ter prazo legal de guarda. Em pedidos de exclusão, informe a base legal aplicável.</p></AdminPanel>}
      </aside>
    </div>
  </div></AdminScreen>;
  */
}
