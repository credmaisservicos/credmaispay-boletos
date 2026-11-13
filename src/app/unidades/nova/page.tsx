import type { Metadata } from "next";
import Link from "next/link";
import { StoreRegistrationForm } from "@/components/store-registration-form";
import { requireRole } from "@/lib/auth/access";
import { formatCents } from "@/lib/ui/labels";

export const metadata: Metadata = { title: "Adicionar unidade · CredMaisPay" };

/** Only an administrator of an existing unit files the request; the database checks the same rule. */
export default async function NewUnitPage() {
  const { client, user, membership } = await requireRole(["store_admin"]);
  const { data: settings } = await client.from("platform_settings").select("monthly_fee_cents, setup_fee_cents, trial_days").maybeSingle();
  const trial = settings?.trial_days ?? 0;
  return <main className="units-main" id="conteudo">
    <div><p><Link className="table-link" href="/unidades">← Minhas unidades</Link></p><h1>Adicionar unidade</h1>
      <p className="units-lead">Preencha os dados da nova unidade. Você continua com o mesmo acesso: nenhum login novo é criado.</p></div>
    {membership.active && settings && <p className="info-banner" role="note">Depois da aprovação, a unidade paga a própria mensalidade de <strong>{formatCents(settings.monthly_fee_cents)}</strong> e a taxa de adesão de <strong>{formatCents(settings.setup_fee_cents)}</strong>. {trial > 0 ? `A cobrança começa ${trial} dias depois da aprovação.` : "A cobrança começa na aprovação."} Antes disso, nada é cobrado.</p>}
    <StoreRegistrationForm mode="unit" ownerEmail={user.email ?? ""} />
  </main>;
}
