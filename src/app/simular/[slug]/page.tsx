import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { SimulatorWidget, type SimulationRates } from "@/components/simulator-widget";
import { getPublicSupabaseConfig, serverFetch } from "@/lib/supabase/env";

export const metadata: Metadata = { title: "Simule seu crediário · CredMaisPay", robots: { index: false, follow: false } };

/** Public installment simulator of a store, with a link to the online form. */
export default async function PublicSimulatorPage({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await params;
  const config = getPublicSupabaseConfig();
  if (!config || !/^[a-z0-9-]{2,80}$/.test(slug)) notFound();
  const rpc = async <T,>(name: string, body: object) => {
    const response = await serverFetch(`${config.url}/rest/v1/rpc/${name}`, { method: "POST", cache: "no-store", headers: { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return response.ok ? await response.json() as T : null;
  };
  const [store, rates] = await Promise.all([rpc<{ name: string } | null>("public_store_page", { p_slug: slug }), rpc<SimulationRates>("public_simulation_rates", {})]);
  if (!store || !rates) notFound();
  return <main className="capp capp-public">
    <header className="capp-top"><Image src="/brand/credmaispay.png" alt="CredMaisPay" width={130} height={44} className="capp-logo-small" priority /></header>
    <div className="capp-main">
      <section className="capp-hero"><p className="capp-hero-hello">{store.name}</p><strong className="capp-hero-title">Simule sua compra no carnê</strong><span>Veja quanto fica cada parcela antes de ir à loja.</span></section>
      <SimulatorWidget rates={rates} variant="app" />
      <Link className="capp-button" href={`/ficha/${slug}`}>Gostei! Fazer minha ficha</Link>
    </div>
  </main>;
}
