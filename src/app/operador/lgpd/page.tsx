import { Download, ShieldCheck } from "lucide-react";
import { createLgpdRequest, resolveLgpdRequest } from "@/app/actions/operator-tools";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { formatCpf, formatDateTime } from "@/lib/ui/labels";

const KINDS: Record<string, string> = { acesso: "Acesso aos dados", correcao: "Correção", exclusao: "Exclusão", portabilidade: "Portabilidade", revogacao: "Revogação do consentimento", outro: "Outro" };

/** Data subject requests (LGPD art. 18): register, export the customer's data and record the answer. */
export default async function LgpdPage({ searchParams }: { searchParams: Promise<{ cpf?: string; filtro?: string; registrado?: string; resolvido?: string; erro?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const cpf = (params.cpf ?? "").replace(/\D/g, "");
  const filter = params.filtro === "todos" ? "todos" : "abertos";
  let query = client.from("lgpd_requests").select("id, cpf, kind, channel, note, status, resolution, created_at, resolved_at").order("created_at", { ascending: false }).limit(200);
  if (filter === "abertos") query = query.eq("status", "open");
  const { data } = await query;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Privacidade</p><h1>Pedidos do titular (LGPD)</h1><p>Registre pedidos de acesso, correção, exclusão ou portabilidade, exporte os dados do CPF e anote a resposta. O prazo de resposta da LGPD é de até 15 dias.</p></div></div>
    {params.registrado && <div className="info-banner" role="status">Pedido registrado.</div>}
    {params.resolvido && <div className="info-banner" role="status">Pedido encerrado.</div>}
    {params.erro && <ErrorNote>Confira o CPF e o tipo de pedido.</ErrorNote>}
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
          <button className="button-secondary" type="submit"><Download size={14} /> Baixar dados (JSON)</button>
        </form>
        <p className="status-explainer">Exclusão: dados de contratos e pagamentos precisam ser guardados pelo prazo legal (ex.: 5 anos do Código Civil e obrigações fiscais). Nesses casos, registre o pedido e responda informando a base legal da retenção.</p>
      </section>
    </div>
    <FilterChips active={filter} items={[{ key: "abertos", label: "Em aberto", href: "/operador/lgpd" }, { key: "todos", label: "Todos", href: "/operador/lgpd?filtro=todos" }]} />
    {(data ?? []).length === 0 ? <p className="empty-state">Nenhum pedido neste filtro.</p> : <div className="grid gap-3">{(data ?? []).map((row) => <section key={row.id} className="detail-card">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h2>{KINDS[row.kind] ?? row.kind} · CPF {formatCpf(row.cpf)}</h2><p className="mt-1 text-[11px] text-muted">{formatDateTime(row.created_at)}{row.channel ? ` · ${row.channel}` : ""}</p></div>
        <span className={`status-pill ${row.status === "open" ? "status-pending" : row.status === "done" ? "status-approved" : "status-rejected"}`}>{row.status === "open" ? "Em aberto" : row.status === "done" ? "Atendido" : "Negado"}</span></div>
      {row.note && <p className="decision-reason mt-2">{row.note}</p>}
      {row.resolution && <p className="status-explainer">Resposta: {row.resolution}</p>}
      {row.status === "open" && <form action={resolveLgpdRequest} className="decision-form mt-2">
        <input type="hidden" name="id" value={row.id} />
        <div className="form-field"><label htmlFor={`res-${row.id}`}>Resposta dada ao titular</label><textarea id={`res-${row.id}`} name="resolution" rows={2} maxLength={2000} /></div>
        <div className="inline-actions"><button className="button-primary" type="submit" name="status" value="done">Marcar como atendido</button><button className="button-secondary" type="submit" name="status" value="denied">Negado (com base legal)</button></div>
      </form>}
    </section>)}</div>}
  </div>;
}
