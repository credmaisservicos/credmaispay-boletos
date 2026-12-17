import type { Metadata } from "next";
import { CredComprasIdentity } from "@/components/credcompras-identity";
import Link from "next/link";
import { connection } from "next/server";
import { MapPin } from "lucide-react";
import { readPublicRpc } from "@/lib/supabase/public-rpc-view";
import { ErrorNote } from "@/components/ui";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { queryText } from "@/lib/ui/search-params.mjs";
import { indexPublicPage } from "@/lib/public-site";

export const metadata: Metadata = { ...indexPublicPage("/lojas"), title: "Lojas parceiras · CredCompras" };

type Partner = { name: string; city: string | null; state: string | null; segment: string | null; slug: string };

const searchText = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");

/** Public list of partner stores: where to buy on the CredCompras crediário (pre-registration entry). */
export default async function PublicStoresPage({ searchParams }: { searchParams: Promise<{ q?: string; segmento?: string }> }) {
  await connection();
  const params = await searchParams;
  const query = queryText(params.q, 100);
  const segment = queryText(params.segmento, 40);
  const validSegment = Object.hasOwn(STORE_SEGMENTS, segment) ? segment : "";
  const result = await readPublicRpc<Partner[]>("public_partner_stores", {});
  const stores = result.status === "ok" && Array.isArray(result.data) ? result.data : null;
  const segments = [...new Set((stores ?? []).flatMap((store) => store.segment && Object.hasOwn(STORE_SEGMENTS, store.segment) ? [store.segment] : []))]
    .sort((left, right) => STORE_SEGMENTS[left].localeCompare(STORE_SEGMENTS[right], "pt-BR"));
  const terms = searchText(query).split(/\s+/).filter(Boolean);
  const results = stores?.filter((store) => {
    if (validSegment && store.segment !== validSegment) return false;
    const summary = searchText([store.name, store.city, store.state, STORE_SEGMENTS[store.segment ?? ""]].filter(Boolean).join(" "));
    return terms.every((term) => summary.includes(term));
  });
  return <main className="capp capp-public">
    <header className="capp-top"><CredComprasIdentity size="sm" /><Link className="capp-link-button" href="/cliente">Entrar</Link></header>
    <div className="capp-main">
      <section className="capp-hero"><h1 className="capp-hero-title">Lojas parceiras</h1><span>Escolha uma loja parceira, faça sua ficha pelo celular e pague no carnê.</span></section>
      {stores === null ? <ErrorNote retry>Não foi possível consultar as lojas parceiras.</ErrorNote> : stores.length === 0
        ? <p className="capp-muted">Nenhuma loja disponível agora.</p> : <form method="get" className="capp-card grid gap-3" aria-label="Filtrar lojas parceiras">
          <label className="form-field !m-0">Nome, cidade ou estado
            <input name="q" type="search" defaultValue={query} maxLength={100} placeholder="Ex. São Paulo" />
          </label>
          <label className="grid gap-1 text-sm font-semibold">Tipo de loja
            <select name="segmento" className="min-h-11 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3" defaultValue={validSegment}>
              <option value="">Todos os tipos</option>
              {segments.map((value) => <option key={value} value={value}>{STORE_SEGMENTS[value]}</option>)}
              {validSegment && !segments.includes(validSegment) && <option value={validSegment}>{STORE_SEGMENTS[validSegment]}</option>}
            </select>
          </label>
          <div className="inline-actions">
            <button type="submit" className="button-primary">Buscar lojas</button>
            {(validSegment || query) && <Link href="/lojas" className="button-secondary">Limpar filtros</Link>}
          </div>
        </form>}
      {stores && stores.length > 0 && results?.length === 0 && <p className="capp-muted">Nenhuma loja neste filtro. Tente buscar outra cidade ou tipo de loja.</p>}
      <div className="capp-list">{results?.map((store) => <Link key={store.slug} href={`/ficha/${store.slug}`} className="capp-row">
        <span className="capp-row-icon"><MapPin size={18} /></span>
        <span className="capp-row-main"><strong>{store.name}</strong><small>{STORE_SEGMENTS[store.segment ?? ""] ?? "Loja"}{store.city ? ` · ${store.city}${store.state ? `/${store.state}` : ""}` : ""}</small>{store.segment === "pneus" && <small>Venda para empresas</small>}</span>
      </Link>)}</div>
    </div>
  </main>;
}
