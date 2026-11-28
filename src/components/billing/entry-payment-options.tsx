import { getBankConfig } from "@/lib/bank/asaas";
import { PendingSubmit } from "@/components/pending-submit";
import { CopyButton } from "@/components/copy-button";
import { PixQr } from "@/components/billing/pix-qr";
import { formatDateTime, isFutureInstant } from "@/lib/ui/labels";

type EntryMethod = "customer_pix" | "card" | "store_pix" | "pix_auto";
export type EntryChargeState = { id: string; entry_charge_id: string | null; entry_pix_copy_paste: string | null; entry_charge_expires_at: string | null; entry_charge_method?: string | null; installment_cents?: number; installment_count?: number; total_installments_cents?: number };
export type AutomaticState = { status: string; copy_paste: string | null; expires_at: string | null } | null;

const METHODS: { key: EntryMethod; label: string }[] = [
  { key: "customer_pix", label: "Pix do cliente" },
  { key: "pix_auto", label: "Pix Automático (entrada + parcelas)" },
  { key: "card", label: "Cartão de crédito" },
  { key: "store_pix", label: "Recebi em dinheiro · enviar entrada" },
];

/** The entry always goes to CredMaisPay: shows the open charge for its method and lets the seller switch method.
 * Pix Automático (monthly or weekly sales) uses one QR that pays the entry and authorizes the installment debits. */
export function EntryPaymentOptions({ sale, applicationId, action, returnQuery, automatic = null, automaticAvailable = false }: { sale: EntryChargeState; applicationId: string; action: (formData: FormData) => Promise<void>; returnQuery?: string; automatic?: AutomaticState; automaticAvailable?: boolean }) {
  const autoLive = automatic?.status === "created" && Boolean(automatic.copy_paste) && isFutureInstant(automatic.expires_at);
  const method: EntryMethod = autoLive ? "pix_auto" : (sale.entry_charge_method ?? "customer_pix") as EntryMethod;
  const active = autoLive || (Boolean(sale.entry_charge_id && sale.entry_pix_copy_paste) && isFutureInstant(sale.entry_charge_expires_at));
  const expiredPix = !active && Boolean(sale.entry_charge_id && sale.entry_charge_expires_at)
    && !isFutureInstant(sale.entry_charge_expires_at) && (method === "customer_pix" || method === "store_pix");
  const code = autoLive ? automatic!.copy_paste! : sale.entry_pix_copy_paste ?? "";
  const expires = autoLive ? automatic!.expires_at! : sale.entry_charge_expires_at;
  const fixedInstallments = sale.installment_cents !== undefined && sale.installment_count !== undefined
    && sale.total_installments_cents === sale.installment_cents * sale.installment_count;
  const automaticEligible = automaticAvailable && fixedInstallments && process.env.ASAAS_PIX_AUTOMATIC_ENABLED === "true" && Boolean(getBankConfig());
  const methods = METHODS.filter(({ key }) => key !== "pix_auto" || automaticEligible);
  const form = (key: EntryMethod, label: string, primary: boolean) => <form action={action} key={key}>
    <input type="hidden" name="sale_id" value={sale.id} /><input type="hidden" name="application_id" value={applicationId} /><input type="hidden" name="method" value={key} />
    {returnQuery && <input type="hidden" name="voltar" value={returnQuery} />}
    <PendingSubmit className={primary ? "button-primary w-full" : "button-secondary"}>{label}</PendingSubmit>
  </form>;

  return <div className="entry-payment">
    {active && <div className="pix-box">
      <p className="form-microcopy">Aguardando confirmação · {method === "store_pix" ? "Pagamento pela loja" : "Pagamento pelo cliente"}</p>
      <PixQr value={code} />
      {method === "pix_auto"
        ? <small className="text-muted">Pix Automático: este QR paga a entrada e autoriza o débito de cada parcela no vencimento, direto na conta do cliente.</small>
        : method === "card"
          ? <small className="text-muted">O cliente aponta a câmera do celular e paga com o cartão na página segura do Asaas.</small>
          : method === "store_pix"
            ? <small className="text-muted">O cliente pagou em dinheiro. Use este Pix para enviar a entrada da loja à CredMaisPay.</small>
            : <small className="text-muted">O cliente aponta o app do banco para pagar aqui no balcão.</small>}
      <div className="inline-actions">
        <CopyButton value={code} label={method === "card" ? "Copiar link do cartão" : method === "store_pix" ? "Copiar Pix para envio da entrada" : "Copiar código Pix"} />
        {method === "card" && <a className="row-subtle-link" href={code} target="_blank" rel="noreferrer">Abrir página de pagamento</a>}
        {expires && <small className="text-muted">Válido até {formatDateTime(expires)}</small>}
      </div>
    </div>}
    {!active && <div className="entry-payment-choose">
      <p className="form-microcopy">{expiredPix ? "O Pix da entrada venceu. Gere um novo código para receber o pagamento." : "Como o cliente vai pagar a entrada?"}</p>
      {methods.map(({ key, label }) => form(key, expiredPix && key === method ? "Gerar novo Pix da entrada" : label, key === (expiredPix ? method : "customer_pix")))}
    </div>}
    {active && <div className="entry-payment-switch">
      <span className="form-microcopy">Trocar forma de pagamento:</span>
      {methods.filter(({ key }) => key !== method).map(({ key, label }) => form(key, label, false))}
    </div>}
  </div>;
}
