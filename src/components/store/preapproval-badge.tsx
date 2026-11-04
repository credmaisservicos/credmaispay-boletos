import { BadgeCheck } from "lucide-react";

export type Preapproval = { amount_cents: number; max_installments: number | null; valid_until: string };

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

/** Offer granted by the CredMaisPay credit team. Information only: it never approves or blocks a proposal. */
export function PreapprovalBadge({ preapproval }: { preapproval: Preapproval | null | undefined }) {
  if (!preapproval) return null;
  return <span className="status-pill status-approved" title="Oferta da CredMaisPay. A proposta ainda passa pela análise normal.">
    <BadgeCheck size={13} /> Pré-aprovado até {money(Number(preapproval.amount_cents))}{preapproval.max_installments ? ` em até ${preapproval.max_installments}x` : ""} (até {shortDay(preapproval.valid_until)})
  </span>;
}
