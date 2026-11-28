import Link from "next/link";
import { Search, UserPlus } from "lucide-react";
import { CountUp } from "@/components/operator/count-up";
import { CsvButton } from "@/components/operator/csv-button";
import { ActionMenu } from "@/components/action-menu";
import { FinancialForm } from "@/components/billing/financial-form";
import { reassignFieldSeller, reverseCommissionMark } from "@/app/actions/financial-management";
import { decideFieldCommissionCancellation, payFieldCommissions, saveFieldAgent } from "@/app/actions/field";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { ModalAction } from "@/components/modal-action";
import { PendingSubmit } from "@/components/pending-submit";
import { setFieldGoal } from "@/app/actions/growth";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import "./rua.css";

const MESSAGES: Record<string, string> = {
  meta: "Não foi possível salvar a meta. Confira os números (0 a 100.000) e se o vendedor é da equipe.",
  dados: "Confira nome, e-mail, comissão (até 30%) e coordenador.",
  configuracao: "Convites não estão disponíveis no momento.",
  mfa: "Ative a verificação em duas etapas em Minha conta antes de convidar outra pessoa.",
  envio: "Não foi possível enviar o convite por e-mail. Tente novamente.",
  convite: "Não foi possível adicionar esta pessoa.",
  "outro-painel": "Este e-mail já é de um operador ou de uma loja. Use outro e-mail.",
  equipe: "Não dá para trocar entre coordenador e vendedor quem já tem equipe ou coordenador. Cadastre com outro e-mail.",
  transferencia: "A equipe desta pessoa mudou. Atualize a página; para mudar o coordenador, use Transferir vendedor e informe o motivo.",
  salvar: "Não foi possível salvar. Confira os campos e tente de novo.",
  confirmar: "Marque a confirmação do pagamento.",
  pagar: "O valor disponível mudou. Atualize a página e confira o total registrado no banco antes de confirmar.",
};

type Agent = { id: string; name: string; kind: "coordinator" | "seller"; coordinator_id: string | null; phone: string | null; active: boolean; rate_bps: number; override_bps: number; seller_rate_bps: number; forms_month: number; sales_month: number; sales_month_cents: number; pending_cents: number; payable_cents?: number; next_payable_at?: string | null; late_customers: number };
const recoveryLabels: Record<string,string> = { review: "Em revisão", retain: "Comissão mantida", recovery_due: "Devolução pendente", recovered: "Devolução confirmada" };
const pct = (bps: number) => (bps / 100).toLocaleString("pt-BR");

/** Street team: coordinators and their sellers, month numbers and commissions. Admin edits, finance pays. */
export default async function FieldTeamPage({ searchParams }: { searchParams: Promise<{ erro?: string; salvo?: string; pago?: string; meta?: string; pagina?: string; q?: string; revisao?: string }> }) {
  const { client, membership } = await requireOperator();
  const role = membership.operator_role;
  const canAdmin = operatorCan(role, "admin"), canPay = operatorCan(role, "finance");
  const monthKey = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).format(new Date());
  const [{ data, error }, params, { data: goalRows }] = await Promise.all([client.rpc("operator_field_summary"), searchParams,
    client.from("field_monthly_goals").select("seller_id, visits, opportunities, conversions").eq("month", `${monthKey}-01`)]);
  // Monthly goals of each seller (empty until migration 173 lets operators read them).
  const goals = new Map(((goalRows ?? []) as { seller_id: string; visits: number; opportunities: number; conversions: number }[]).map((row) => [row.seller_id, row]));
  const agents = (data ?? []) as Agent[];
  const coordinators = agents.filter((agent) => agent.kind === "coordinator");
  const page = Math.max(1, Math.min(10000, Number.parseInt(params.pagina ?? "1", 10) || 1));
  const review = params.revisao === "1";
  const paidQuery = client.from("field_commissions").select("id, agent_id, sale_id, kind, amount_cents, paid_at, paid_method, recovery_status")
    .eq("status", "paid").order("paid_at", { ascending: false }).order("id").range((page - 1) * 100, page * 100);
  const { data: paidCommissions, error: commissionsError } = canPay
    ? await (review ? paidQuery.not("recovery_status", "is", null) : paidQuery) : { data: null, error: null };
  const paidHref = (next: number) => `/operador/rua?pagina=${next}${review ? "&revisao=1" : ""}#rt-paid`;
  const agentName = new Map(agents.map((agent) => [agent.id, agent.name]));
  const totals = agents.reduce((sum, agent) => ({ forms: sum.forms + Number(agent.forms_month), sales: sum.sales + Number(agent.sales_month), cents: sum.cents + Number(agent.sales_month_cents), pending: sum.pending + Number(agent.pending_cents) }), { forms: 0, sales: 0, cents: 0, pending: 0 });

  const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((word: string) => word[0]).join("").toUpperCase();
  const normalized = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const matches = (agent: Agent) => !search || normalized(agent.name).includes(normalized(search));
  const topSales = Math.max(1, ...agents.map((agent) => Number(agent.sales_month_cents)));
  const orphans = agents.filter((agent) => agent.kind !== "coordinator" && !coordinators.some((item) => item.id === agent.coordinator_id));
  const csvMoney = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

  const card = (agent: Agent) => <li key={agent.id} className={`rt-member${agent.active ? "" : " is-off"}${agent.kind === "coordinator" ? " is-lead" : ""}`}>
    <span className="rt-avatar" aria-hidden="true">{initials(agent.name)}</span>
    <div className="rt-main">
      <strong>{agent.name}{agent.kind === "coordinator" ? " · Coordenador" : ""}{agent.active ? "" : " (inativo)"}</strong>
      <div className="rt-bar" role="img" aria-label={`Vendido no mês: ${formatCents(Number(agent.sales_month_cents))}`}><i className="om-grow" style={{ width: `${Math.round(Number(agent.sales_month_cents) / topSales * 100)}%` }} /></div>
      <small>{agent.forms_month} ficha(s) · {agent.sales_month} venda(s) · {formatCents(Number(agent.sales_month_cents))} · comissão {pct(agent.rate_bps)}%{agent.kind === "coordinator" ? ` + ${pct(agent.override_bps)}% da equipe · vendedores que ele adicionar: ${pct(agent.seller_rate_bps)}%` : ""}</small>
      <small>{Number(agent.pending_cents) > 0 ? <>Em aberto <b>{formatCents(Number(agent.pending_cents))}</b> · disponível <b>{formatCents(Number(agent.payable_cents ?? 0))}</b></> : "Nenhuma comissão em aberto"}{Number(agent.late_customers) > 0 ? <span className="rt-late"> · {agent.late_customers} cliente(s) em atraso</span> : ""}{agent.phone ? ` · ${agent.phone}` : ""}</small>
      {agent.next_payable_at && <small>Próxima liberação em {formatDateTime(agent.next_payable_at)}</small>}
    </div>
    {agent.kind === "seller" && (() => { const goal = goals.get(agent.id); return goal
      ? <small className="rt-goal">Meta do mês: {agent.sales_month} de {goal.conversions} venda(s) · {goal.visits} visitas · {goal.opportunities} oportunidades<span className="rt-goal-bar"><i className="om-grow" style={{ width: `${Math.min(100, goal.conversions ? Math.round(Number(agent.sales_month) / goal.conversions * 100) : 0)}%` }} /></span></small>
      : <small className="rt-goal">Sem meta neste mês.</small>; })()}
    <div className="rt-acts">
      {canAdmin && agent.kind === "seller" && agent.coordinator_id && <ModalAction label={goals.has(agent.id) ? "Editar meta" : "Definir meta"} title={`Meta do mês · ${agent.name}`} triggerClassName="ob-chip">
        <form action={setFieldGoal} className="decision-form"><input type="hidden" name="team_id" value={agent.coordinator_id} /><input type="hidden" name="seller_id" value={agent.id} /><input type="hidden" name="month" value={monthKey} />
          <label>Vendas (conversões)<input name="conversions" type="number" min={0} max={100000} required defaultValue={goals.get(agent.id)?.conversions ?? 0} /></label>
          <label>Oportunidades<input name="opportunities" type="number" min={0} max={100000} required defaultValue={goals.get(agent.id)?.opportunities ?? 0} /></label>
          <label>Visitas<input name="visits" type="number" min={0} max={100000} required defaultValue={goals.get(agent.id)?.visits ?? 0} /></label>
          <button className="ob-btn is-dark" type="submit">Salvar meta</button></form>
      </ModalAction>}
      {canPay && Number(agent.payable_cents) > 0 && <form action={payFieldCommissions} className="rt-pay">
        <input type="hidden" name="agent_id" value={agent.id} />
        <input type="hidden" name="total_cents" value={agent.payable_cents} />
        <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" required /> Já paguei {formatCents(Number(agent.payable_cents))} a {agent.name}</label>
        <label>Referência do comprovante<input name="payment_reference" required minLength={3} maxLength={130} /></label>
        <PendingSubmit className="ob-btn is-dark">Registrar pagamento externo</PendingSubmit>
      </form>}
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
  </li>;

  const podium = [...agents].filter((agent) => agent.active).sort((a, b) => Number(b.sales_month_cents) - Number(a.sales_month_cents)).slice(0, 3);
  const hasPodium = podium.length > 0 && Number(podium[0].sales_month_cents) > 0;
  const teamOf = (coordinator: Agent) => [coordinator, ...agents.filter((agent) => agent.coordinator_id === coordinator.id)];
  const shown = coordinators.map((coordinator) => ({ coordinator, members: teamOf(coordinator).filter(matches) })).filter((team) => team.members.length > 0);
  const shownOrphans = orphans.filter(matches);

  return <div className="page-content ob-page rt-page">
    <header className="ob-hello">
      <div><p>Coordenadores e vendedores que levam clientes às lojas parceiras. Eles entram em {process.env.STORE_HOST ?? "crediario.sejacredmais.com"}/rua, preenchem a ficha com o cliente e acompanham vendas, comissões e atrasos.</p><h1>Equipe de rua</h1></div>
      <div className="ob-acts">
        {canAdmin && <Link className="ob-btn" href="/operador/configuracoes/comissoes-rua">Configurar comissões</Link>}
        <CsvButton filename="equipe-de-rua-mes.csv" label="Exportar o mês" rows={[["Pessoa", "Função", "Situação", "Fichas", "Vendas", "Vendido (R$)", "A pagar (R$)", "Clientes em atraso"], ...agents.map((agent) => [agent.name, agent.kind === "coordinator" ? "Coordenador" : "Vendedor", agent.active ? "Ativo" : "Inativo", String(agent.forms_month), String(agent.sales_month), csvMoney(Number(agent.sales_month_cents)), csvMoney(Number(agent.pending_cents)), String(agent.late_customers)])]} />
        {canAdmin && <a className="ob-btn is-dark" href="#rt-novo"><UserPlus size={15} aria-hidden="true" /> Adicionar pessoa</a>}
      </div>
    </header>
    {params.salvo && <div className="info-banner" role="status">Equipe atualizada. Quem ainda não tinha conta recebe um e-mail para criar a senha.</div>}
    {params.pago && <div className="info-banner" role="status">Comissões marcadas como pagas.</div>}
    {params.meta && <div className="info-banner" role="status">Meta do mês salva.</div>}
    {params.erro && <div className="form-error" role="alert">{MESSAGES[params.erro] ?? "Não foi possível concluir. Confira os dados e tente de novo; se continuar, atualize a página."}</div>}
    {error && <ErrorNote retry>Não foi possível carregar a equipe de rua.</ErrorNote>}

    <section className="ob-card" aria-labelledby="rt-teams">
      <div className="ob-head"><div><h2 id="rt-teams">Equipes</h2><p>A comissão é calculada sobre o valor de cada venda feita. Venda cancelada cancela a comissão ainda não paga. A barra compara cada pessoa com quem mais vendeu no mês.</p></div><span className="ob-chip">{agents.length}</span></div>
      <form method="get" className="ob-search" role="search"><Search size={16} aria-hidden="true" /><label className="screen-reader-only" htmlFor="rt-q">Buscar pessoa</label><input id="rt-q" name="q" type="search" defaultValue={search} maxLength={100} placeholder="Buscar pessoa da equipe" /><button className="ob-chip is-on" type="submit">Buscar</button>{search && <Link className="ob-chip" href="/operador/rua">Limpar</Link>}</form>
      {agents.length === 0 ? <div className="ob-ghost">Nenhuma equipe ainda. {canAdmin ? "Comece cadastrando um coordenador no formulário abaixo." : "Um administrador cadastra o primeiro coordenador."}</div>
        : shown.length === 0 && shownOrphans.length === 0 ? <div className="ob-ghost">Ninguém da equipe corresponde à busca.</div>
        : <div className="rt-teams om-stagger">
          {shown.map(({ coordinator, members }) => <div key={coordinator.id} className="rt-team"><ul className="rt-list">{members.map(card)}</ul></div>)}
          {/* Sellers whose coordinator is missing still count in the totals, so they must be listed too. */}
          {shownOrphans.length > 0 && <div className="rt-team"><h3 className="ranking-title">Sem coordenador</h3><ul className="rt-list">{shownOrphans.map(card)}</ul></div>}
        </div>}
    </section>

    {canAdmin ? <section className="ob-card" id="rt-novo" aria-labelledby="rt-new-title">
      <div className="ob-head"><div><h2 id="rt-new-title">Adicionar pessoa</h2><p>O e-mail não pode ser de operador nem de loja.</p></div></div>
      <form action={saveFieldAgent} className="rt-form">
        <div className="form-field"><label htmlFor="fa-kind">Função</label><select id="fa-kind" name="kind" defaultValue={coordinators.length ? "seller" : "coordinator"}><option value="coordinator">Coordenador</option><option value="seller">Vendedor</option></select></div>
        <div className="form-field"><label htmlFor="fa-coord">Coordenador (para vendedor)</label><select id="fa-coord" name="coordinator_id" defaultValue=""><option value="">—</option>{coordinators.map((coordinator) => <option key={coordinator.id} value={coordinator.id}>{coordinator.name}</option>)}</select></div>
        <div className="form-field"><label htmlFor="fa-name">Nome</label><input id="fa-name" name="full_name" required minLength={3} maxLength={120} /></div>
        <div className="form-field"><label htmlFor="fa-email">E-mail</label><input id="fa-email" name="email" type="email" required autoComplete="off" /></div>
        <div className="form-field"><label htmlFor="fa-phone">Celular</label><input id="fa-phone" name="phone" inputMode="tel" /></div>
        <div className="form-field"><label htmlFor="fa-rate">Comissão por venda (%)</label><input id="fa-rate" name="rate" inputMode="decimal" defaultValue="0" required /></div>
        <div className="form-field"><label htmlFor="fa-override">Comissão sobre a equipe (%, só coordenador)</label><input id="fa-override" name="override" inputMode="decimal" defaultValue="0" /></div>
        <div className="form-field"><label htmlFor="fa-seller-rate">Comissão dos vendedores que o coordenador adicionar (%)</label><input id="fa-seller-rate" name="seller_rate" inputMode="decimal" defaultValue="0" /></div>
        <button className="ob-btn is-dark" type="submit">Adicionar</button>
      </form>
      <p className="ob-quiet">O coordenador também adiciona e desativa vendedores da equipe dele em /rua, com a comissão definida aqui. A ficha que o vendedor envia vai para a loja escolhida. A venda conta para ele quando a loja abre o pedido do mesmo CPF em até 30 dias.</p>
    </section> : <p className="status-explainer">Só administradores cadastram ou alteram a equipe de rua{canPay ? "" : "; só o financeiro marca comissões como pagas"}.</p>}

    {canPay && <section className="ob-card" aria-labelledby="rt-paid">
      <div className="ob-head"><div><h2 id="rt-paid">Comissões marcadas como pagas</h2><p>O registro manual guarda um pagamento feito fora do painel. Até 100 por página. Estorne somente uma marcação incorreta: pagamento externo realizado exige acerto financeiro antes de qualquer correção.</p></div></div>
      <div className="ob-acts">
        <Link className="ob-btn" aria-current={!review ? "page" : undefined} href="/operador/rua#rt-paid">Todas as pagas</Link>
        <Link className="ob-btn" aria-current={review ? "page" : undefined} href="/operador/rua?revisao=1#rt-paid">Vendas canceladas</Link>
      </div>
      {commissionsError && <ErrorNote retry>Não foi possível carregar as comissões pagas.</ErrorNote>}
      {!commissionsError && !paidCommissions?.length && <div className="ob-ghost">Nenhuma comissão paga nesta página. Quando você marcar uma comissão como paga, ela aparece aqui.</div>}
      {!!paidCommissions?.length && <div className="overflow-x-auto"><table className="data-table min-w-[760px]"><thead><tr><th>Pessoa</th><th>Venda</th><th>Valor</th><th>Marcada em</th><th>Ações</th></tr></thead><tbody>{paidCommissions.slice(0, 100).map((commission) => <tr key={commission.id}>
        <td>{agentName.get(commission.agent_id) ?? "Pessoa da equipe"}<small>{commission.kind === "override" ? "Comissão de equipe" : "Comissão da venda"}</small></td>
        <td><code>{commission.sale_id}</code></td><td>{formatCents(Number(commission.amount_cents))}</td><td>{commission.paid_at ? formatDateTime(commission.paid_at) : "—"}</td>
        <td>{commission.recovery_status ? <>
          <small>{recoveryLabels[commission.recovery_status] ?? "Em revisão"}</small>
          {canAdmin && <FinancialForm action={decideFieldCommissionCancellation} hidden={{ id: commission.id }}
            label="Decidir tratamento" warning="O pagamento original fica no extrato. Confirme uma devolução depois de conferi-la no banco."
            confirmLabel="Confirmo o tratamento desta comissão">
            <label>Tratamento<select name="outcome" defaultValue={commission.recovery_status} required>
              {Object.entries(recoveryLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select></label>
          </FinancialForm>}
        </> : commission.paid_method === "manual" && commission.paid_at
          ? <ActionMenu><FinancialForm action={reverseCommissionMark} hidden={{ id: commission.id, paid_at: commission.paid_at }}
            label="Estornar marcação" warning="Use para corrigir um registro de pagamento feito por engano."
            confirmLabel="Confirmo que houve erro de marcação e não houve pagamento externo" /></ActionMenu>
          : <small>Origem bancária ou não comprovada: faça conciliação.</small>}</td>
      </tr>)}</tbody></table></div>}
      <nav className="ob-chips" aria-label="Páginas de comissões">{page > 1 && <Link className="ob-chip" href={paidHref(page - 1)}>Anterior</Link>}{(paidCommissions?.length ?? 0) > 100 && <Link className="ob-chip" href={paidHref(page + 1)}>Próxima</Link>}</nav>
    </section>}
    <details className="ob-card"><summary>Resumo e pódio do mês</summary>
    <div className="rt-top">
      <section className="ob-card rt-hero om-rise" aria-label="Resumo do mês">
        <div className="ob-head"><h2>Este mês</h2><span className="ob-chip"><span className="om-live" aria-hidden="true" /> {agents.filter((agent) => agent.active).length} ativo(s)</span></div>
        <span className="ob-big"><CountUp value={totals.cents} format="brl" /></span><span className="ob-label">vendido pela equipe</span>
        <dl className="rt-facts"><div><dt>Fichas</dt><dd>{totals.forms}</dd></div><div><dt>Vendas</dt><dd>{totals.sales}</dd></div><div className={totals.pending ? "is-hot" : undefined}><dt>Comissão a pagar</dt><dd>{formatCents(totals.pending)}</dd></div></dl>
      </section>
      <section className="ob-card" aria-labelledby="podium-title"><h2 id="podium-title">Pódio do mês</h2>
        {hasPodium ? <ol className="podium-steps">{[podium[1], podium[0], podium[2]].map((agent, index) => agent ? <li key={agent.id} className={`is-${index === 1 ? "first" : index === 0 ? "second" : "third"}`}>
          <span className="store-initials">{initials(agent.name)}</span>
          <strong>{agent.name}</strong><small>{formatCents(Number(agent.sales_month_cents))} · {agent.sales_month} venda(s)</small>
          <i aria-hidden="true">{index === 1 ? "1º" : index === 0 ? "2º" : "3º"}</i></li> : <li key={`empty-${index}`} className="is-empty" aria-hidden="true" />)}</ol>
          : <div className="ob-ghost">Ninguém vendeu ainda neste mês. O pódio aparece com a primeira venda.</div>}
      </section>
    </div>
    </details>
  </div>;
}
