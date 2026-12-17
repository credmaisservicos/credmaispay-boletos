import type { Metadata } from "next";
import { CredComprasIdentity } from "@/components/credcompras-identity";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { readPublicRpc } from "@/lib/supabase/public-rpc-view";
import { queryText } from "@/lib/ui/search-params.mjs";
import { ErrorNote } from "@/components/ui";
import { storeLogoUrl } from "@/lib/store/store-logo";
import { SelfServiceForm } from "./self-service-form";
import { StoreFormVisit } from "./store-form-visit";

export const metadata: Metadata = { title: "Ficha do crediário · CredCompras", robots: { index: false, follow: false } };

type StorePage = { name: string; city: string | null; state: string | null; segment: string | null; whatsapp: string | null; logo_path?: string | null };

/** Store's public page: the customer fills the credit form at home and sends the document photos. */
export default async function SelfServicePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ ref?: string | string[]; indicacao?: string | string[] }> }) {
  await connection();
  const { slug } = await params;
  const query = await searchParams;
  const ref = queryText(query.ref, 80).toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40);
  const code = queryText(query.indicacao, 40).toUpperCase();
  if (!/^[a-z0-9-]{2,80}$/.test(slug)) notFound();
  const storeResult = await readPublicRpc<StorePage>("public_store_page", { p_slug: slug });
  if (storeResult.status === "unavailable") return <main className="portal-page"><section className="portal-card">
    <h1>Ficha do crediário</h1><ErrorNote retry>Não foi possível carregar a ficha desta loja.</ErrorNote>
  </section></main>;
  const store = storeResult.data;
  if (!store) notFound();
  const [productResponse, referralResponse] = await Promise.all([
    readPublicRpc<{ name: string; price_cents: number }[]>("public_store_products", { p_slug: slug }),
    /^[A-Z2-9]{8}$/.test(code) ? readPublicRpc<string>("public_referral_name", { p_code: code }) : null,
  ]);
  // The indication counts while the program is on.
  const referrer = referralResponse?.status === "ok" ? referralResponse.data : null;
  const products = productResponse.status === "ok" && Array.isArray(productResponse.data) ? productResponse.data : [];
  const simulation = new URLSearchParams();
  if (ref) simulation.set("ref", ref);
  if (referrer) simulation.set("indicacao", code);
  const phone = (store.whatsapp ?? "").replace(/\D/g, "");
  // Only paths the logo upload creates (<store_id>/logo-<time>.<ext>) become an image URL.
  const logo = store.logo_path && /^[0-9a-f-]{36}\/logo-\d+\.(png|jpg|webp)$/.test(store.logo_path) ? storeLogoUrl(store.logo_path) : null;
  const initials = store.name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase();

  return <main className="capp capp-public">
    <StoreFormVisit slug={slug} source={ref} />
    <header className="capp-top"><CredComprasIdentity size="sm" /></header>
    <div className="capp-main">
      <section className="capp-hero">
        <p className="capp-hero-hello">{logo
          // eslint-disable-next-line @next/next/no-img-element -- public storage URL.
          ? <img className="capp-store-logo" src={logo} alt={store.name} width={40} height={40} />
          : <span className="capp-store-logo" aria-hidden>{initials}</span>} {store.name}</p>
        <h1 className="capp-hero-title">Ficha do crediário</h1>
        <span>Preencha sua ficha pelo celular. A loja recebe na hora e a CredCompras analisa sua proposta.{store.city ? ` ${store.city}${store.state ? `/${store.state}` : ""}.` : ""}</span>
      </section>
      {referrer && <p className="capp-muted">Indicação de {referrer}</p>}
      <SelfServiceForm slug={slug} storeName={store.name} source={ref} referral={referrer ? code : ""} allowCompanyBuyer={store.segment === "pneus"} turnstileSiteKey={process.env.TURNSTILE_SITE_KEY} />
      <section className="capp-section" aria-label="Consultar produtos e parcelas">
        <a className="capp-button is-secondary" href={`/simular/${slug}${simulation.size ? `?${simulation}` : ""}`}>Simular parcelas</a>
        {products.length > 0 && <details className="capp-card"><summary className="disclosure-button">Produtos no crediário</summary>
          <div className="capp-chips">{products.slice(0, 12).map((product) => <span key={product.name} className="capp-chip">{product.name} · {new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(product.price_cents) / 100)}</span>)}</div>
        </details>}
      </section>
      {phone.length >= 10 && <a className="capp-button is-secondary" href={`https://wa.me/55${phone}?text=${encodeURIComponent(`Olá! Quero comprar no crediário da ${store.name}.`)}`} target="_blank" rel="noreferrer">Falar com a loja no WhatsApp</a>}
      <p className="capp-footnote">Seus dados vão só para a {store.name} e a CredCompras, para a análise de crédito. <a href="/privacidade">Privacidade</a> · <a href="/termos">Termos</a></p>
    </div>
  </main>;
}
