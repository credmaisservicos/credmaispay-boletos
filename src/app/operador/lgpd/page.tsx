import { AdminManagementHistory, type AdminHistoryEntry } from "@/components/operator/admin-management-history";
import { ActionMenu } from "@/components/action-menu";
import { correctLgpdRequest } from "@/app/actions/admin-management";
import { SettingsSubmitButton } from "@/components/operator/settings-form";
import Link from "next/link";
import { Download, ShieldCheck } from "lucide-react";
import { createLgpdRequest, resolveLgpdRequest } from "@/app/actions/operator-tools";
import { anonymizeCustomer } from "@/app/actions/compliance";
import { ConfirmAction } from "@/components/confirm-action";
import { operatorCan } from "@/lib/operator/permissions";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { formatCpf, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { DonutChart, SegmentBar } from "@/components/charts";

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

const KINDS: Record<string, string> = { acesso: "Acesso aos dados", correcao: "Correção", exclusao: "Exclusão", portabilidade: "Portabilidade", revogacao: "Revogação do consentimento", outro: "Outro" };

/** Data subject requests (LGPD art. 18): register, export the customer's data and record the answer. */
export default async function LgpdPage({ searchParams }: { searchParams: Promise<{ cpf?: string; filtro?: string; registrado?: string; resolvido?: string; erro?: string; anonimizacao?: string; reaberto?: string; corrigido?: string }> }) {
  const { client, membership } = await requireOperator();
  const canAdmin = operatorCan(membership.operator_role ?? "admin", "admin");
  const today = todayInBrazil();
  const params = await searchParams;
  const cpf = (params.cpf ?? "").replace(/\D/g, "");
  const filter = params.filtro === "todos" ? "todos" : "abertos";
  let query = client.from("lgpd_requests").select("id, cpf, kind, channel, note, status, resolution, created_at, resolved_at, source, due_on").limit(200);
  // Open requests: closest legal deadline first.
  if (cpf.length === 11) query = query.eq("cpf", cpf);
  query = filter === "abertos" ? query.eq("status", "open").order("due_on", { ascending: true }) : query.order("created_at", { ascending: false });
  const [{ data, error }, { data: settings }] = await Promise.all([query, client.from("platform_settings").select("lgpd_retention_years").eq("singleton", true).maybeSingle()]);
  const requestIds = (data ?? []).map(row => row.id);
  const { data: history } = requestIds.length ? await client.from("admin_management_history").select("id, entity_id, operation, reason, before_data, after_data, actor_id, created_at").eq("entity", "lgpd").in("entity_id", requestIds).order("created_at", { ascending: false }).limit(1000) : { data: [] };
  const anonymizeMessages: Record<string, string> = {
    ok: "Dados pessoais anonimizados. O CPF e os registros financeiros obrigatórios foram mantidos.",
    open_debt: "Não foi possível anonimizar: há parcelas ou acordo em aberto.",
    in_progress: "Não foi possível anonimizar: há solicitação em andamento.",
    retention: `Não foi possível anonimizar: ainda no prazo legal de guarda de ${settings?.lgpd_retention_years ?? 5} anos.`,
    not_found: "Não há cadastro com este CPF.",
    invalid: "CPF inválido.",
  };

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Sistema</p><h1>Pedidos do titular (LGPD)</h1><p>Registre pedidos de acesso, correção, exclusão ou portabilidade, exporte os dados do CPF e anote a resposta. O prazo de resposta da LGPD é de até 15 dias.</p></div></div>
    {params.reaberto && <div className="info-banner" role="status">Pedido reaberto com o prazo inicial e as respostas anteriores preservados.</div>}
    {params.corrigido && <div className="info-banner" role="status">Registro corrigido. A versão anterior está no histórico.</div>}
    {params.registrado && <div className="info-banner" role="status">Pedido registrado.</div>}
    {params.resolvido && <div className="info-banner" role="status">Pedido encerrado.</div>}
    {params.erro === "negar" && <ErrorNote>Para negar, marque a confirmação e escreva a resposta com a base legal (10+ caracteres).</ErrorNote>}
    {params.erro === "encerrar" && <ErrorNote>Não foi possível encerrar o pedido. Ele pode já ter sido encerrado por outra pessoa; atualize a página.</ErrorNote>}
    {params.erro && params.erro !== "negar" && params.erro !== "encerrar" && <ErrorNote>Não foi possível concluir. Confira CPF, tipo e motivo; o registro original do cliente só permite reabertura.</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível carregar os pedidos.</ErrorNote>}
    {params.anonimizacao && (params.anonimizacao === "ok" ? <div className="info-banner" role="status">{anonymizeMessages.ok}</div> : <ErrorNote>{anonymizeMessages[params.anonimizacao] ?? "Não foi possível anonimizar agora."}</ErrorNote>)}
    {(() => {
      const open = (data ?? []).filter((row) => row.status === "open");
      const late = open.filter((row) => row.due_on < today).length, soon = open.filter((row) => row.due_on >= today && daysBetween(today, row.due_on) <= 3).length;
      const colors = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "var(--muted)"];
      return <div className="lgpd-band">
        <section className="panel p-4"><SegmentBar title="Pedidos em aberto pelo prazo" caption="A LGPD dá até 15 dias para responder." parts={[
          { label: "Atrasados", value: late, display: String(late), color: "var(--bad)" },
          { label: "Vencem em até 3 dias", value: soon, display: String(soon), color: "var(--chart-4)" },
          { label: "No prazo", value: open.length - late - soon, display: String(open.length - late - soon), color: "var(--chart-2)" },
        ]} /></section>
        <section className="panel p-4"><DonutChart title="Tipos de pedido" caption={filter === "abertos" ? "Em aberto" : "Todos na lista"} center={String((data ?? []).length)} centerLabel="pedidos" slices={Object.entries(KINDS).map(([key, label], index) => { const value = (data ?? []).filter((row) => row.kind === key).length; return { label, value, display: String(value), color: colors[index] }; })} /></section>
      </div>;
    })()}
    <div className="settings-columns">
      <section className="detail-card">
        <div className="form-panel-heading"><span className="form-step"><ShieldCheck size={15} /></span><div><h2>Novo pedido</h2><p>Confirme a identidade do titular antes de entregar qualquer dado.</p></div></div>
        <form action={createLgpdRequest} className="decision-form">
          <div className="form-field"><label htmlFor="lgpd-cpf">CPF do titular</label><input id="lgpd-cpf" name="cpf" inputMode="numeric" defaultValue={cpf ? formatCpf(cpf) : ""} required /></div>
          <div className="form-field"><label htmlFor="lgpd-kind">Tipo</label><select id="lgpd-kind" name="kind">{Object.entries(KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
          <div className="form-field"><label htmlFor="lgpd-channel">Recebido por</label><input id="lgpd-channel" name="channel" maxLength={60} placeholder="E-mail, WhatsApp, carta…" /></div>
          <div className="form-field"><label htmlFor="lgpd-note">Detalhes</label><textarea id="lgpd-note" name="note" rows={3} maxLength={2000} /></div>
          <button className="button-primary" type="submit">Registrar pedido</button>
        </form>
      </section>
      <section className="detail-card">
        <h2>Exportar dados de um CPF</h2>
        <p>Arquivo com cadastro, solicitações, decisões, vendas, parcelas, contrato, contatos de cobrança e pedidos. A exportação fica na auditoria.</p>
        <form method="get" action="/operador/lgpd/exportar" className="decision-form">
          <div className="form-field"><label htmlFor="export-cpf">CPF</label><input id="export-cpf" name="cpf" inputMode="numeric" defaultValue={cpf ? formatCpf(cpf) : ""} required /></div>
          <button className="button-secondary" type="submit"><Download size={14} /> Baixar arquivo com os dados</button>
        </form>
        <p className="status-explainer">Exclusão: dados de contratos e pagamentos precisam ser guardados pelo prazo legal (ex.: 5 anos do Código Civil e obrigações fiscais). Nesses casos, registre o pedido e responda informando a base legal da retenção.</p>
      </section>
    </div>
    <FilterChips active={filter} items={[{ key: "abertos", label: "Em aberto", href: `/operador/lgpd${cpf ? `?cpf=${cpf}` : ""}` }, { key: "todos", label: "Todos", href: `/operador/lgpd?${new URLSearchParams({ filtro: "todos", ...(cpf ? { cpf } : {}) })}` }]} />
    {cpf.length === 11 && <p className="form-microcopy">Lista filtrada pelo CPF {formatCpf(cpf)}. <Link className="table-link" href={`/operador/lgpd${filter === "todos" ? "?filtro=todos" : ""}`}>Ver todos os CPFs</Link></p>}
    {(data ?? []).length === 200 && <p className="form-microcopy">Mostrando os 200 {filter === "abertos" ? "pedidos com prazo mais próximo" : "pedidos mais recentes"}.</p>}
    {error ? null : (data ?? []).length === 0 ? <p className="empty-state">{filter === "abertos" ? "Nenhum pedido em aberto. Quando o titular pedir algo, registre acima." : "Nenhum pedido registrado."}</p> : <div className="grid gap-3">{(data ?? []).map((row) => <section key={row.id} className="detail-card">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h2>{KINDS[row.kind] ?? row.kind} · CPF {formatCpf(row.cpf)}</h2><p className="mt-1 text-[11px] text-muted">{formatDateTime(row.created_at)} · {row.source === "cliente" ? "pelo cliente (app)" : "pelo operador"}{row.channel ? ` · ${row.channel}` : ""} · prazo {formatDay(row.due_on)}</p></div>
        <span className="inline-actions !gap-1">{row.status === "open" && (row.due_on < today ? <span className="status-pill status-declined">Atrasado</span> : <span className={`status-pill ${daysBetween(today, row.due_on) <= 3 ? "status-pending" : "status-review"}`}>{row.due_on === today ? "Vence hoje" : `Vence em ${daysBetween(today, row.due_on)} dia(s)`}</span>)}<span className={`status-pill ${row.status === "open" ? "status-pending" : row.status === "done" ? "status-approved" : "status-declined"}`}>{row.status === "open" ? "Em aberto" : row.status === "done" ? "Atendido" : "Negado"}</span></span></div>
      <ActionMenu title={`Pedido LGPD ${row.id}`}>
        {row.source !== "cliente" && <details><summary className="disclosure-button">Corrigir registro do operador</summary><form action={correctLgpdRequest} className="boleto-form"><input type="hidden" name="id" value={row.id} /><label>CPF<input name="cpf" defaultValue={formatCpf(row.cpf)} inputMode="numeric" required /></label><label>Tipo<select name="kind" defaultValue={row.kind}>{Object.entries(KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label>Canal<input name="channel" defaultValue={row.channel ?? ""} maxLength={60} /></label><label>Detalhes<textarea name="note" defaultValue={row.note ?? ""} rows={3} maxLength={2000} /></label><label>Motivo da correção<input name="reason" required minLength={3} maxLength={300} /></label><SettingsSubmitButton className="button-secondary">Salvar correção</SettingsSubmitButton></form></details>}
        {row.status !== "open" && <details><summary className="disclosure-button">Reabrir pedido</summary><form action={correctLgpdRequest} className="boleto-form"><input type="hidden" name="id" value={row.id} /><input type="hidden" name="reopen" value="yes" /><label>Motivo<input name="reason" minLength={3} maxLength={300} required /></label><p className="form-microcopy">Mantém CPF, texto original do cliente, respostas e prazo inicial.</p><SettingsSubmitButton className="button-secondary">Reabrir pedido</SettingsSubmitButton></form></details>}
        <AdminManagementHistory entries={((history ?? []) as AdminHistoryEntry[]).filter(event => event.entity_id === row.id)} />
      </ActionMenu>
      {row.note && <p className="decision-reason mt-2">{row.note}</p>}
      {row.resolution && <p className="status-explainer">Resposta: {row.resolution}</p>}
      {row.status === "open" && <form action={resolveLgpdRequest} className="decision-form mt-2">
        <input type="hidden" name="id" value={row.id} />
        <div className="form-field"><label htmlFor={`res-${row.id}`}>Resposta dada ao titular</label><textarea id={`res-${row.id}`} name="resolution" rows={2} maxLength={2000} /></div>
        <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" /> Para negar: confirmo que há base legal e que ela está na resposta</label>
        <div className="inline-actions"><button className="button-primary" type="submit" name="status" value="done">Marcar como atendido</button><button className="button-secondary" type="submit" name="status" value="denied">Negado (com base legal)</button></div>
      </form>}
      {row.status === "open" && row.kind === "exclusao" && canAdmin && <div className="mt-2"><ConfirmAction action={anonymizeCustomer} hidden={{ cpf: row.cpf, request_id: row.id }} label="Anonimizar dados" warning="Remove nome, contatos, endereço, referências e sessões do app deste CPF em todas as lojas. O CPF e os registros financeiros obrigatórios ficam. Não pode ser desfeito." confirmLabel="Confirmo a anonimização" /></div>}
    </section>)}</div>}
  </div>;
}
