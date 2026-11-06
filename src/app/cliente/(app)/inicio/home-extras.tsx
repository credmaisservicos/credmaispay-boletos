import { IntentLink as Link } from "@/components/intent-link";
import QRCode from "qrcode";
import { BadgeCheck, ChevronRight, Gift, Megaphone } from "lucide-react";
import { customerAnnouncements, customerRpc } from "@/lib/customer/session";
import { maskCpf } from "@/lib/ui/masks";
import { dayShort, money } from "../format";
import { SensitiveText } from "../sensitive-text";

/** Optional sections stream after the customer's payment information. */
export async function HomeExtras({ token, cpf }: { token: string | null; cpf: string }) {
  if (!token) return null;
  const [announcements, preapproval, referralBenefit] = await Promise.all([
    customerAnnouncements(token),
    customerRpc<{ amount_cents: number; max_installments: number | null; valid_until: string }>("customer_preapproval", { p_token: token }),
    customerRpc<string>("public_referral_program", {}),
  ]);
  const preapprovalQr = preapproval ? await QRCode.toString(cpf, { type: "svg", margin: 1, errorCorrectionLevel: "M" }).catch(() => null) : null;
  return <>
    {announcements?.[0] && <Link href="/cliente/avisos" className={`capp-notice capp-notice-link is-${announcements[0].tone}`}><Megaphone size={19} aria-hidden /><div><strong><SensitiveText>{announcements[0].title}</SensitiveText></strong><small>Ver aviso{announcements.length > 1 ? ` e mais ${announcements.length - 1}` : ""}</small></div></Link>}
    {preapproval && <section className="capp-card capp-preapproval" id="pre-aprovado">
      <div className="capp-card-head"><BadgeCheck size={18} aria-hidden /><h2>Mostre na loja</h2></div><p className="capp-big"><span className="sensitive-value">{money(Number(preapproval.amount_cents))}</span></p>
      <p className="capp-muted">Pré-aprovado para comprar nas lojas parceiras{preapproval.max_installments ? `, em até ${preapproval.max_installments}x` : ""}. Válido até {dayShort(preapproval.valid_until.slice(0, 10))}. A compra ainda passa pela análise.</p>
      <details className="capp-preapproval-code"><summary className="disclosure-button">Mostrar código para a loja</summary>{preapprovalQr && <div className="capp-preapproval-qr" role="img" aria-label="QR code com o seu CPF" dangerouslySetInnerHTML={{ __html: preapprovalQr }} />}<p className="capp-muted">A loja lê o QR code ou consulta o CPF: <strong>{maskCpf(cpf)}</strong></p></details>
      <Link className="capp-button is-secondary" href="/cliente/lojas">Ver lojas parceiras</Link>
    </section>}
    {referralBenefit && <Link href="/cliente/indique" className="capp-alert is-info"><Gift size={20} aria-hidden /><span><strong>Indique e ganhe</strong><small><SensitiveText>{referralBenefit}</SensitiveText></small></span><ChevronRight size={18} aria-hidden /></Link>}
  </>;
}
