import type { Metadata } from "next";
import Link from "next/link";
import { Building2, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/chronicle/page-header";
import { RetryButton } from "@/components/retry-button";
import { UnitFees } from "@/components/store/unit-fees";
import { UnitSelectButton } from "@/components/store/unit-select-button";
import { requireRole } from "@/lib/auth/access";
import { REQUEST_STATUS, unitPlace, unitStatus } from "@/lib/store/units.mjs";
import { formatCents, formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import { NetworkNavigation, networkUnitLabel, type NetworkUnit } from "./network-overview";

export const metadata: Metadata = { title: "Minhas unidades · CredCompras" };

type UnitRequest = { id: string; name: string | null; city: string | null; state: string | null; status: string; reason: string | null; submitted_at: string };
type MonthRow = { store_id: string; sales_cents: number; sales_count: number; applications_waiting: number; advances_open_cents: number };
type PendingCount = { store_id: string; kind: string; count: number };
type Unit = { store_id: string; name: string; city: string | null; state: string | null; role: string; is_first: boolean; active: boolean; billing: string | null; billing_start: string | null; open_fees: number | null; overdue_fees: number | null };

const ERRORS: Record<string, string> = {
  acesso: "Você não tem acesso a essa unidade. Escolha uma da lista.",
  escolher: "Escolha primeiro a unidade em que você é responsável para adicionar outra.",
  responsavel: "Para adicionar uma unidade, entre primeiro em uma unidade em que você é responsável.",
};

export default async function UnitsPage({ searchParams }: { searchParams: Promise<{ erro?: string; solicitada?: string }> }) {
  const { client, membership, unit } = await requireRole(["store_admin", "store_staff"]);
  const query = await searchParams;
  const [{ data: units, error: unitsError }, { data: requests, error: requestsError }, { data: settings, error: settingsError }, { data: network }] = await Promise.all([
    client.rpc("my_units"),
    client.rpc("my_unit_requests"),
    client.from("platform_settings").select("monthly_fee_cents, setup_fee_cents, trial_days").maybeSingle(),
    client.rpc("my_store_network"),
  ]);
  const byId = new Map(((units ?? []) as Unit[]).map((item) => [item.store_id, item]));
  const networkUnits = (network ?? []) as NetworkUnit[];
  // Network administration: this month's numbers and today's pending items per unit, from the same functions as the
  // network summary and pending screens (the database limits both to the authorized network).
  const today = todayInBrazil();
  const [month, pendingNow] = networkUnits.length ? await Promise.all([
    client.rpc("owner_units_summary", { p_from: `${today.slice(0, 8)}01`, p_to: today }),
    client.rpc("store_network_pending", {}),
  ]) : [null, null];
  const monthBy = new Map(((month?.data ?? []) as MonthRow[]).map((row) => [row.store_id, row]));
  const pendingBy = new Map<string, number>();
  for (const row of ((pendingNow?.data as { counts?: PendingCount[] } | null)?.counts ?? [])) pendingBy.set(row.store_id, (pendingBy.get(row.store_id) ?? 0) + Number(row.count));
  const totals = { sales: 0, count: 0, waiting: 0, pending: 0 };
  for (const row of monthBy.values()) { totals.sales += Number(row.sales_cents); totals.count += Number(row.sales_count); totals.waiting += Number(row.applications_waiting); }
  for (const value of pendingBy.values()) totals.pending += value;
  const metricsReady = Boolean(month && !month.error);
  const networkById = new Map(networkUnits.map((item) => [item.store_id, item]));
  const list = [
    ...networkUnits.map((item) => byId.get(item.store_id) ?? {
      ...item, active: false, role: "store_admin", is_first: false, billing: null, billing_start: null, open_fees: null, overdue_fees: null,
    }),
    ...[...byId.values()].filter((item) => !networkById.has(item.store_id)),
  ];
  const pending = (requests ?? []) as UnitRequest[];
  const hasAdminUnit = !unitsError && list.some((item) => item.role === "store_admin");
  const activeUnitId = unit.needsChoice ? null : membership.store_id;
  // The request page asks for the administrator of the unit this request works on (the database checks the same rule).
  const canAddHere = !unit.needsChoice && membership.role === "store_admin";
  const canRequestBranch = canAddHere && networkUnits.some((item) => item.is_head_office && item.active && item.store_id === activeUnitId);
  return <div className="chronicle-page units-main">
      <PageHeader title={networkUnits.length ? "Matriz e filiais" : unit.needsChoice ? "Escolha a unidade" : "Minhas unidades"}
        description={networkUnits.length ? "Acompanhe a rede ou abra o Balcão de uma unidade." : "Escolha a unidade em que você quer trabalhar."} />
      {query.erro && ERRORS[query.erro] && <p className="form-error" role="alert">{ERRORS[query.erro]}</p>}
      {query.solicitada === "1" && <p className="info-banner" role="status">Pedido enviado. A CredCompras confere os dados e avisa quando a unidade for aprovada. Nada é cobrado antes disso.</p>}
      {query.solicitada === "filial" && <p className="info-banner" role="status">Pedido de filial enviado. A CredCompras confere os dados e o Pix da Matriz antes de liberar a unidade.</p>}
      {networkUnits.length > 0 && <NetworkNavigation current="unidades" />}
      {networkUnits.length > 0 && metricsReady && <section className="units-kpis" aria-label="Rede neste mês">
        <div><span>Vendas no mês</span><strong>{formatCents(totals.sales)}</strong><small>{totals.count} venda(s) em {networkUnits.length} unidade(s)</small></div>
        <div><span>Solicitações na análise</span><strong>{totals.waiting}</strong><small>aguardando a CredCompras</small></div>
        <Link href="/unidades/pendencias"><span>Pendências de hoje</span><strong>{totals.pending}</strong><small>ver o que está parado</small></Link>
        <Link href="/unidades/resumo"><span>Resumo da rede</span><strong>Comparar <ChevronRight size={16} aria-hidden /></strong><small>Vendas, aprovação e antecipações</small></Link>
      </section>}

      <section aria-labelledby="units-title"><h2 id="units-title">Painéis das unidades</h2>
        {unitsError && <p className="panel-error" role="alert">Não foi possível carregar suas unidades. Isso não significa que você não tenha acesso. <RetryButton /></p>}
        {!unitsError && list.length === 0 && <p className="info-banner" role="status">Nenhuma unidade está disponível para esta conta. Fale com o responsável pelo seu acesso.</p>}
        <ul className="units-grid">{list.map((item) => {
          const status = unitStatus(item);
          const current = item.active && item.store_id === activeUnitId;
          const affiliated = networkById.get(item.store_id);
          return <li key={item.store_id} className={`unit-card${affiliated?.is_head_office ? " unit-card-matrix" : ""}`}>
            <div><div className="unit-card-title"><span className="unit-icon"><Building2 size={18} aria-hidden /></span>
              <div><h3>{affiliated ? networkUnitLabel(affiliated) : item.name}</h3><p>{unitPlace(item)}{affiliated ? ` · ${affiliated.is_head_office ? affiliated.name : "Filial"}` : item.role === "store_admin" ? " · Responsável" : " · Funcionário"}</p></div></div>
              <div className="unit-chips">{affiliated && item.active && item.billing && <span className="unit-chip is-good">Unidade ativa</span>}<span className={`unit-chip is-${status.tone}`}>{status.label}</span>{current && <span className="unit-chip">Ativa nesta aba</span>}{item.is_first && !affiliated && <span className="unit-chip">Primeira unidade</span>}</div>
              {item.role === "store_admin" && (item.overdue_fees ?? 0) + (item.open_fees ?? 0) > 0 && <p>{item.open_fees} cobrança(s) em aberto{item.overdue_fees ? `, ${item.overdue_fees} em atraso` : ""}.</p>}
              {affiliated && metricsReady && (() => {
                const row = monthBy.get(item.store_id);
                const stuck = pendingBy.get(item.store_id) ?? 0;
                return <dl className="unit-metrics">
                  <div><dt>Vendas no mês</dt><dd>{formatCents(Number(row?.sales_cents ?? 0))}</dd></div>
                  <div><dt>Na análise</dt><dd>{Number(row?.applications_waiting ?? 0)}</dd></div>
                  <div><dt>Pendências</dt><dd>{stuck > 0 ? <Link href={`/unidades/pendencias?unidade=${item.store_id}`}>{stuck}</Link> : 0}</dd></div>
                  <div><dt>Antecipação a receber</dt><dd>{formatCents(Number(row?.advances_open_cents ?? 0))}</dd></div>
                </dl>;
              })()}</div>
            <div className="unit-card-actions">
              <UnitSelectButton unitId={item.store_id} className="button-primary" disabled={!item.active}>{affiliated?.is_head_office ? "Abrir Balcão da matriz" : current ? "Voltar ao Balcão" : "Abrir Balcão desta unidade"}</UnitSelectButton>
              {affiliated?.active && item.active && <Link className="button-secondary" href={`/unidades/equipe?unidade=${item.store_id}`}>Administrar esta loja</Link>}
            </div>
          </li>;
        })}</ul>
        {hasAdminUnit && networkUnits.length === 0 && <p className="unit-link-row"><Link className="button-secondary" href="/unidades/resumo">Ver resumo de todas as unidades</Link></p>}
      </section>

      {requestsError && <p className="panel-error" role="alert">Não foi possível carregar os pedidos de nova unidade. <RetryButton /></p>}
      {pending.length > 0 && <section className="units-panel" aria-labelledby="requests-title"><h2 id="requests-title">Pedidos de nova unidade</h2>
        <ul className="units-list">{pending.map((request) => { const status = REQUEST_STATUS[request.status as keyof typeof REQUEST_STATUS] ?? REQUEST_STATUS.pending; return <li key={request.id}>
          <span><strong>{request.name}</strong><br /><small>{[request.city, request.state].filter(Boolean).join("/")} · enviado em {formatDateTime(request.submitted_at)}{request.reason ? ` · Motivo: ${request.reason}` : ""}</small></span>
          <span className={`unit-chip is-${status.tone}`}>{status.label}</span></li>; })}</ul></section>}

      {canAddHere && <section className="units-panel" aria-labelledby="add-title"><h2 id="add-title">Adicionar unidade</h2>
        <p>A CredCompras confere o cadastro antes de liberar as vendas. A cobrança começa depois da aprovação.</p>
        <UnitFees settings={settingsError ? null : settings} failed={Boolean(settingsError)} />
        {settings && !settingsError && <div className="inline-actions">
          <Link className="button-primary" href="/unidades/nova">Adicionar unidade</Link>
          {canRequestBranch && <Link className="button-secondary" href="/unidades/nova?tipo=filial">Solicitar filial com Pix da Matriz</Link>}
        </div>}
      </section>}
    </div>;
}
