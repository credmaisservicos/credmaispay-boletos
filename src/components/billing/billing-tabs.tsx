import Link from "next/link";

/** Tabs of the operator billing area: installments (boletos, write-offs) and the reminder queue. */
export function BillingTabs({ active }: { active: "parcelas" | "lembretes" | "lote" }) {
  return <nav className="chip-row !px-0 mb-3" aria-label="Seções de cobrança">
    <Link href="/operador/cobrancas" className="filter-chip" aria-current={active === "parcelas" ? "true" : undefined}>Parcelas e boletos</Link>
    <Link href="/operador/cobrancas/lembretes" className="filter-chip" aria-current={active === "lembretes" ? "true" : undefined}>Fila de lembretes</Link>
    <Link href="/operador/cobrancas/lote" className="filter-chip" aria-current={active === "lote" ? "true" : undefined}>Boletos e baixas em lote</Link>
  </nav>;
}
