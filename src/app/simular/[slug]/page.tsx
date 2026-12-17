import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { SimulatorWidget, type SimulationRates } from "@/components/simulator-widget";
import { readPublicRpc } from "@/lib/supabase/public-rpc-view";
import { queryText } from "@/lib/ui/search-params.mjs";
import { ErrorNote } from "@/components/ui";

export const metadata: Metadata = { title: "Simule seu crediário · CredCompras", robots: { index: false, follow: false } };

/** Public installment simulator of a store, with a link to the online form. */
export default async function PublicSimulatorPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ ref?: string | string[]; indicacao?: string | string[] }> }) {
  await connection();
  const { slug } = await params;
  if (!/^[a-z0-9-]{2,80}$/.test(slug)) notFound();
  const [store, rates, query] = await Promise.all([
    readPublicRpc<{ name: string; max_installments: number }>("public_store_page", { p_slug: slug }),
    readPublicRpc<SimulationRates>("public_simulation_rates", {}),
    searchParams,
  ]);
  if (store.status === "ok" && !store.data) notFound();
  const fichaQuery = new URLSearchParams();
  const ref = queryText(query.ref, 40);
  const code = queryText(query.indicacao, 8);
  if (/^[a-z0-9_-]{1,40}$/.test(ref)) fichaQuery.set("ref", ref);
  if (/^[A-Z2-9]{8}$/.test(code)) fichaQuery.set("indicacao", code);
  const ficha = `/ficha/${slug}${fichaQuery.size ? `?${fichaQuery}` : ""}`;
  return <main className="capp capp-public">
    <header className="capp-top"><Image src="/brand/credmaispay.png" alt="CredCompras" width={130} height={44} className="capp-logo-small" priority /></header>
    <div className="capp-main">

      <section className="capp-hero"><p className="capp-hero-hello">{store.status === "ok" && store.data?.name}</p><h1 className="capp-hero-title">Simule sua compra no carnê</h1><span>Os valores são estimados. A condição final depende da proposta aprovada.</span></section>
      {store.status === "ok" && store.data && Number.isInteger(store.data.max_installments) && rates.status === "ok" && rates.data
        ? <SimulatorWidget rates={rates.data} maxInstallments={store.data.max_installments} variant="app" />
        : <ErrorNote retry>Não foi possível carregar a simulação agora.</ErrorNote>}
      <Link className="capp-button" href={ficha}>Iniciar ficha</Link>
    </div>
  </main>;
}
