import { formatCents } from "@/lib/ui/labels";

export type CreditExposure = { limit_cents: number; open_cents: number };

export function CreditLimitSummary({ exposure, newCents, store = false }: { exposure: CreditExposure; newCents: number; store?: boolean }) {
  const overLimit = exposure.open_cents + newCents > exposure.limit_cents;
  return <div className={overLimit ? "form-error" : "info-banner"} aria-live="polite">
    <strong>{store ? "Teto da carteira da loja" : "Limite do CPF"} {formatCents(exposure.limit_cents)}</strong>
    <p>Saldo em aberto {formatCents(exposure.open_cents)} · Esta compra {formatCents(newCents)}</p>
    {overLimit && <p>{store ? "Acima do teto da loja. A decisão será humana." : "Para aprovar acima do limite, informe a justificativa."}</p>}
  </div>;
}
