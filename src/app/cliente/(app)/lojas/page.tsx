import { Gift, MapPin, MessageCircle, Share2 } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { customerRpc, customerToken } from "@/lib/customer/session";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { BackToAccount } from "../back-to-account";

type Partner = { name: string; city: string | null; state: string | null; segment: string | null; slug: string; whatsapp: string | null };

/** Partner stores where the customer can buy on the crediário, and a referral link for friends. */
export default async function PartnerStoresPage() {
  const [partners, referralBenefit] = await Promise.all([customerRpc<Partner[]>("public_partner_stores", {}), customerToken().then((token) => token ? customerRpc<string>("public_referral_program", {}) : null)]);
  const stores = partners ?? [];
  const base = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : "";
  const groups = new Map<string, Partner[]>();
  for (const store of stores) { const key = store.city ? `${store.city}${store.state ? `/${store.state}` : ""}` : "Outras cidades"; groups.set(key, [...(groups.get(key) ?? []), store]); }
  return <>
    <BackToAccount /><div className="capp-page-heading"><h1 className="capp-title">Lojas parceiras</h1><p>Compre no crediário CredMaisPay nestas lojas. Indique um amigo: ele faz a ficha pelo celular.</p></div>
    {[...groups.entries()].map(([city, list]) => <section key={city} className="capp-section">
      <div className="capp-section-head"><h2><MapPin size={16} className="inline" /> {city}</h2></div>
      {list.map((store) => {
        const link = `${base}/ficha/${store.slug}`;
        const share = `Conheça a ${store.name}: dá para comprar no crediário e pagar no carnê. Faça sua ficha pelo celular: ${link}`;
        const phone = (store.whatsapp ?? "").replace(/\D/g, "");
        return <article key={store.slug} className="capp-card">
          <div className="capp-installment-head"><strong>{store.name}</strong><span className="capp-pill is-info">{STORE_SEGMENTS[store.segment ?? ""] ?? "Loja"}</span></div>
          <div className="capp-pay-actions">
            {referralBenefit && <a className="capp-button" href={`/cliente/indique?loja=${store.slug}`}><Gift size={16} /> Indicar e ganhar</a>}
            <a className="capp-button is-secondary" href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer"><Share2 size={16} /> Indicar para um amigo</a>
            {phone.length >= 10 && <a className="capp-button is-secondary" href={`https://wa.me/55${phone}`} target="_blank" rel="noreferrer"><MessageCircle size={16} /> Falar com a loja</a>}
            <CopyButton value={link} label="Copiar link da ficha" className="capp-link-copy" />
          </div>
        </article>;
      })}
    </section>)}
    {!stores.length && <div className="capp-empty"><strong>Nenhuma loja disponível agora</strong><small>As lojas parceiras aparecem aqui assim que estiverem ativas. Enquanto isso, simule uma compra.</small><a href="/cliente/simular" className="capp-button is-secondary">Simular uma compra</a></div>}
  </>;
}
