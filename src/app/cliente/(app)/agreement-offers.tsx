import { Handshake } from "lucide-react";
import { requestAgreementOffer } from "@/app/actions/ux-payments";
import { customerRpc } from "@/lib/customer/session";
import { dayLong, money } from "./format";

type Offer = {
  sale_id: string; protocol: string; product: string | null; installments: number; original_cents: number; late_charges_cents: number;
  discount_cents: number; total_cents: number; first_due_on: string; options: { count: number; part_cents: number }[]; requested: boolean;
};

const RESULTS: Record<string, [string, boolean]> = {
  requested: ["Pedido de acordo enviado. A CredCompras confere e confirma; os novos boletos aparecem aqui.", true],
  already_requested: ["Você já pediu um acordo para esta compra. Aguarde a confirmação da CredCompras.", true],
  proposal_pending: ["Há uma proposta da CredCompras esperando sua resposta. Veja na tela inicial.", false],
  not_available: ["Esta oferta não está mais disponível. Os valores mudaram ou as parcelas foram pagas.", false],
  invalid_option: ["Escolha uma das opções de parcelamento.", false],
};

/** Ready agreement offers (fixed rules of CredCompras) for purchases with overdue installments; one tap sends the
 * request to the CredCompras team, who confirm it. Nothing is approved automatically. */
export async function AgreementOffers({ token, saleId, result }: { token: string | null; saleId?: string; result?: string }) {
  const all = token ? (await customerRpc<Offer[]>("customer_agreement_offers", { p_token: token })) ?? [] : [];
  const offers = saleId ? all.filter((offer) => offer.sale_id === saleId) : all;
  const message = result ? RESULTS[result] ?? ["Não foi possível enviar o pedido agora. Tente de novo.", false] : null;
  if (!offers.length && !message) return null;
  return <>
    {message && <p className={`capp-toast ${message[1] ? "is-good" : "is-bad"}`} role={message[1] ? "status" : "alert"}>{message[0]}</p>}
    {offers.map((offer) => <section key={offer.sale_id} className="capp-card capp-proposal capp-offer">
      <div className="capp-card-head"><Handshake size={18} /><h2>Acordo para regularizar</h2>{offer.requested && <span className="capp-pill is-info">Pedido enviado</span>}</div>
      <p className="capp-muted">Compra {offer.protocol}{offer.product ? ` · ${offer.product}` : ""}. {offer.installments} parcela(s) em atraso, sem juros novos{Number(offer.discount_cents) > 0 && <> e com <span className="sensitive-value">{money(offer.discount_cents)}</span> de desconto na multa e nos juros</>}.</p>
      <div className="capp-grid">
        <div><span>Total do acordo</span><strong className="sensitive-value">{money(offer.total_cents)}</strong></div>
        <div><span>1º vencimento</span><strong>{dayLong(offer.first_due_on)}</strong></div>
      </div>
      {offer.requested
        ? <p className="capp-muted">A CredCompras está conferindo o seu pedido. Você recebe um aviso quando o acordo for criado.</p>
        : <form action={requestAgreementOffer} className="capp-offer-options">
          <input type="hidden" name="sale_id" value={offer.sale_id} />
          <input type="hidden" name="back" value={saleId ? "compra" : "inicio"} />
          {offer.options.map((option) => <button key={option.count} className="capp-button is-secondary" type="submit" name="count" value={option.count}>
            {option.count}x de até <span className="sensitive-value">{money(option.part_cents)}</span>
          </button>)}
        </form>}
      <small className="capp-muted">Ao tocar, o pedido vai para a equipe da CredCompras, que confirma o acordo. As parcelas em atraso são trocadas pelas do acordo.</small>
    </section>)}
  </>;
}
