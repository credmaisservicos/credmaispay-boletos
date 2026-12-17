import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/chronicle/page-header";
import { RetryButton } from "@/components/retry-button";
import { UnitSelectButton, type UnitDestination } from "@/components/store/unit-select-button";
import { requireRole } from "@/lib/auth/access";
import { NETWORK_PENDING_KINDS, networkPendingDetail, networkPendingKind } from "@/lib/store/network-pending.mjs";
import { formatCents } from "@/lib/ui/labels";
import { NetworkNavigation, networkUnitLabel, type NetworkUnit } from "../network-overview";

export const metadata: Metadata = { title: "Pendências da rede · CredCompras" };

type Count = { store_id: string; kind: string; count: number; cents: string };
type Item = { store_id: string; kind: string; id: string; detail_id: string; reference: string | null; since: string | null; amount_cents: string | null; extra: number | null };
type Pending = { today: string; counts: Count[]; items: Item[] };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What is stuck in each unit today, for the network administration. Read-only; each item opens inside its unit. */
export default async function NetworkPendingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client } = await requireRole(["store_admin", "store_staff"]);
  const [params, { data: network, error: networkError }] = await Promise.all([searchParams, client.rpc("my_store_network")]);
  const units = ((network ?? []) as NetworkUnit[]).filter((unit) => unit.active);
  const requested = typeof params.unidade === "string" && UUID.test(params.unidade) ? params.unidade : null;
  const unitFilter = requested && units.some((unit) => unit.store_id === requested) ? requested : null;
  const { data, error } = units.length ? await client.rpc("store_network_pending", unitFilter ? { p_store: unitFilter } : {}) : { data: null, error: null };
  const pending = (data ?? null) as Pending | null;
  const unitName = new Map(units.map((unit) => [unit.store_id, networkUnitLabel(unit)]));
  const counts = (pending?.counts ?? []).filter((row) => networkPendingKind(row.kind));
  const items = (pending?.items ?? []).filter((row) => networkPendingKind(row.kind));
  const total = counts.reduce((sum, row) => sum + Number(row.count), 0);
  const byUnit = units.filter((unit) => !unitFilter || unit.store_id === unitFilter).map((unit) => ({
    unit, rows: counts.filter((row) => row.store_id === unit.store_id),
  }));
  const kinds = Object.keys(NETWORK_PENDING_KINDS).filter((kind) => items.some((item) => item.kind === kind));

  return <div className="chronicle-page units-main">
    <PageHeader title="Pendências da rede" description="O que está parado em cada unidade hoje. Abra o item para resolver dentro da unidade certa." />
    {units.length > 0 && <NetworkNavigation current="pendencias" />}
    {networkError && <p className="panel-error" role="alert">Não foi possível confirmar a administração da rede. <RetryButton /></p>}
    {!networkError && units.length === 0 && <section className="units-panel" role="status"><h2>Disponível para a administração da rede</h2>
      <p>Esta tela reúne as pendências das filiais para a conta autorizada pela CredCompras a administrar a rede.</p>
      <p><Link className="button-primary" href="/unidades">Voltar para Minhas unidades</Link></p></section>}
    {error && <p className="panel-error" role="alert">Não foi possível carregar as pendências agora. <RetryButton /></p>}

    {units.length > 0 && !error && pending && <>
      <section className="units-panel" aria-labelledby="pending-filter-title"><h2 id="pending-filter-title">Unidade</h2>
        <form method="get" className="unit-filter-form">
          <label className="store-filter-field" htmlFor="pending-unit">Mostrar<select id="pending-unit" name="unidade" defaultValue={unitFilter ?? ""}>
            <option value="">Todas as unidades</option>
            {units.map((unit) => <option key={unit.store_id} value={unit.store_id}>{unitName.get(unit.store_id)}</option>)}
          </select></label>
          <button className="button-secondary" type="submit">Filtrar</button>
        </form>
      </section>

      <section aria-labelledby="pending-units-title"><h2 id="pending-units-title">Por unidade</h2>
        <ul className="units-grid">{byUnit.map(({ unit, rows }) => <li key={unit.store_id} className="unit-card">
          <h3>{unitName.get(unit.store_id)}</h3>
          {rows.length === 0 ? <p>Nenhuma pendência.</p> : <ul>{rows.map((row) => <li key={row.kind}>
            <strong>{row.count}</strong> {networkPendingKind(row.kind)!.label.toLowerCase()}{Number(row.cents) > 0 ? ` · ${formatCents(Number(row.cents))}` : ""}
          </li>)}</ul>}
        </li>)}</ul>
      </section>

      {total === 0 ? <section className="units-panel" role="status"><h2>Tudo em dia</h2><p>Nenhuma unidade tem pendência agora.</p></section>
        : <section aria-labelledby="pending-list-title"><h2 id="pending-list-title">O que resolver</h2>
          {total > items.length && <p className="status-explainer">Mostrando as {items.length} primeiras de {total} pendências, das mais urgentes para as mais recentes. Filtre por unidade para ver as demais.</p>}
          {kinds.map((kind) => {
            const meta = networkPendingKind(kind)!;
            return <section key={kind} aria-labelledby={`pending-${kind}`} className="units-panel">
              <h3 id={`pending-${kind}`}>{meta.label}</h3>
              <ul className="store-result-list">{items.filter((item) => item.kind === kind).map((item) => <li key={`${item.kind}-${item.id}`} className="inline-actions">
                <span><strong>{unitName.get(item.store_id) ?? "Unidade"}</strong>{item.reference ? ` · ${item.reference}` : ""}
                  {item.amount_cents && Number(item.amount_cents) > 0 ? ` · ${formatCents(Number(item.amount_cents))}` : ""}
                  <small className="block">{networkPendingDetail(item, pending.today)}</small></span>
                <UnitSelectButton unitId={item.store_id} destination={meta.destination as UnitDestination} recordId={item.detail_id} className="button-secondary">{meta.action}</UnitSelectButton>
              </li>)}</ul>
            </section>;
          })}
        </section>}
    </>}
  </div>;
}
