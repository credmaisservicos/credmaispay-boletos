import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getPublicSupabaseConfig, serverFetch } from "@/lib/supabase/env";
import { storeLogoUrl } from "@/lib/store/store-logo";
import { SelfServiceForm } from "./self-service-form";

export const metadata: Metadata = { title: "Ficha do crediário · CredMaisPay", robots: { index: false, follow: false } };

type StorePage = { name: string; city: string | null; state: string | null; segment: string | null; whatsapp: string | null; logo_path?: string | null };

/** Store's public page: the customer fills the credit form at home and sends the document photos. */
export default async function SelfServicePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ ref?: string; indicacao?: string }> }) {
  await connection();
  const { slug } = await params;
  const query = await searchParams;
  const ref = (query.ref ?? "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40);
  const code = (query.indicacao ?? "").toUpperCase();
  const config = getPublicSupabaseConfig();
  if (!config || !/^[a-z0-9-]{2,80}$/.test(slug)) notFound();
  const response = await serverFetch(`${config.url}/rest/v1/rpc/public_store_page`, {
    method: "POST", cache: "no-store",
    headers: { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_slug: slug }),
  });
  const store = response.ok ? await response.json() as StorePage | null : null;
  if (!store) notFound();
  const rpc = (name: string, body: object) => serverFetch(`${config.url}/rest/v1/rpc/${name}`, { method: "POST", cache: "no-store", headers: { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const [, productResponse, referralResponse] = await Promise.all([rpc("public_store_visit", { p_slug: slug, p_source: ref }), rpc("public_store_products", { p_slug: slug }),
    /^[A-Z2-9]{8}$/.test(code) ? rpc("public_referral_name", { p_code: code }) : null]);
  // "Indique e ganhe": the code only counts while the program is on (the RPC returns null otherwise).
  const referrer = referralResponse?.ok ? await referralResponse.json() as string | null : null;
  const products = productResponse.ok ? await productResponse.json() as { name: string; price_cents: number }[] : [];
  const phone = (store.whatsapp ?? "").replace(/\D/g, "");
  // Only paths the logo upload creates (<store_id>/logo-<time>.<ext>) become an image URL.
  const logo = store.logo_path && /^[0-9a-f-]{36}\/logo-\d+\.(png|jpg|webp)$/.test(store.logo_path) ? storeLogoUrl(store.logo_path) : null;
  const initials = store.name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase();

  return <main className="capp capp-public">
    <header className="capp-top"><Image src="/brand/credmaispay.png" alt="CredMaisPay" width={130} height={44} className="capp-logo-small" priority /></header>
    <div className="capp-main">
      <section className="capp-hero">
        <p className="capp-hero-hello">{logo
          // eslint-disable-next-line @next/next/no-img-element -- public storage URL.
          ? <img className="capp-store-logo" src={logo} alt={store.name} width={40} height={40} />
          : <span className="capp-store-logo" aria-hidden>{initials}</span>} {store.name}</p>
        <strong className="capp-hero-title">Compre no crediário</strong>
        <span>Preencha sua ficha pelo celular. A loja recebe na hora e a CredMaisPay analisa sua proposta.{store.city ? ` ${store.city}${store.state ? `/${store.state}` : ""}.` : ""}</span>
      </section>
      {products.length > 0 && <section className="capp-section"><div className="capp-section-head"><h2>Produtos no crediário</h2><a className="action-control" href={`/simular/${slug}`}>Simular parcelas</a></div>
        <div className="capp-chips">{products.slice(0, 12).map((product) => <span key={product.name} className="capp-chip">{product.name} · {new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(product.price_cents) / 100)}</span>)}</div></section>}
      {referrer && <p className="capp-muted">Indicação de {referrer}</p>}
      <SelfServiceForm slug={slug} storeName={store.name} source={ref} referral={referrer ? code : ""} />
      {phone.length >= 10 && <a className="capp-button is-secondary" href={`https://wa.me/55${phone}?text=${encodeURIComponent(`Olá! Quero comprar no crediário da ${store.name}.`)}`} target="_blank" rel="noreferrer">Falar com a loja no WhatsApp</a>}
      <p className="capp-footnote">Seus dados vão só para a {store.name} e a CredMaisPay, para a análise de crédito. <a href="/privacidade">Privacidade</a> · <a href="/termos">Termos</a></p>
    </div>
  </main>;
}
