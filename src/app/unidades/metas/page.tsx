import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { setNetworkGoal } from "@/app/actions/network-settings";
import { ModalAction } from "@/components/modal-action";
import { PageHeader } from "@/components/chronicle/page-header";
import { PendingSubmit } from "@/components/pending-submit";
import { RetryButton } from "@/components/retry-button";
import { requireRole } from "@/lib/auth/access";
import { saoPauloDay } from "@/lib/store/units-summary.mjs";
import { formatCents } from "@/lib/ui/labels";
import { NetworkNavigation, networkUnitLabel, type NetworkUnit } from "../network-overview";

export const metadata: Metadata = { title: "Metas das unidades · CredMaisPay" };

type Goal = { store_id: string; target_cents: number | null; done_cents: number; sales: number };
const ERRORS: Record<string, string> = {
  dados: "Informe a meta em reais (ou deixe vazio para remover).",
  acesso: "Essa unidade não está na rede que você administra.",
  salvar: "Não foi possível salvar a meta. Metas só podem ser definidas do mês anterior em diante.",
  previa: "Disponível após entrar na sua conta.",
};
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** Monthly goal of each unit and what it sold in the credit system, side by side. */
export default async function NetworkGoalsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client } = await requireRole(["store_admin", "store_staff"]);
  const [params, { data: network, error: networkError }] = await Promise.all([searchParams, client.rpc("my_store_network")]);
  const units = ((network ?? []) as NetworkUnit[]).filter((unit) => unit.active);
  const thisMonth = saoPauloDay().slice(0, 7);
  const month = typeof params.mes === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(params.mes) ? params.mes : thisMonth;
  const { data, error } = units.length ? await client.rpc("network_goals", { p_month: `${month}-01` }) : { data: null, error: null };
  const goals = new Map(((data ?? []) as Goal[]).map((row) => [row.store_id, row]));
  const [year, monthNumber] = month.split("-").map(Number);
  const shift = (delta: number) => { const d = new Date(Date.UTC(year, monthNumber - 1 + delta, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
  const errorText = typeof params.erro === "string" && Object.hasOwn(ERRORS, params.erro) ? ERRORS[params.erro] : null;
  const totals = [...goals.values()].reduce((sum, row) => ({ target: sum.target + Number(row.target_cents ?? 0), done: sum.done + Number(row.done_cents) }), { target: 0, done: 0 });

  return <div className="chronicle-page units-main">
    <PageHeader title="Metas das unidades" description="Defina a meta de vendas no crediário de cada unidade e acompanhe o andamento do mês. A unidade vê a mesma meta no painel dela." />
    {units.length > 0 && <NetworkNavigation current="metas" />}
    {networkError && <p className="panel-error" role="alert">Não foi possível confirmar a administração da rede. <RetryButton /></p>}
    {!networkError && units.length === 0 && <section className="units-panel" role="status"><h2>Disponível para a administração da rede</h2>
      <p><Link className="button-primary" href="/unidades">Voltar para Minhas unidades</Link></p></section>}
    {errorText && <p className="form-error" role="alert">{errorText}</p>}
    {params.salvo && <p className="info-banner" role="status">Meta salva.</p>}
    {error && <p className="panel-error" role="alert">Não foi possível carregar as metas. <RetryButton /></p>}

    {units.length > 0 && !error && <>
      <nav className="unit-periods" aria-label="Mês">
        <Link className="unit-period" href={`/unidades/metas?mes=${shift(-1)}`}>Mês anterior</Link>
        <strong aria-current="page">{MONTHS[monthNumber - 1]} de {year}</strong>
        <Link className="unit-period" href={`/unidades/metas?mes=${shift(1)}`}>Próximo mês</Link>
      </nav>
      <p className="status-explainer">Rede: {formatCents(totals.done)} vendidos{totals.target ? ` de ${formatCents(totals.target)} em metas (${Math.round(totals.done / totals.target * 100)}%)` : " · nenhuma meta definida"}.</p>
      <ul className="units-grid">{units.map((unit) => {
        const row = goals.get(unit.store_id);
        const target = Number(row?.target_cents ?? 0), done = Number(row?.done_cents ?? 0);
        const share = target ? Math.min(100, Math.round(done / target * 100)) : 0;
        return <li key={unit.store_id} className="unit-card">
          <h3>{networkUnitLabel(unit)}</h3>
          <p><strong>{formatCents(done)}</strong> em {row?.sales ?? 0} venda(s){target ? ` · ${Math.round(done / target * 100)}% da meta de ${formatCents(target)}` : " · sem meta"}</p>
          {target > 0 && <progress max={100} value={share} aria-label={`Andamento da meta de ${networkUnitLabel(unit)}`}>{share}%</progress>}
          <div><ModalAction key={randomUUID()} label={target ? "Editar meta" : "Definir meta"} subtitle={networkUnitLabel(unit)} triggerClassName="chronicle-button">
          <form action={setNetworkGoal} className="grid gap-3">
            <input type="hidden" name="unidade" value={unit.store_id} /><input type="hidden" name="mes" value={month} />
            <label className="store-filter-field" htmlFor={`goal-${unit.store_id}`}>Meta do mês (R$)<input id={`goal-${unit.store_id}`} name="meta" inputMode="decimal"
              defaultValue={target ? (target / 100).toFixed(2).replace(".", ",") : ""} placeholder="Vazio remove a meta" /></label>
            <div><PendingSubmit className="button-primary" pendingLabel="Salvando…">Salvar meta</PendingSubmit></div>
          </form></ModalAction></div>
        </li>;
      })}</ul>
    </>}
  </div>;
}
