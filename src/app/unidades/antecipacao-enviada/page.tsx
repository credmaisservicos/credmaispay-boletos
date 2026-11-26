import Link from "next/link";
import { redirect } from "next/navigation";
import { UnitSelectButton } from "@/components/store/unit-select-button";
import { requireRole } from "@/lib/auth/access";
import { parseUnitId } from "@/lib/store/active-unit.mjs";

export default async function SentAdvanceNotice({ searchParams }: { searchParams: Promise<{ unidade?: string | string[] }> }) {
  await requireRole(["store_admin", "store_staff"]);
  const { unidade } = await searchParams;
  const unitId = typeof unidade === "string" ? parseUnitId(unidade) : null;
  if (!unitId) redirect("/unidades?erro=acesso");

  return <section className="units-panel">
    <h1>Antecipações enviadas</h1>
    <p>Abra o extrato da unidade que recebeu a antecipação.</p>
    <div className="unit-return-actions">
      <UnitSelectButton key={unitId} unitId={unitId} destination="antecipacoes-enviadas" autoSubmit className="button-primary">Abrir extrato</UnitSelectButton>
      <Link href="/unidades" className="button-secondary">Ver minhas unidades</Link>
    </div>
  </section>;
}
