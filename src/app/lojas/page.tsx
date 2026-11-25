import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { MapPin } from "lucide-react";
import { readPublicRpc } from "@/lib/supabase/public-rpc-view";
import { ErrorNote } from "@/components/ui";
import { STORE_SEGMENTS } from "@/lib/store/registration";

export const metadata: Metadata = { title: "Lojas parceiras · CredMaisPay" };

type Partner = { name: string; city: string | null; state: string | null; segment: string | null; slug: string };

/** Public list of partner stores: where to buy on the CredMaisPay crediário (pre-registration entry). */
export default async function PublicStoresPage() {
  await connection();
  const result = await readPublicRpc<Partner[]>("public_partner_stores", {});
  const stores = result.status === "ok" && Array.isArray(result.data) ? result.data : null;
  return <main className="capp capp-public">
    <header className="capp-top"><Image src="/brand/credmaispay.png" alt="CredMaisPay" width={130} height={44} className="capp-logo-small" priority /><Link className="capp-link-button" href="/cliente">Entrar</Link></header>
    <div className="capp-main">
      <section className="capp-hero"><h1 className="capp-hero-title">Lojas parceiras</h1><span>Escolha uma loja parceira, faça sua ficha pelo celular e pague no carnê.</span></section>
      {stores === null ? <ErrorNote retry>Não foi possível consultar as lojas parceiras.</ErrorNote>
        : stores.length === 0 && <p className="capp-muted">Nenhuma loja disponível agora.</p>}
      <div className="capp-list">{stores?.map((store) => <Link key={store.slug} href={`/ficha/${store.slug}`} className="capp-row">
        <span className="capp-row-icon"><MapPin size={18} /></span>
        <span className="capp-row-main"><strong>{store.name}</strong><small>{STORE_SEGMENTS[store.segment ?? ""] ?? "Loja"}{store.city ? ` · ${store.city}${store.state ? `/${store.state}` : ""}` : ""}</small></span>
      </Link>)}</div>
    </div>
  </main>;
}
