import type { Metadata } from "next";
import { CredComprasIdentity } from "@/components/credcompras-identity";
import { connection } from "next/server";
import { CheckCircle2 } from "lucide-react";
import { PrintCarnetButton } from "@/components/billing/print-carnet-button";
import { readPublicRpc } from "@/lib/supabase/public-rpc-view";
import { formatCents, formatDateTime, formatDay } from "@/lib/ui/labels";
import "./recibo.css";

export const metadata: Metadata = { title: "Comprovante de pagamento · CredCompras", robots: { index: false, follow: false }, referrer: "no-referrer" };

type Payment = { label: string; due_on: string; amount_cents: number; paid_amount_cents: number; paid_at: string | null; paid_method: string | null };
type ReceiptView = {
  customer_first_name: string; customer_cpf_end: string | null; store_name: string; protocol: string; description: string | null;
  beneficiary_name: string | null; beneficiary_cnpj: string | null; support_phone: string | null; support_email: string | null;
  payments: Payment[]; open_count: number; open_cents: number; next_due_on: string | null; next_amount_cents: number | null;
};

const cnpj = (value: string) => /^\d{14}$/.test(value) ? value.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : value;

/** Printable payment receipt reached from the "payment received" e-mail or WhatsApp (private link, no login). */
export default async function PaymentReceiptPage({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await params;
  const lookup = /^[A-Za-z0-9_-]{43}$/.test(token) ? await readPublicRpc<ReceiptView>("payment_receipt_view", { p_token: token }) : { status: "ok" as const, data: null };
  if (lookup.status === "unavailable") return <main className="rc-page"><section className="rc-card"><h1>Comprovante indisponível agora</h1><p>Tente novamente em instantes.</p></section></main>;
  const receipt = lookup.data;
  if (!receipt || !receipt.payments.length) return <main className="rc-page"><section className="rc-card"><h1>Comprovante não encontrado</h1><p>O link expirou ou não é válido. Consulte seus pagamentos no app do cliente.</p></section></main>;

  const total = receipt.payments.reduce((sum, item) => sum + Number(item.paid_amount_cents), 0);
  const paidAt = receipt.payments.map((item) => item.paid_at).filter((value): value is string => Boolean(value)).sort().at(-1);
  return <main className="rc-page">
    <article className="rc-card" aria-labelledby="rc-title">
      <header className="rc-head">
        <CredComprasIdentity size="md" />
        <span className="rc-status"><CheckCircle2 size={16} aria-hidden="true" /> Pagamento recebido</span>
      </header>
      <h1 id="rc-title">Comprovante de pagamento</h1>
      <p className="rc-total"><small>Valor pago</small><strong>{formatCents(total)}</strong>{paidAt && <span>em {formatDateTime(paidAt)}</span>}</p>

      <dl className="rc-grid">
        <div><dt>Cliente</dt><dd>{receipt.customer_first_name}{receipt.customer_cpf_end ? ` · CPF final ${receipt.customer_cpf_end}` : ""}</dd></div>
        <div><dt>Loja</dt><dd>{receipt.store_name}</dd></div>
        <div><dt>Protocolo da compra</dt><dd>{receipt.protocol}</dd></div>
        {receipt.description && <div><dt>Compra</dt><dd>{receipt.description}</dd></div>}
      </dl>

      <div className="overflow-x-auto"><table className="rc-table">
        <caption className="screen-reader-only">Pagamentos deste comprovante</caption>
        <thead><tr><th scope="col">Parcela</th><th scope="col">Vencimento</th><th scope="col">Forma</th><th scope="col">Valor pago</th></tr></thead>
        <tbody>{receipt.payments.map((item) => <tr key={`${item.label}-${item.due_on}`}>
          <td>{item.label}</td><td>{formatDay(item.due_on)}</td>
          <td>{item.paid_method === "manual" ? "Registrado manualmente" : "Boleto ou Pix"}</td>
          <td>{formatCents(Number(item.paid_amount_cents))}</td>
        </tr>)}</tbody>
      </table></div>

      <p className="rc-balance">{receipt.open_count === 0 ? "Compra quitada: não há mais parcelas em aberto."
        : <>Ainda em aberto: <strong>{receipt.open_count} {receipt.open_count === 1 ? "parcela" : "parcelas"}, {formatCents(Number(receipt.open_cents))}</strong>.
          {receipt.next_due_on && receipt.next_amount_cents != null && <> Próxima: {formatCents(Number(receipt.next_amount_cents))} em {formatDay(receipt.next_due_on)}.</>}</>}</p>

      <footer className="rc-foot">
        {receipt.beneficiary_name && <p>Recebido por {receipt.beneficiary_name}{receipt.beneficiary_cnpj ? `, CNPJ ${cnpj(receipt.beneficiary_cnpj)}` : ""}, administradora do crediário, por conta de {receipt.store_name}.</p>}
        {(receipt.support_phone || receipt.support_email) && <p>Dúvidas: {[receipt.support_phone, receipt.support_email].filter(Boolean).join(" · ")}</p>}
      </footer>
      <div className="rc-actions no-print"><PrintCarnetButton label="Imprimir ou salvar em PDF" /></div>
    </article>
  </main>;
}
