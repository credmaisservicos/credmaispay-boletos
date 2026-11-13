import { RetryButton } from "@/components/retry-button";
import { formatCents } from "@/lib/ui/labels";

export type UnitFeeSettings = { monthly_fee_cents: number; setup_fee_cents: number; trial_days: number };

/** Prices of a new unit. Only shown once loaded: a missing setting is never read as "no trial" or "no fee". */
export function UnitFees({ settings, failed, banner = false }: { settings: UnitFeeSettings | null; failed: boolean; banner?: boolean }) {
  if (!settings) return <p className="panel-error" role="alert">{failed ? "Não foi possível carregar os valores da mensalidade e da adesão." : "Os valores da mensalidade e da adesão não estão disponíveis."} Por isso o pedido não pode ser enviado agora. <RetryButton /></p>;
  return <p className={banner ? "info-banner" : undefined} role={banner ? "note" : undefined}>Depois de aprovada, a unidade paga a própria mensalidade de <strong>{formatCents(settings.monthly_fee_cents)}</strong> e a taxa de adesão de <strong>{formatCents(settings.setup_fee_cents)}</strong> (uma vez por unidade). {settings.trial_days > 0 ? `A cobrança começa ${settings.trial_days} dias depois da aprovação, como em qualquer loja nova.` : "A cobrança começa na aprovação."}{banner ? " Antes disso, nada é cobrado." : ""}</p>;
}
