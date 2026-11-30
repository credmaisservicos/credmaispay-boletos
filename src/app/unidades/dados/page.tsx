import type { Metadata } from "next";
import Link from "next/link";
import { saveNetworkUnitContacts } from "@/app/actions/network-contacts";
import { PendingSubmit } from "@/components/pending-submit";
import { RetryButton } from "@/components/retry-button";
import { requireRole } from "@/lib/auth/access";
import { NetworkNavigation } from "../network-overview";

export const metadata: Metadata = { title: "Dados das filiais · CredMaisPay" };

type UnitContact = { store_id: string; name: string; neighborhood: string | null; city: string | null; state: string | null;
  is_head_office: boolean; phone: string | null; email: string | null; whatsapp: string | null; address: string | null };
const ERRORS: Record<string, string> = {
  campos: "Confira o e-mail e o WhatsApp (DDD e número, só algarismos).",
  acesso: "Esta unidade não está na rede que você administra.",
  salvar: "Não foi possível salvar. Confira os dados e tente novamente.",
};

/** Head office administration: phone, e-mail and WhatsApp of every unit of the network, edited in one place. */
export default async function NetworkContactsPage({ searchParams }: { searchParams: Promise<{ erro?: string; unidade?: string; salvo?: string }> }) {
  const { client } = await requireRole(["store_admin", "store_staff"]);
  const [query, { data, error }] = await Promise.all([searchParams, client.rpc("network_unit_contacts")]);
  const units = (data ?? []) as UnitContact[];
  return <div className="units-main">
    <div><h1>Dados das filiais</h1>
      <p className="units-lead">Telefone, e-mail e WhatsApp de cada unidade da rede. Razão social, documento e endereço são conferidos pela CredMaisPay no cadastro.</p></div>
    {units.length > 0 && <NetworkNavigation current="dados" />}
    {error && <p className="panel-error" role="alert">Não foi possível carregar as unidades. <RetryButton /></p>}
    {!error && units.length === 0 && <section className="units-panel" role="status"><h2>Disponível para a administração da rede</h2>
      <p>Esta tela é da conta autorizada pela CredMaisPay a administrar a matriz e as filiais.</p>
      <p><Link className="button-primary" href="/unidades">Voltar para Minhas unidades</Link></p></section>}
    <ul className="units-grid">{units.map((unit) => {
      const failed = query.unidade === unit.store_id && query.erro ? ERRORS[query.erro] ?? ERRORS.salvar : null;
      return <li key={unit.store_id} id={`u-${unit.store_id}`} className={`unit-card${unit.is_head_office ? " unit-card-matrix" : ""}`}>
        <div><h3>{unit.is_head_office ? "Matriz" : unit.name}{unit.neighborhood ? ` · ${unit.neighborhood}` : ""}</h3>
          <p>{unit.address ?? [unit.city, unit.state].filter(Boolean).join("/")}</p></div>
        {query.salvo === unit.store_id && <p className="info-banner" role="status">Dados salvos.</p>}
        {failed && <p className="form-error" role="alert">{failed}</p>}
        <form action={saveNetworkUnitContacts} className="grid gap-3">
          <input type="hidden" name="store_id" value={unit.store_id} />
          <label className="form-field">Telefone<input name="phone" defaultValue={unit.phone ?? ""} maxLength={30} autoComplete="off" /></label>
          <label className="form-field">E-mail<input name="email" type="email" defaultValue={unit.email ?? ""} maxLength={254} autoComplete="off" /></label>
          <label className="form-field">WhatsApp da ficha online<input name="whatsapp" inputMode="tel" defaultValue={unit.whatsapp ?? ""} maxLength={20} placeholder="DDD e número" autoComplete="off" /></label>
          <div><PendingSubmit className="button-primary" pendingLabel="Salvando…">Salvar dados</PendingSubmit></div>
        </form>
      </li>;
    })}</ul>
  </div>;
}
