import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Store } from "lucide-react";
import { getPublicSupabaseConfig } from "@/lib/supabase/env";
import { SelfServiceForm } from "./self-service-form";

export const metadata: Metadata = { title: "Ficha do crediário · CredMaisPay", robots: { index: false, follow: false } };

type StorePage = { name: string; city: string | null; state: string | null; segment: string | null; whatsapp: string | null };

/** Store's public page: the customer fills the credit form at home and sends the document photos. */
export default async function SelfServicePage({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await params;
  const config = getPublicSupabaseConfig();
  if (!config || !/^[a-z0-9-]{2,80}$/.test(slug)) notFound();
  const response = await fetch(`${config.url}/rest/v1/rpc/public_store_page`, {
    method: "POST", cache: "no-store",
    headers: { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_slug: slug }),
  });
  const store = response.ok ? await response.json() as StorePage | null : null;
  if (!store) notFound();
  const phone = (store.whatsapp ?? "").replace(/\D/g, "");

  return <main className="capp capp-public">
    <header className="capp-top"><Image src="/brand/credmaispay.png" alt="CredMaisPay" width={130} height={44} className="capp-logo-small" priority /></header>
    <div className="capp-main">
      <section className="capp-hero">
        <p className="capp-hero-hello"><Store size={16} className="inline" /> {store.name}</p>
        <strong className="capp-hero-title">Compre no crediário</strong>
        <span>Preencha sua ficha pelo celular. A loja recebe na hora e a CredMaisPay analisa sua proposta.{store.city ? ` ${store.city}${store.state ? `/${store.state}` : ""}.` : ""}</span>
      </section>
      <SelfServiceForm slug={slug} storeName={store.name} />
      {phone.length >= 10 && <a className="capp-button is-secondary" href={`https://wa.me/55${phone}?text=${encodeURIComponent(`Olá! Quero comprar no crediário da ${store.name}.`)}`} target="_blank" rel="noreferrer">Falar com a loja no WhatsApp</a>}
      <p className="capp-footnote">Seus dados vão só para a {store.name} e a CredMaisPay, para a análise de crédito. <a href="/privacidade">Privacidade</a> · <a href="/termos">Termos</a></p>
    </div>
  </main>;
}
