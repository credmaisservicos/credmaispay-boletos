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
  const { data: settings, error: settingsError } = await client.from("platform_settings").select("monthly_fee_cents, setup_fee_cents, trial_days").maybeSingle();
  const fees = settingsError ? null : settings;
  return <main className="units-main" id="conteudo">
    <div><p><Link className="table-link" href="/unidades">← Minhas unidades</Link></p><h1>Adicionar unidade</h1>
      <p className="units-lead">Preencha os dados da nova unidade. Você continua com o mesmo acesso: nenhum login novo é criado.</p></div>
    <UnitFees banner settings={fees} failed={Boolean(settingsError)} />
    {fees && <StoreRegistrationForm mode="unit" ownerEmail={user.email ?? ""} />}
  </main>;
}
