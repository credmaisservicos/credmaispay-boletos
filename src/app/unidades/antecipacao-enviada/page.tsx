import Link from "next/link";
import { PageHeader } from "@/components/chronicle/page-header";
import { redirect } from "next/navigation";
import { UnitSelectButton } from "@/components/store/unit-select-button";
import { getAccessContext, requireRole } from "@/lib/auth/access";
import { payoutNoticeLoginHref, payoutNoticeUnit } from "@/lib/auth/payout-notice-target";

export default async function SentAdvanceNotice({ searchParams }: { searchParams: Promise<{ unidade?: string | string[] }> }) {
  const [{ unidade }, access] = await Promise.all([searchParams, getAccessContext(["store_admin", "store_staff"])]);
  const unitId = payoutNoticeUnit(unidade);
  if (!access) redirect(payoutNoticeLoginHref(unitId));
  await requireRole(["store_admin", "store_staff"], access);
  if (!unitId) redirect("/unidades?erro=acesso");

  return <div className="chronicle-page units-main">
    <PageHeader title="Antecipações enviadas" description="Abra o extrato da unidade que recebeu a antecipação." />
    <section className="chronicle-widget unit-card-actions" aria-label="Abrir extrato da unidade">
      <UnitSelectButton key={unitId} unitId={unitId} destination="antecipacoes-enviadas" autoSubmit className="button-primary">Abrir extrato</UnitSelectButton>
      <Link href="/unidades" className="button-secondary">Ver minhas unidades</Link>
    </section>
  </div>;
}
