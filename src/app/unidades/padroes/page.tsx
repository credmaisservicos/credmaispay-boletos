import type { Metadata } from "next";
import Link from "next/link";
import { applyNetworkDefaults } from "@/app/actions/network-settings";
import { PageHeader } from "@/components/chronicle/page-header";
import { PendingSubmit } from "@/components/pending-submit";
import { RetryButton } from "@/components/retry-button";
import { TableScroll } from "@/components/ui/data-table";
import { requireRole } from "@/lib/auth/access";
import { formatCents } from "@/lib/ui/labels";
import { NetworkNavigation, networkUnitLabel, type NetworkUnit } from "../network-overview";

export const metadata: Metadata = { title: "Padrões das unidades · CredMaisPay" };

type Defaults = { store_id: string; staff_sees_own_only: boolean; low_balance_cents: number };
const ERRORS: Record<string, string> = {
  dados: "Escolha pelo menos uma unidade e o que aplicar. O alerta aceita valores de R$ 0,00 a R$ 10.000,00.",
  acesso: "Uma das unidades não está na rede que você administra.",
  aplicar: "Não foi possível aplicar. Tente de novo.",
  previa: "Disponível após entrar na sua conta.",
};

/** The settings each unit controls, side by side, and one form to apply them to several units. */
export default async function NetworkDefaultsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client } = await requireRole(["store_admin", "store_staff"]);
  const [params, { data: network, error: networkError }] = await Promise.all([searchParams, client.rpc("my_store_network")]);
  const units = ((network ?? []) as NetworkUnit[]).filter((unit) => unit.active);
  const { data, error } = units.length ? await client.rpc("network_store_defaults") : { data: null, error: null };
  const current = new Map(((data ?? []) as Defaults[]).map((row) => [row.store_id, row]));
  const errorText = typeof params.erro === "string" && Object.hasOwn(ERRORS, params.erro) ? ERRORS[params.erro] : null;

  return <div className="chronicle-page units-main">
    <PageHeader title="Padrões das unidades" description="Compare as configurações de cada unidade e aplique o mesmo padrão a várias de uma vez. Cada mudança fica registrada na auditoria da unidade." />
    {units.length > 0 && <NetworkNavigation current="padroes" />}
    {networkError && <p className="panel-error" role="alert">Não foi possível confirmar a administração da rede. <RetryButton /></p>}
    {!networkError && units.length === 0 && <section className="units-panel" role="status"><h2>Disponível para a administração da rede</h2>
      <p><Link className="button-primary" href="/unidades">Voltar para Minhas unidades</Link></p></section>}
    {errorText && <p className="form-error" role="alert">{errorText}</p>}
    {params.aplicado && <p className="info-banner" role="status">Padrão aplicado às unidades escolhidas.</p>}
    {error && <p className="panel-error" role="alert">Não foi possível carregar as configurações. <RetryButton /></p>}

    {units.length > 0 && !error && <>
      <section className="units-panel" aria-labelledby="defaults-now-title"><h2 id="defaults-now-title">Como está hoje</h2>
        <TableScroll label="Configurações por unidade"><table className="data-table"><caption className="sr-only">Configurações por unidade</caption>
          <thead><tr><th scope="col">Unidade</th><th scope="col">Funcionários veem</th><th scope="col">Alerta de saldo baixo das consultas</th></tr></thead>
          <tbody>{units.map((unit) => { const row = current.get(unit.store_id); return <tr key={unit.store_id}>
            <td data-label="Unidade">{networkUnitLabel(unit)}</td>
            <td data-label="Funcionários veem">{row ? row.staff_sees_own_only ? "Só as próprias solicitações" : "Todas as solicitações" : "—"}</td>
            <td data-label="Alerta de saldo">{row ? formatCents(Number(row.low_balance_cents)) : "—"}</td>
          </tr>; })}</tbody>
        </table></TableScroll>
      </section>

      <section className="units-panel" aria-labelledby="defaults-apply-title"><h2 id="defaults-apply-title">Aplicar padrão</h2>
        <form action={applyNetworkDefaults} className="form-grid">
          <fieldset className="form-field form-field-wide"><legend>Unidades</legend>
            {units.map((unit) => <label key={unit.store_id} className="checkbox-row"><input type="checkbox" name="unidade" value={unit.store_id} defaultChecked={!unit.is_head_office} /> {networkUnitLabel(unit)}</label>)}
          </fieldset>
          <div className="form-field"><label htmlFor="defaults-visibility">Funcionários veem</label><select id="defaults-visibility" name="visibilidade" defaultValue="manter">
            <option value="manter">Manter como está</option><option value="proprias">Só as próprias solicitações</option><option value="todas">Todas as solicitações da unidade</option></select></div>
          <div className="form-field"><label htmlFor="defaults-alert">Alerta de saldo baixo (R$)</label><input id="defaults-alert" name="alerta" inputMode="decimal" placeholder="Deixe vazio para manter" /></div>
          <div className="inline-actions"><PendingSubmit className="button-primary" pendingLabel="Aplicando…">Aplicar às unidades marcadas</PendingSubmit></div>
        </form>
      </section>
    </>}
  </div>;
}
