import Link from "next/link";
import { Images, Megaphone } from "lucide-react";
import { downloadName, MaterialCard, MATERIAL_KINDS, type Material } from "@/components/material-card";
import { FilterChips } from "@/components/ui";
import { requireStore } from "@/lib/store/context";

/** Banners, posters, posts and promotions from CredMaisPay, ready to download and post. */
export default async function StoreMaterialsPage({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const { client, storeId } = await requireStore();
  const kind = (await searchParams).tipo;
  const [{ data }, { data: store }] = await Promise.all([
    client.from("marketing_materials").select("id, title, description, kind, object_path, mime_type, caption, starts_on, ends_on, created_at").order("created_at", { ascending: false }).limit(200),
    client.from("stores").select("slug").eq("id", storeId).maybeSingle(),
  ]);
  const all = (data ?? []) as Material[];
  const materials = kind && MATERIAL_KINDS[kind] ? all.filter((item) => item.kind === kind) : all;
  const kinds = [...new Set(all.map((item) => item.kind))];
  const bucket = client.storage.from("marketing-materials");
  const link = `${process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : ""}/ficha/${store?.slug ?? ""}`;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Divulgação</p><h1>Materiais de divulgação</h1><p>Banners, cartazes, posts e promoções feitos pela CredMaisPay para você anunciar o crediário. Baixe, imprima ou poste; a legenda já vem com o link da sua ficha online.</p></div>
      <div className="inline-actions"><Link className="button-secondary" href="/loja/divulgacao"><Megaphone size={14} /> Link e cartaz com QR da loja</Link></div></div>
    {kinds.length > 1 && <FilterChips active={kind && MATERIAL_KINDS[kind] ? kind : "todos"} items={[{ key: "todos", label: "Todos", href: "/loja/materiais" }, ...kinds.map((item) => ({ key: item, label: MATERIAL_KINDS[item] ?? item, href: `/loja/materiais?tipo=${item}` }))]} />}
    {materials.length === 0 ? <div className="empty-state"><Images size={22} /><p>Nenhum material disponível agora. Quando a CredMaisPay publicar, você recebe um aviso.</p></div>
      : <div className="material-grid">{materials.map((material) => <MaterialCard key={material.id} material={material} share={`Faça sua ficha: ${link}`}
        url={bucket.getPublicUrl(material.object_path).data.publicUrl}
        downloadUrl={bucket.getPublicUrl(material.object_path, { download: downloadName(material) }).data.publicUrl} />)}</div>}
  </div>;
}
