import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StoreRegistrationForm } from "@/components/store-registration-form";
import { requireRole } from "@/lib/auth/access";
import { UnitFees } from "@/components/store/unit-fees";

export const metadata: Metadata = { title: "Adicionar unidade · CredMaisPay" };

/** Only the administrator of the unit this request works on files the request; the database checks the same rule. */
export default async function NewUnitPage() {
  const { client, user, membership, unit } = await requireRole(["store_admin", "store_staff"]);
  // Same rule as the button on /unidades: without a chosen unit, or as staff of this one, explain instead of bouncing silently.
  if (unit.needsChoice) redirect("/unidades?erro=escolher");
  if (membership.role !== "store_admin") redirect("/unidades?erro=responsavel");
  const [{ data: settings, error: settingsError }, { data: owner, error: ownerError }] = await Promise.all([
    client.from("platform_settings").select("monthly_fee_cents, setup_fee_cents, trial_days").maybeSingle(),
    // Name and CPF of the responsible person of the unit this administrator already runs: a suggestion to check, never the unit's address, CNPJ, phone, payout account or terms.
    client.from("stores").select("name, responsible_name, responsible_cpf").eq("id", membership.store_id!).maybeSingle(),
  ]);
  const fees = settingsError ? null : settings;
  const unitName = ownerError ? null : owner?.name;
  const prefill = ownerError || !owner ? {} : { responsible_name: owner.responsible_name ?? "", responsible_cpf: owner.responsible_cpf ?? "" };
  return <main className="units-main" id="conteudo">
    <div><p><Link className="table-link" href="/unidades">← Minhas unidades</Link></p><h1>Adicionar unidade</h1>
      {unitName && <p className="units-lead">Unidade ativa nesta aba: <strong>{unitName}</strong>.</p>}
      <p className="units-lead">Preencha os dados do novo endereço e confira os dados do responsável. A CredMaisPay revisa o pedido e avisa quando a unidade for aprovada.</p></div>
    <UnitFees banner settings={fees} failed={Boolean(settingsError)} />
    {fees && <StoreRegistrationForm mode="unit" ownerEmail={user.email ?? ""} prefill={prefill} prefillFailed={Boolean(ownerError) || !owner} />}
  </main>;
}
