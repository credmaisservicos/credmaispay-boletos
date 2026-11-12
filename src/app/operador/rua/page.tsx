import { ModalAction } from "@/components/modal-action";
import { UserPlus } from "lucide-react";
import { ActionMenu } from "@/components/action-menu";
import { FinancialForm } from "@/components/billing/financial-form";
import { reassignFieldSeller, reverseCommissionMark } from "@/app/actions/financial-management";
import { payFieldCommissions, saveFieldAgent } from "@/app/actions/field";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

const MESSAGES: Record<string, string> = {
  dados: "Confira nome, e-mail, comissão (até 30%) e coordenador.",
  configuracao: "Convites não estão disponíveis no momento.",
  envio: "Não foi possível enviar o convite por e-mail. Tente novamente.",
  convite: "Não foi possível adicionar esta pessoa.",
  "outro-painel": "Este e-mail já é de um operador ou de uma loja. Use outro e-mail.",
  equipe: "Não dá para trocar entre coordenador e vendedor quem já tem equipe ou coordenador. Cadastre com outro e-mail.",
  transferencia: "A equipe desta pessoa mudou. Atualize a página; para mudar o coordenador, use Transferir vendedor e informe o motivo.",
  salvar: "Não foi possível salvar. Confira os campos e tente de novo.",
  confirmar: "Marque a confirmação do pagamento.",
  pagar: "Não foi possível marcar as comissões como pagas.",
};

type Agent = { id: string; name: string; kind: "coordinator" | "seller"; coordinator_id: string | null; phone: string | null; active: boolean; rate_bps: number; override_bps: number; seller_rate_bps: number; forms_month: number; sales_month: number; sales_month_cents: number; pending_cents: number; late_customers: number };
const pct = (bps: number) => (bps / 100).toLocaleString("pt-BR");

/** Street team: coordinators and their sellers, month numbers and commissions. Admin edits, finance pays. */
export default async function FieldTeamPage({ searchParams }: { searchParams: Promise<{ erro?: string; salvo?: string; pago?: string; pagina?: string }> }) {
  const { client, membership } = await requireOperator();
  const role = membership.operator_role ?? "admin";
  const canAdmin = operatorCan(role, "admin"), canPay = operatorCan(role, "finance");
  const [{ data, error }, params] = await Promise.all([client.rpc("operator_field_summary"), searchParams]);
  const agents = (data ?? []) as Agent[];
  const coordinators = agents.filter((agent) => agent.kind === "coordinator");
  const page = Math.max(1, Math.min(10000, Number.parseInt(params.pagina ?? "1", 10) || 1));
  const { data: paidCommissions, error: commissionsError } = canPay
    ? await client.from("field_commissions").select("id, agent_id, sale_id, kind, amount_cents, paid_at, paid_method").eq("status", "paid").order("paid_at", { ascending: false }).order("id").range((page - 1) * 100, page * 100)
    : { data: null, error: null };
  const agentName = new Map(agents.map((agent) => [agent.id, agent.name]));
  const totals = agents.reduce((sum, agent) => ({ forms: sum.forms + Number(agent.forms_month), sales: sum.sales + Number(agent.sales_month), cents: sum.cents + Number(agent.sales_month_cents), pending: sum.pending + Number(agent.pending_cents) }), { forms: 0, sales: 0, cents: 0, pending: 0 });

  const row = (agent: Agent) => <li key={agent.id} className={`action-item ${agent.active ? "is-approved" : "is-expired"}`}>
    <div className="min-w-0"><strong>{agent.name}{agent.kind === "coordinator" ? " · Coordenador" : ""}{agent.active ? "" : " (inativo)"}</strong>
      <small>Este mês: {agent.forms_month} ficha(s) · {agent.sales_month} venda(s) · {formatCents(Number(agent.sales_month_cents))} · comissão {pct(agent.rate_bps)}%{agent.kind === "coordinator" ? ` + ${pct(agent.override_bps)}% da equipe · vendedores que ele adicionar: ${pct(agent.seller_rate_bps)}%` : ""}</small>
      <small>A pagar: <strong>{formatCents(Number(agent.pending_cents))}</strong>{Number(agent.late_customers) > 0 ? ` · ${agent.late_customers} cliente(s) em atraso` : ""}{agent.phone ? ` · ${agent.phone}` : ""}</small>
      {canAdmin && <ActionMenu>
        {agent.kind === "seller" && agent.coordinator_id && <FinancialForm action={reassignFieldSeller} hidden={{ id: agent.id, previous_coordinator: agent.coordinator_id }} label="Transferir vendedor" warning="Muda o coordenador para as próximas vendas. As comissões já geradas mantêm seu responsável e taxa. A comissão atual do vendedor é preservada." confirmLabel="Confirmo a transferência deste vendedor">
          <label>Novo coordenador<select name="coordinator_id" required defaultValue=""><option value="">Selecione</option>{coordinators.filter((coordinator) => coordinator.active && coordinator.id !== agent.coordinator_id).map((coordinator) => <option key={coordinator.id} value={coordinator.id}>{coordinator.name}</option>)}</select></label>
        </FinancialForm>}
        <ModalAction label="Alterar cadastro" title="Alterar cadastro">
        <form action={saveFieldAgent} className="inline-actions mt-1 flex-wrap">
          <input type="hidden" name="user_id" value={agent.id} /><input type="hidden" name="kind" value={agent.kind} /><input type="hidden" name="coordinator_id" value={agent.coordinator_id ?? ""} />
          <input name="full_name" defaultValue={agent.name} required aria-label="Nome" />
          <input name="phone" defaultValue={agent.phone ?? ""} aria-label="Celular" placeholder="Celular" />
          <input name="rate" defaultValue={pct(agent.rate_bps)} aria-label="Comissão (%)" className="w-20" />
          {agent.kind === "coordinator" && <input name="override" defaultValue={pct(agent.override_bps)} aria-label="Comissão sobre a equipe (%)" className="w-20" />}
          {agent.kind === "coordinator" && <input name="seller_rate" defaultValue={pct(agent.seller_rate_bps)} aria-label="Comissão dos vendedores que ele adicionar (%)" className="w-20" />}
          <select name="active" defaultValue={String(agent.active)} aria-label="Situação"><option value="true">Ativo</option><option value="false">Desativado</option></select>
          <button className="button-secondary" type="submit">Salvar</button>
        </form></ModalAction></ActionMenu>}
    </div>
    {canPay && Number(agent.pending_cents) > 0 && <form action={payFieldCommissions} className="inline-actions shrink-0">
      <input type="hidden" name="agent_id" value={agent.id} />
      <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" required /> Paguei {formatCents(Number(agent.pending_cents))}</label>
      <button className="button-secondary" type="submit">Marcar como pago</button>
    </form>}
  </li>;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Captação</p><h1>Equipe de rua</h1><p>Coordenadores e vendedores que levam clientes às lojas parceiras. Eles entram em {process.env.STORE_HOST ?? "crediario.sejacredmais.com"}/rua, preenchem a ficha com o cliente e acompanham vendas, comissões e atrasos.</p></div></div>
    {params.salvo && <div className="info-banner" role="status">Equipe atualizada. Quem ainda não tinha conta recebe um e-mail para criar a senha.</div>}
    {params.pago && <div className="info-banner" role="status">Comissões marcadas como pagas.</div>}
    {params.erro && <div className="form-error mb-4" role="alert">{MESSAGES[params.erro] ?? "Não foi possível concluir. Confira os dados e tente de novo; se continuar, atualize a página."}</div>}
    {error && <ErrorNote retry>Não foi possível carregar a equipe de rua.</ErrorNote>}
    <div className="podium-band">
      <section className="panel podium" aria-labelledby="podium-title"><h2 id="podium-title">Pódio do mês</h2>
        {(() => { const top = [...agents].filter((agent) => agent.active).sort((a, b) => Number(b.sales_month_cents) - Number(a.sales_month_cents)).slice(0, 3); return top.length === 0 || Number(top[0].sales_month_cents) === 0 ? <p className="board-empty">Ninguém vendeu ainda neste mês. O pódio aparece com a primeira venda.</p> : <ol className="podium-steps">{[top[1], top[0], top[2]].map((agent, index) => agent ? <li key={agent.id} className={`is-${index === 1 ? "first" : index === 0 ? "second" : "third"}`}>
          <span className="store-initials">{agent.name.split(/\s+/).filter(Boolean).slice(0, 2).map((word: string) => word[0]).join("").toUpperCase()}</span>
          <strong>{agent.name}</strong><small>{formatCents(Number(agent.sales_month_cents))} · {agent.sales_month} venda(s)</small>
          <i aria-hidden="true">{index === 1 ? "1º" : index === 0 ? "2º" : "3º"}</i></li> : <li key={`empty-${index}`} className="is-empty" aria-hidden="true" />)}</ol>; })()}
      </section>
      <dl className="money-hero-facts field-facts"><div><dt>Fichas no mês</dt><dd>{totals.forms}</dd></div><div><dt>Vendas no mês</dt><dd>{totals.sales}</dd></div><div><dt>Valor vendido</dt><dd>{formatCents(totals.cents)}</dd></div><div className={totals.pending ? "is-hot" : undefined}><dt>Comissão a pagar</dt><dd>{formatCents(totals.pending)}</dd></div></dl>
    </div>

    <div className="detail-main">
      <section className="panel">
        <div className="panel-header"><div><h2>Equipes</h2><p>A comissão é calculada sobre o valor de cada venda feita. Venda cancelada cancela a comissão ainda não paga.</p></div><span className="count-pill">{agents.length}</span></div>
        {agents.length === 0 && <p className="empty-state">Nenhuma equipe ainda. Comece cadastrando um coordenador ao lado.</p>}
        {coordinators.map((coordinator) => <div key={coordinator.id} className="mb-3">
          <ul className="action-list">{row(coordinator)}{agents.filter((agent) => agent.coordinator_id === coordinator.id).map(row)}</ul>
        </div>)}
        {/* Sellers whose coordinator is missing still count in the totals, so they must be listed too. */}
        {agents.some((agent) => agent.kind !== "coordinator" && !coordinators.some((item) => item.id === agent.coordinator_id)) && <div className="mb-3">
          <h3 className="ranking-title">Sem coordenador</h3>
          <ul className="action-list">{agents.filter((agent) => agent.kind !== "coordinator" && !coordinators.some((item) => item.id === agent.coordinator_id)).map(row)}</ul>
        </div>}
      </section>

      {canAdmin ? <section className="detail-card">
        <div className="form-panel-heading"><span className="form-step"><UserPlus size={15} /></span><div><h2>Adicionar pessoa</h2><p>O e-mail não pode ser de operador nem de loja.</p></div></div>
        <form action={saveFieldAgent} className="decision-form">
          <div className="form-field"><label htmlFor="fa-kind">Função</label><select id="fa-kind" name="kind" defaultValue={coordinators.length ? "seller" : "coordinator"}><option value="coordinator">Coordenador</option><option value="seller">Vendedor</option></select></div>
          <div className="form-field"><label htmlFor="fa-coord">Coordenador (para vendedor)</label><select id="fa-coord" name="coordinator_id" defaultValue=""><option value="">—</option>{coordinators.map((coordinator) => <option key={coordinator.id} value={coordinator.id}>{coordinator.name}</option>)}</select></div>
          <div className="form-field"><label htmlFor="fa-name">Nome</label><input id="fa-name" name="full_name" required minLength={3} maxLength={120} /></div>
          <div className="form-field"><label htmlFor="fa-email">E-mail</label><input id="fa-email" name="email" type="email" required autoComplete="off" /></div>
          <div className="form-field"><label htmlFor="fa-phone">Celular</label><input id="fa-phone" name="phone" inputMode="tel" /></div>
          <div className="form-field"><label htmlFor="fa-rate">Comissão por venda (%)</label><input id="fa-rate" name="rate" inputMode="decimal" defaultValue="0" required /></div>
          <div className="form-field"><label htmlFor="fa-override">Comissão sobre a equipe (%, só coordenador)</label><input id="fa-override" name="override" inputMode="decimal" defaultValue="0" /></div>
          <div className="form-field"><label htmlFor="fa-seller-rate">Comissão dos vendedores que o coordenador adicionar (%)</label><input id="fa-seller-rate" name="seller_rate" inputMode="decimal" defaultValue="0" /></div>
          <button className="button-primary" type="submit">Adicionar</button>
        </form>
        <p className="status-explainer">O coordenador também adiciona e desativa vendedores da equipe dele em /rua, com a comissão definida aqui. A ficha que o vendedor envia vai para a loja escolhida. A venda conta para ele quando a loja abre o pedido do mesmo CPF em até 30 dias.</p>
      </section> : <p className="status-explainer">Só administradores cadastram ou alteram a equipe de rua{canPay ? "" : "; só o financeiro marca comissões como pagas"}.</p>}
    </div>
    {canPay && <section className="panel mt-4">
      <div className="panel-header"><div><h2>Comissões marcadas como pagas</h2><p>Até 100 por página. Estorne somente uma marcação incorreta: pagamento externo realizado exige acerto financeiro antes de qualquer correção.</p></div></div>
      {commissionsError && <ErrorNote retry>Não foi possível carregar as comissões pagas.</ErrorNote>}
      {!commissionsError && !paidCommissions?.length && <p className="empty-state">Nenhuma comissão paga nesta página.</p>}
      {!!paidCommissions?.length && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[760px]"><thead><tr><th>Pessoa</th><th>Venda</th><th>Valor</th><th>Marcada em</th><th>Ações</th></tr></thead><tbody>{paidCommissions.slice(0, 100).map((commission) => <tr key={commission.id}>
        <td>{agentName.get(commission.agent_id) ?? "Pessoa da equipe"}<small>{commission.kind === "override" ? "Comissão de equipe" : "Comissão da venda"}</small></td>
        <td><code>{commission.sale_id}</code></td><td>{formatCents(Number(commission.amount_cents))}</td><td>{commission.paid_at ? formatDateTime(commission.paid_at) : "—"}</td>
        <td>{commission.paid_method === "manual" && commission.paid_at ? <ActionMenu><FinancialForm action={reverseCommissionMark} hidden={{ id: commission.id, paid_at: commission.paid_at }} label="Estornar marcação" warning="Desfaz somente o registro manual de pagamento. A comissão volta a pagar; se a venda foi cancelada, a comissão fica cancelada. Não devolve dinheiro transferido." confirmLabel="Confirmo que houve erro de marcação e não houve pagamento externo" /></ActionMenu> : <small>Origem bancária ou não comprovada: faça conciliação.</small>}</td>
      </tr>)}</tbody></table></div>}
      <nav className="inline-actions p-3" aria-label="Páginas de comissões">{page > 1 && <a className="button-secondary" href={`/operador/rua?pagina=${page - 1}`}>Anterior</a>}{(paidCommissions?.length ?? 0) > 100 && <a className="button-secondary" href={`/operador/rua?pagina=${page + 1}`}>Próxima</a>}</nav>
    </section>}
  </div>;
}
