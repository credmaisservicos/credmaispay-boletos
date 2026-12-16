import Link from "next/link";
import { Search, UserPlus } from "lucide-react";
import { AdminCsvButton } from "@/components/operator/admin-csv-button";
import { AdminAlert, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { reassignFieldSeller, reverseCommissionMark } from "@/app/actions/financial-management";
import { decideFieldCommissionCancellation, payFieldCommissions, saveFieldAgent } from "@/app/actions/field";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { PendingSubmit } from "@/components/pending-submit";
import { FieldFinancialAction } from "./field-financial-action";
import { setFieldGoal } from "@/app/actions/growth";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import "./operator-field-team.css";

function FieldDisclosure({ label, title, children }: { label: string; title: string; children: React.ReactNode }) {
  return <details className="oft-disclosure"><summary>{label}</summary><div><h3>{title}</h3>{children}</div></details>;
}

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
      <div className="rt-bar" role="img" aria-label={`Vendido no mês: ${formatCents(Number(agent.sales_month_cents))}`}><i className="oft-progress-fill" style={{ width: `${Math.round(Number(agent.sales_month_cents) / topSales * 100)}%` }} /></div>
      <small>{agent.forms_month} ficha(s) · {agent.sales_month} venda(s) · {formatCents(Number(agent.sales_month_cents))} · comissão {pct(agent.rate_bps)}%{agent.kind === "coordinator" ? ` + ${pct(agent.override_bps)}% da equipe · vendedores que ele adicionar: ${pct(agent.seller_rate_bps)}%` : ""}</small>
      <small>{Number(agent.pending_cents) > 0 ? <>Em aberto <b>{formatCents(Number(agent.pending_cents))}</b> · disponível <b>{formatCents(Number(agent.payable_cents ?? 0))}</b></> : "Nenhuma comissão em aberto"}{Number(agent.late_customers) > 0 ? <span className="rt-late"> · {agent.late_customers} cliente(s) em atraso</span> : ""}{agent.phone ? ` · ${agent.phone}` : ""}</small>
      {agent.next_payable_at && <small>Próxima liberação em {formatDateTime(agent.next_payable_at)}</small>}
    </div>
    {agent.kind === "seller" && (() => { const goal = goals.get(agent.id); return goal
      ? <small className="rt-goal">Meta do mês: {agent.sales_month} de {goal.conversions} venda(s) · {goal.visits} visitas · {goal.opportunities} oportunidades<span className="rt-goal-bar"><i className="oft-progress-fill" style={{ width: `${Math.min(100, goal.conversions ? Math.round(Number(agent.sales_month) / goal.conversions * 100) : 0)}%` }} /></span></small>
      : <small className="rt-goal">Sem meta neste mês.</small>; })()}
    <div className="rt-acts">
      {canAdmin && agent.kind === "seller" && agent.coordinator_id && <FieldDisclosure label={goals.has(agent.id) ? "Editar meta" : "Definir meta"} title={`Meta do mês · ${agent.name}`}>
        <form action={setFieldGoal} className="oft-form"><input type="hidden" name="team_id" value={agent.coordinator_id} /><input type="hidden" name="seller_id" value={agent.id} /><input type="hidden" name="month" value={monthKey} />
          <label>Vendas (conversões)<input name="conversions" type="number" min={0} max={100000} required defaultValue={goals.get(agent.id)?.conversions ?? 0} /></label>
          <label>Oportunidades<input name="opportunities" type="number" min={0} max={100000} required defaultValue={goals.get(agent.id)?.opportunities ?? 0} /></label>
          <label>Visitas<input name="visits" type="number" min={0} max={100000} required defaultValue={goals.get(agent.id)?.visits ?? 0} /></label>
          <button className="a2-button is-primary" type="submit">Salvar meta</button></form>
      </FieldDisclosure>}
      {canPay && Number(agent.payable_cents) > 0 && <form action={payFieldCommissions} className="rt-pay">
        <input type="hidden" name="agent_id" value={agent.id} />
        <input type="hidden" name="total_cents" value={agent.payable_cents} />
        <label className="oft-confirm"><input type="checkbox" name="confirm" value="yes" required /> Já paguei {formatCents(Number(agent.payable_cents))} a {agent.name}</label>
        <label>Referência do comprovante<input name="payment_reference" required minLength={3} maxLength={130} /></label>
        <PendingSubmit className="a2-button is-primary">Registrar pagamento externo</PendingSubmit>
      </form>}
      {canAdmin && <details className="oft-menu"><summary>Ações da equipe</summary>
        {agent.kind === "seller" && agent.coordinator_id && <FieldFinancialAction action={reassignFieldSeller} hidden={{ id: agent.id, previous_coordinator: agent.coordinator_id }} label="Transferir vendedor" warning="Muda o coordenador nas próximas vendas; comissões já geradas mantêm seus valores e responsáveis." confirmLabel="Confirmo a transferência">
          <label>Novo coordenador<select name="coordinator_id" required defaultValue=""><option value="">Selecione</option>{coordinators.filter((coordinator) => coordinator.active && coordinator.id !== agent.coordinator_id).map((coordinator) => <option key={coordinator.id} value={coordinator.id}>{coordinator.name}</option>)}</select></label>
        </FieldFinancialAction>}
        <FieldDisclosure label="Alterar cadastro" title={`Cadastro · ${agent.name}`}>
        <form action={saveFieldAgent} className="oft-form">
          <input type="hidden" name="user_id" value={agent.id} /><input type="hidden" name="kind" value={agent.kind} /><input type="hidden" name="coordinator_id" value={agent.coordinator_id ?? ""} />
          <input name="full_name" defaultValue={agent.name} required aria-label="Nome" />
          <input name="phone" defaultValue={agent.phone ?? ""} aria-label="Celular" placeholder="Celular" />
          <input name="rate" defaultValue={pct(agent.rate_bps)} aria-label="Comissão (%)" className="w-20" />
          {agent.kind === "coordinator" && <input name="override" defaultValue={pct(agent.override_bps)} aria-label="Comissão sobre a equipe (%)" className="w-20" />}
          {agent.kind === "coordinator" && <input name="seller_rate" defaultValue={pct(agent.seller_rate_bps)} aria-label="Comissão dos vendedores que ele adicionar (%)" className="w-20" />}
          <select name="active" defaultValue={String(agent.active)} aria-label="Situação"><option value="true">Ativo</option><option value="false">Desativado</option></select>
          <button className="a2-button is-primary" type="submit">Salvar cadastro</button>
        </form></FieldDisclosure></details>}
    </div>
  </li>;

  const podium = [...agents].filter((agent) => agent.active).sort((a, b) => Number(b.sales_month_cents) - Number(a.sales_month_cents)).slice(0, 3);
  const hasPodium = podium.length > 0 && Number(podium[0].sales_month_cents) > 0;
  const teamOf = (coordinator: Agent) => [coordinator, ...agents.filter((agent) => agent.coordinator_id === coordinator.id)];
  const shown = coordinators.map((coordinator) => ({ coordinator, members: teamOf(coordinator).filter(matches) })).filter((team) => team.members.length > 0);
  const shownOrphans = orphans.filter(matches);

  return <AdminScreen><div className="oft-page">
    <AdminHeading
      eyebrow="Equipe externa"
      title="Equipe de rua"
      description={`Coordenadores e vendedores que cadastram clientes, acompanham vendas e recebem comissões via ${process.env.STORE_HOST ?? "crediario.sejacredmais.com"}/rua.`}
      actions={<>
        {canAdmin && <Link className="a2-button" href="/operador/configuracoes/comissoes-rua">Comissões</Link>}
        <AdminCsvButton filename="equipe-de-rua-mes.csv" label="Exportar CSV" rows={[["Pessoa", "Função", "Situação", "Fichas", "Vendas", "Vendido (R$)", "A pagar (R$)", "Clientes em atraso"], ...agents.map((agent) => [agent.name, agent.kind === "coordinator" ? "Coordenador" : "Vendedor", agent.active ? "Ativo" : "Inativo", String(agent.forms_month), String(agent.sales_month), csvMoney(Number(agent.sales_month_cents)), csvMoney(Number(agent.pending_cents)), String(agent.late_customers)])]} />
        {canAdmin && <a className="a2-button is-primary" href="#rt-novo"><UserPlus size={15} aria-hidden="true" /> Adicionar pessoa</a>}
      </>}
    />
    {params.salvo && <AdminAlert tone="success">Equipe atualizada. Quem ainda não tinha conta recebe um e-mail para criar a senha.</AdminAlert>}
    {params.pago && <AdminAlert tone="success">Comissões marcadas como pagas.</AdminAlert>}
    {params.meta && <AdminAlert tone="success">Meta do mês salva.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{MESSAGES[params.erro] ?? "Não foi possível concluir. Confira os dados e tente de novo; se continuar, atualize a página."}</AdminAlert>}
    {error && <ErrorNote retry>Não foi possível carregar a equipe de rua.</ErrorNote>}

    <AdminMetrics><AdminMetric label="Ativos" value={agents.filter((agent) => agent.active).length} hint={`${agents.length} pessoas na equipe`} /><AdminMetric label="Fichas neste mês" value={totals.forms} /><AdminMetric label="Vendas neste mês" value={totals.sales} /><AdminMetric label="Vendido" value={formatCents(totals.cents)} /><AdminMetric label="Comissão a pagar" value={formatCents(totals.pending)} /></AdminMetrics>
    <AdminPanel className="oft-team-panel" title="Pessoas e equipes" description="Comissões seguem as vendas concluídas. Cancelamentos interrompem comissões ainda não pagas.">
      <form method="get" className="oft-search" role="search"><Search size={16} aria-hidden="true" /><label className="screen-reader-only" htmlFor="rt-q">Buscar pessoa</label><input id="rt-q" name="q" type="search" defaultValue={search} maxLength={100} placeholder="Buscar pessoa da equipe" /><button className="a2-button is-primary" type="submit">Buscar</button>{search && <Link className="a2-button" href="/operador/rua">Limpar</Link>}</form>
      {agents.length === 0 ? <AdminEmpty title="Nenhuma equipe cadastrada" description={canAdmin ? "Cadastre um coordenador para começar." : "Um administrador precisa cadastrar o primeiro coordenador."} />
        : shown.length === 0 && shownOrphans.length === 0 ? <AdminEmpty title="Nenhuma pessoa encontrada" description="Tente outro nome na busca." />
        : <div className="rt-teams">
          {shown.map(({ coordinator, members }) => <div key={coordinator.id} className="rt-team"><ul className="rt-list">{members.map(card)}</ul></div>)}
          {/* Sellers whose coordinator is missing still count in the totals, so they must be listed too. */}
          {shownOrphans.length > 0 && <div className="rt-team"><h3 className="ranking-title">Sem coordenador</h3><ul className="rt-list">{shownOrphans.map(card)}</ul></div>}
        </div>}
    </AdminPanel>

    {canAdmin ? <div id="rt-novo"><AdminPanel title="Adicionar pessoa" description="O e-mail não pode pertencer a um operador nem a uma loja.">
      <form action={saveFieldAgent} className="oft-add-form">
        <label>Função<select name="kind" defaultValue={coordinators.length ? "seller" : "coordinator"}><option value="coordinator">Coordenador</option><option value="seller">Vendedor</option></select></label>
        <label>Coordenador<select name="coordinator_id" defaultValue=""><option value="">—</option>{coordinators.map((coordinator) => <option key={coordinator.id} value={coordinator.id}>{coordinator.name}</option>)}</select></label>
        <label>Nome<input name="full_name" required minLength={3} maxLength={120} /></label>
        <label>E-mail<input name="email" type="email" required autoComplete="off" /></label>
        <label>Celular<input name="phone" inputMode="tel" /></label>
        <label>Comissão por venda (%)<input name="rate" inputMode="decimal" defaultValue="0" required /></label>
        <label>Comissão sobre equipe (%)<input name="override" inputMode="decimal" defaultValue="0" /></label>
        <label>Comissão de novos vendedores (%)<input name="seller_rate" inputMode="decimal" defaultValue="0" /></label>
        <button className="a2-button is-primary" type="submit">Adicionar pessoa</button>
      </form>
      <p className="oft-note">O coordenador também pode adicionar vendedores pela área de rua. A ficha enviada segue para a loja escolhida; a venda é atribuída pelo CPF em até 30 dias.</p>
    </AdminPanel></div> : <AdminAlert tone="warning">Só administradores cadastram ou alteram a equipe. {canPay ? "" : "O financeiro pode registrar pagamentos de comissão."}</AdminAlert>}

    {canPay && <div id="rt-paid"><AdminPanel className="oft-paid" title="Comissões registradas como pagas" description="Registro manual de pagamentos externos · 100 por página. Estorne apenas marcação incorreta; pagamento realizado exige acerto financeiro.">
      <nav className="oft-tabs" aria-label="Filtrar comissões pagas">
        <Link className="a2-button" aria-current={!review ? "page" : undefined} href="/operador/rua#rt-paid">Todas as pagas</Link>
        <Link className="a2-button" aria-current={review ? "page" : undefined} href="/operador/rua?revisao=1#rt-paid">Vendas canceladas</Link>
      </nav>
      {commissionsError && <ErrorNote retry>Não foi possível carregar as comissões pagas.</ErrorNote>}
      {!commissionsError && !paidCommissions?.length && <AdminEmpty title="Nenhuma comissão paga nesta página" description="Quando o financeiro registrar um pagamento externo, ele aparece aqui." />}
      {!!paidCommissions?.length && <AdminTable label="Comissões marcadas como pagas"><thead><tr><th>Pessoa</th><th>Venda</th><th>Valor</th><th>Marcada em</th><th>Ações</th></tr></thead><tbody>{paidCommissions.slice(0, 100).map((commission) => <tr key={commission.id}>
        <td>{agentName.get(commission.agent_id) ?? "Pessoa da equipe"}<small>{commission.kind === "override" ? "Comissão de equipe" : "Comissão da venda"}</small></td>
        <td><code>{commission.sale_id}</code></td><td>{formatCents(Number(commission.amount_cents))}</td><td>{commission.paid_at ? formatDateTime(commission.paid_at) : "—"}</td>
        <td>{commission.recovery_status ? <>
          <small>{recoveryLabels[commission.recovery_status] ?? "Em revisão"}</small>
          {canAdmin && <FieldFinancialAction action={decideFieldCommissionCancellation} hidden={{ id: commission.id }}
            label="Decidir tratamento" warning="O pagamento original permanece no extrato. Confirme uma devolução somente após conferi-la no banco."
            confirmLabel="Confirmo o tratamento desta comissão">
            <label>Tratamento<select name="outcome" defaultValue={commission.recovery_status} required>
              {Object.entries(recoveryLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select></label>
          </FieldFinancialAction>}
        </> : commission.paid_method === "manual" && commission.paid_at
          ? <FieldFinancialAction action={reverseCommissionMark} hidden={{ id: commission.id, paid_at: commission.paid_at }} label="Estornar marcação" warning="Use apenas para corrigir registro de pagamento feito por engano." confirmLabel="Confirmo que não houve pagamento externo" />
          : <small>Origem bancária ou não comprovada: faça conciliação.</small>}</td>
      </tr>)}</tbody></AdminTable>}
      <nav className="oft-pagination" aria-label="Páginas de comissões">{page > 1 && <Link className="a2-button" href={paidHref(page - 1)}>Anterior</Link>}{(paidCommissions?.length ?? 0) > 100 && <Link className="a2-button" href={paidHref(page + 1)}>Próxima</Link>}</nav>
    </AdminPanel></div>}
    <AdminPanel title="Pódio do mês" description="Vendas concluídas por pessoa da equipe.">
        {hasPodium ? <ol className="podium-steps">{[podium[1], podium[0], podium[2]].map((agent, index) => agent ? <li key={agent.id} className={`is-${index === 1 ? "first" : index === 0 ? "second" : "third"}`}>
          <span className="store-initials">{initials(agent.name)}</span>
          <strong>{agent.name}</strong><small>{formatCents(Number(agent.sales_month_cents))} · {agent.sales_month} venda(s)</small>
          <i aria-hidden="true">{index === 1 ? "1º" : index === 0 ? "2º" : "3º"}</i></li> : <li key={`empty-${index}`} className="is-empty" aria-hidden="true" />)}</ol>
          : <AdminEmpty title="Ainda não há vendas neste mês" description="O pódio aparece após a primeira venda concluída." />}
    </AdminPanel>
  </div></AdminScreen>;
}
