import { cpfHref, openDocument, sealDocument } from "@/lib/security/document-ref.mjs";
import { AdminManagementHistory, type AdminHistoryEntry } from "@/components/operator/admin-management-history";
import { ActionMenu } from "@/components/action-menu";
import { correctLgpdRequest } from "@/app/actions/admin-management";
import { SettingsSubmitButton } from "@/components/operator/settings-form";
import Link from "next/link";
import type { ReactNode } from "react";
import { AlarmClock, Download, ShieldCheck } from "lucide-react";
import { createLgpdRequest, resolveLgpdRequest } from "@/app/actions/operator-tools";
import { remindLgpdRequest } from "@/app/actions/system-module";
import { anonymizeCustomer } from "@/app/actions/compliance";
import { ConfirmAction } from "@/components/confirm-action";
import { ModalAction } from "@/components/modal-action";
import { PendingSubmit } from "@/components/pending-submit";
import { CountUp } from "@/components/operator/count-up";
import { operatorCan } from "@/lib/operator/permissions";
import { lgpdDeadline } from "@/lib/operator/system-module";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { formatCpf, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";
import "./lgpd.css";

const KINDS: Record<string, string> = { acesso: "Acesso aos dados", correcao: "Correção", exclusao: "Exclusão", portabilidade: "Portabilidade", revogacao: "Revogação do consentimento", outro: "Outro" };
const COLUMNS = [{ tone: "late", title: "Atrasados", empty: "Nenhum pedido atrasado." }, { tone: "soon", title: "Vencem em até 3 dias", empty: "Nada vence nos próximos 3 dias." }, { tone: "ok", title: "No prazo", empty: "Nenhum pedido no prazo." }] as const;

type Row = { id: string; cpf: string; kind: string; channel: string | null; note: string | null; status: string; resolution: string | null; created_at: string; resolved_at: string | null; source: string; due_on: string };

/** Data subject requests (LGPD art. 18) as an inbox by legal deadline: answer, remind, export and correct. */
export default async function LgpdPage({ searchParams }: { searchParams: Promise<{ cpf?: string; ref?: string; filtro?: string; registrado?: string; resolvido?: string; erro?: string; anonimizacao?: string; reaberto?: string; corrigido?: string; lembrete?: string }> }) {
  const { client, membership } = await requireOperator();
  const canAdmin = operatorCan(membership.operator_role, "admin");
  const today = todayInBrazil();
  const params = await searchParams;
  const cpf = (openDocument(params.ref) ?? params.cpf ?? "").replace(/\D/g, "");
  const ref = cpf.length === 11 ? sealDocument(cpf) ?? "" : "";
  const filter = params.filtro === "todos" ? "todos" : "abertos";
  let query = client.from("lgpd_requests").select("id, cpf, kind, channel, note, status, resolution, created_at, resolved_at, source, due_on").limit(200);
  // Open requests: closest legal deadline first.
  if (cpf.length === 11) query = query.eq("cpf", cpf);
  query = filter === "abertos" ? query.eq("status", "open").order("due_on", { ascending: true }) : query.order("created_at", { ascending: false });
  const [{ data, error }, { data: settings }] = await Promise.all([query, client.from("platform_settings").select("lgpd_retention_years").eq("singleton", true).maybeSingle()]);
  const rows = (data ?? []) as Row[];
  const requestIds = rows.map(row => row.id);
  const { data: history } = requestIds.length ? await client.from("admin_management_history").select("id, entity_id, operation, reason, before_data, after_data, actor_id, created_at").eq("entity", "lgpd").in("entity_id", requestIds).order("created_at", { ascending: false }).limit(1000) : { data: [] };
  const anonymizeMessages: Record<string, string> = {
    ok: "Dados pessoais anonimizados. O CPF e os registros financeiros obrigatórios foram mantidos.",
    open_debt: "Não foi possível anonimizar: há parcelas ou acordo em aberto.",
    in_progress: "Não foi possível anonimizar: há solicitação em andamento.",
    retention: `Não foi possível anonimizar: ainda no prazo legal de guarda de ${settings?.lgpd_retention_years ?? 5} anos.`,
    not_found: "Não há cadastro com este CPF.",
    invalid: "CPF inválido.",
  };
  const open = rows.filter((row) => row.status === "open");
  const closed = rows.filter((row) => row.status !== "open");
  const byTone = (tone: string) => open.filter((row) => lgpdDeadline(row.due_on, today).tone === tone);
  const urgent = open[0];
  const urgentDeadline = urgent ? lgpdDeadline(urgent.due_on, today) : null;

  const card = (row: Row): ReactNode => {
    const deadline = lgpdDeadline(row.due_on, today);
    return <li key={row.id} className={`lg-card is-${row.status === "open" ? deadline.tone : "closed"}`}>
      <div className="lg-top"><strong>{KINDS[row.kind] ?? row.kind}</strong>
        <span className={`status-pill ${row.status === "open" ? deadline.tone === "late" ? "status-declined" : deadline.tone === "soon" ? "status-pending" : "status-review" : row.status === "done" ? "status-approved" : "status-declined"}`}>{row.status === "open" ? deadline.label : row.status === "done" ? "Atendido" : "Negado"}</span></div>
      <p className="lg-meta">CPF {formatCpf(row.cpf)} · {formatDateTime(row.created_at)} · {row.source === "cliente" ? "pelo cliente (app)" : "pelo operador"}{row.channel ? ` · ${row.channel}` : ""} · prazo {formatDay(row.due_on)}</p>
      {row.note && <p className="decision-reason">{row.note}</p>}
      {row.resolution && <p className="lg-meta">Resposta: {row.resolution}</p>}
      <div className="lg-actions">
        {row.status === "open" && <ModalAction label="Responder" title="Responder ao titular" subtitle={`${KINDS[row.kind] ?? row.kind} · prazo ${formatDay(row.due_on)}`}>
          <form action={resolveLgpdRequest} className="decision-form">
            <input type="hidden" name="id" value={row.id} />
            <div className="form-field"><label htmlFor={`res-${row.id}`}>Resposta dada ao titular</label><textarea id={`res-${row.id}`} name="resolution" rows={4} maxLength={2000} /></div>
            <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" /> Para negar: confirmo que há base legal e que ela está na resposta</label>
            <div className="inline-actions"><button className="button-primary" type="submit" name="status" value="done">Marcar como atendido</button><button className="button-secondary" type="submit" name="status" value="denied">Negado (com base legal)</button></div>
          </form>
        </ModalAction>}
        {row.status === "open" && <form action={remindLgpdRequest}><input type="hidden" name="id" value={row.id} /><PendingSubmit className="disclosure-button" pendingLabel="Criando…"><AlarmClock size={14} aria-hidden="true" /> Lembrar-me</PendingSubmit></form>}
        <Link className="disclosure-button" href={cpfHref(row.cpf)}>Ver cliente</Link>
        <ActionMenu title={`Pedido LGPD ${row.id}`}>
          {row.source !== "cliente" && <details><summary className="disclosure-button">Corrigir registro do operador</summary><form action={correctLgpdRequest} className="boleto-form"><input type="hidden" name="id" value={row.id} /><label>CPF<input name="cpf" defaultValue={formatCpf(row.cpf)} inputMode="numeric" required /></label><label>Tipo<select name="kind" defaultValue={row.kind}>{Object.entries(KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label>Canal<input name="channel" defaultValue={row.channel ?? ""} maxLength={60} /></label><label>Detalhes<textarea name="note" defaultValue={row.note ?? ""} rows={3} maxLength={2000} /></label><label>Motivo da correção<input name="reason" required minLength={3} maxLength={300} /></label><SettingsSubmitButton className="button-secondary">Salvar correção</SettingsSubmitButton></form></details>}
          {row.status !== "open" && <details><summary className="disclosure-button">Reabrir pedido</summary><form action={correctLgpdRequest} className="boleto-form"><input type="hidden" name="id" value={row.id} /><input type="hidden" name="reopen" value="yes" /><label>Motivo<input name="reason" minLength={3} maxLength={300} required /></label><p className="form-microcopy">Mantém CPF, texto original do cliente, respostas e prazo inicial.</p><SettingsSubmitButton className="button-secondary">Reabrir pedido</SettingsSubmitButton></form></details>}
          <AdminManagementHistory entries={((history ?? []) as AdminHistoryEntry[]).filter(event => event.entity_id === row.id)} />
          {row.status === "open" && row.kind === "exclusao" && canAdmin && <ConfirmAction action={anonymizeCustomer} hidden={{ cpf: row.cpf, request_id: row.id }} label="Anonimizar dados" warning="A conferência exige verificar parcelas ou acordos em aberto, solicitações em andamento e o prazo de guarda. A anonimização remove nome, contatos, endereço, referências e sessões do app deste CPF em todas as lojas. Preserva o CPF e os registros financeiros obrigatórios. A operação é irreversível." confirmLabel="Confirmo a anonimização" />}
        </ActionMenu>
      </div>
    </li>;
  };

  return <div className="page-content ob-page">
    <header className="ob-hello"><div><p>Sistema</p><h1>Pedidos do titular (LGPD)</h1></div></header>
    <p className="ob-quiet">A LGPD dá até 15 dias para responder. Confirme a identidade do titular antes de entregar qualquer dado.</p>
    {params.reaberto && <div className="info-banner" role="status">Pedido reaberto com o prazo inicial e as respostas anteriores preservados.</div>}
    {params.corrigido && <div className="info-banner" role="status">Registro corrigido. A versão anterior está no histórico.</div>}
    {params.registrado && <div className="info-banner" role="status">Pedido registrado.</div>}
    {params.resolvido && <div className="info-banner" role="status">Pedido encerrado.</div>}
    {params.lembrete && <div className="info-banner" role="status">Lembrete criado em Meus lembretes, para o dia anterior ao prazo.</div>}
    {params.erro === "negar" && <ErrorNote>Para negar, marque a confirmação e escreva a resposta com a base legal (10+ caracteres).</ErrorNote>}
    {params.erro === "encerrar" && <ErrorNote>Não foi possível encerrar o pedido. Ele pode já ter sido encerrado por outra pessoa; atualize a página.</ErrorNote>}
    {params.erro === "lembrete" && <ErrorNote>Não foi possível criar o lembrete. O pedido pode já ter sido encerrado; atualize a página.</ErrorNote>}
    {params.erro && !["negar", "encerrar", "lembrete"].includes(params.erro) && <ErrorNote>Não foi possível concluir. Confira CPF, tipo e motivo; o registro original do cliente só permite reabertura.</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível carregar os pedidos.</ErrorNote>}
    {params.anonimizacao && (params.anonimizacao === "ok" ? <div className="info-banner" role="status">{anonymizeMessages.ok}</div> : <ErrorNote>{anonymizeMessages[params.anonimizacao] ?? "Não foi possível anonimizar agora."}</ErrorNote>)}

    <div className="ob-grid lg-top-grid">
      <section className={`ob-card ob-dark lg-urgent${urgentDeadline?.tone === "late" ? " is-late" : ""}`} aria-labelledby="lg-urgent">
        <div className="ob-head"><h2 id="lg-urgent">{urgent ? "Próximo prazo" : "Sem pedidos em aberto"}</h2>{urgentDeadline?.tone === "late" && <span className="om-live lg-late-dot" aria-hidden="true" />}</div>
        {urgent && urgentDeadline ? <>
          <div className="ob-kpi"><div><strong className={`ob-big${urgentDeadline.tone === "late" ? " lg-bad" : ""}`}><CountUp value={Math.abs(urgentDeadline.days)} /> <span className="ob-label">{urgentDeadline.days < 0 ? "dia(s) de atraso" : urgentDeadline.days === 0 ? "vence hoje" : "dia(s) restantes"}</span></strong><small>{KINDS[urgent.kind] ?? urgent.kind} · CPF {formatCpf(urgent.cpf)} · prazo {formatDay(urgent.due_on)}</small></div></div>
        </> : <p className="ob-quiet">Quando o titular pedir algo, registre ao lado. O prazo começa a contar na hora.</p>}
      </section>
      {COLUMNS.map((column) => <section key={column.tone} className="ob-card lg-count"><div className="ob-head"><h2>{column.title}</h2></div>
        <div className="ob-kpi"><div><strong className={`ob-big${column.tone === "late" && byTone("late").length ? " lg-bad" : ""}`}><CountUp value={byTone(column.tone).length} /></strong><small>pedido(s) em aberto</small></div></div></section>)}
    </div>

    <div className="lg-layout">
      <div className="lg-main">
        <FilterChips active={filter} items={[{ key: "abertos", label: "Em aberto", href: `/operador/lgpd${ref ? `?ref=${ref}` : ""}` }, { key: "todos", label: "Todos", href: `/operador/lgpd?${new URLSearchParams({ filtro: "todos", ...(ref ? { ref } : {}) })}` }]} />
        {cpf.length === 11 && <p className="ob-quiet">Lista filtrada pelo CPF {formatCpf(cpf)}. <Link className="table-link" href={`/operador/lgpd${filter === "todos" ? "?filtro=todos" : ""}`}>Ver todos os CPFs</Link></p>}
        {rows.length === 200 && <p className="ob-quiet">Mostrando os 200 {filter === "abertos" ? "pedidos com prazo mais próximo" : "pedidos mais recentes"}.</p>}
        {!error && open.length === 0 && <p className="ob-ghost">{filter === "abertos" ? "Nenhum pedido em aberto. Quando o titular pedir algo, registre no formulário ao lado." : "Nenhum pedido em aberto neste CPF."}</p>}
        {open.length > 0 && <div className="ob-cols lg-cols">{COLUMNS.map((column) => <div key={column.tone} className="ob-col"><header><span>{column.title}</span><b>{byTone(column.tone).length}</b></header>
          {byTone(column.tone).length === 0 ? <p className="ob-ghost">{column.empty}</p> : <ul className="lg-list">{byTone(column.tone).map(card)}</ul>}</div>)}</div>}
        {filter === "todos" && <section className="ob-card" aria-labelledby="lg-closed"><div className="ob-head"><h2 id="lg-closed">Encerrados</h2><span className="ob-label">{closed.length}</span></div>
          {closed.length === 0 ? <p className="ob-ghost">Nenhum pedido encerrado ainda.</p> : <ul className="lg-list">{closed.map(card)}</ul>}</section>}
      </div>
      <aside className="lg-side">
        <section className="ob-card">
          <div className="ob-head"><div><h2>Novo pedido</h2><p>Confirme a identidade do titular antes de entregar qualquer dado.</p></div><ShieldCheck size={18} aria-hidden="true" /></div>
          <form action={createLgpdRequest} className="decision-form">
            <div className="form-field"><label htmlFor="lgpd-cpf">CPF do titular</label><input id="lgpd-cpf" name="cpf" inputMode="numeric" defaultValue={cpf ? formatCpf(cpf) : ""} required /></div>
            <div className="form-field"><label htmlFor="lgpd-kind">Tipo</label><select id="lgpd-kind" name="kind">{Object.entries(KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
            <div className="form-field"><label htmlFor="lgpd-channel">Recebido por</label><input id="lgpd-channel" name="channel" maxLength={60} placeholder="E-mail, WhatsApp, carta…" /></div>
            <div className="form-field"><label htmlFor="lgpd-note">Detalhes</label><textarea id="lgpd-note" name="note" rows={3} maxLength={2000} /></div>
            <PendingSubmit className="button-primary" pendingLabel="Registrando…">Registrar pedido</PendingSubmit>
          </form>
        </section>
        {canAdmin && <details className="ob-card">
          <summary>Dados de acesso do titular</summary>
          <p className="ob-quiet">Exporte dados de cadastro, solicitações, decisões, vendas, parcelas, contrato, contatos de cobrança e pedidos para responder a um pedido de acesso. A exportação fica na auditoria.</p>
          <form method="post" action="/operador/lgpd/exportar" className="decision-form">
            <div className="form-field"><label htmlFor="export-cpf">CPF</label><input id="export-cpf" name="cpf" inputMode="numeric" defaultValue={cpf ? formatCpf(cpf) : ""} required /></div>
            <button className="button-secondary" type="submit"><Download size={14} aria-hidden="true" /> Baixar arquivo com os dados</button>
          </form>
          <p className="ob-quiet">Exclusão: dados de contratos e pagamentos precisam ser guardados pelo prazo legal (ex.: 5 anos do Código Civil e obrigações fiscais). Nesses casos, registre o pedido e responda informando a base legal da retenção.</p>
        </details>}
      </aside>
    </div>
  </div>;
}
