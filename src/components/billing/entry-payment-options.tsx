import { CreditCard, QrCode, Store } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { PixQr } from "@/components/billing/pix-qr";
import { formatDateTime, isFutureInstant } from "@/lib/ui/labels";

type EntryMethod = "customer_pix" | "card" | "store_pix";
export type EntryChargeState = { id: string; entry_charge_id: string | null; entry_pix_copy_paste: string | null; entry_charge_expires_at: string | null; entry_charge_method?: string | null };

const METHODS: { key: EntryMethod; label: string; icon: typeof QrCode }[] = [
  { key: "customer_pix", label: "Pix do cliente", icon: QrCode },
  { key: "card", label: "Cartão de crédito", icon: CreditCard },
  { key: "store_pix", label: "Dinheiro na loja", icon: Store },
];

/** The entry always goes to CredMaisPay: shows the open charge for its method and lets the seller switch method. */
export function EntryPaymentOptions({ sale, applicationId, action }: { sale: EntryChargeState; applicationId: string; action: (formData: FormData) => Promise<void> }) {
  const method = (sale.entry_charge_method ?? "customer_pix") as EntryMethod;
  const active = Boolean(sale.entry_charge_id && sale.entry_pix_copy_paste) && isFutureInstant(sale.entry_charge_expires_at);
  const code = sale.entry_pix_copy_paste ?? "";
  const form = (key: EntryMethod, label: string, primary: boolean) => <form action={action} key={key}>
    <input type="hidden" name="sale_id" value={sale.id} /><input type="hidden" name="application_id" value={applicationId} /><input type="hidden" name="method" value={key} />
    <button className={primary ? "button-primary w-full" : "button-secondary"} type="submit">{label}</button>
  </form>;

  return <div className="entry-payment">
    {active && <div className="pix-box">
      <PixQr value={code} />
      {method === "card"
        ? <small className="text-muted">O cliente aponta a câmera do celular e paga com o cartão na página segura do Asaas.</small>
        : method === "store_pix"
          ? <small className="text-muted">Entrada recebida em dinheiro: a loja paga este Pix à CredMaisPay. A antecipação da venda sai inteira depois da confirmação.</small>
          : <small className="text-muted">O cliente aponta o app do banco para pagar aqui no balcão.</small>}
      <div className="inline-actions">
        <CopyButton value={code} label={method === "card" ? "Copiar link do cartão" : "Copiar código Pix"} />
        {method === "card" && <a className="row-subtle-link" href={code} target="_blank" rel="noreferrer">Abrir página de pagamento</a>}
        <small className="text-muted">Válido até {formatDateTime(sale.entry_charge_expires_at!)}</small>
      </div>
    </div>}
    {!active && <div className="entry-payment-choose">
      <p className="form-microcopy">Como o cliente vai pagar a entrada?</p>
      {METHODS.map(({ key, label }) => form(key, label, key === "customer_pix"))}
    </div>}
    {active && <div className="entry-payment-switch">
      <span className="form-microcopy">Trocar forma de pagamento:</span>
      {METHODS.filter(({ key }) => key !== method).map(({ key, label }) => form(key, label, false))}
    </div>}
  </div>;
}
