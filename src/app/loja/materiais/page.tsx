import Link from "next/link";
import { Images, Megaphone } from "lucide-react";
import { downloadName, MaterialCard, type Material } from "@/components/material-card";
import { FilterChips } from "@/components/ui";
import { requireStore } from "@/lib/store/context";
import { MATERIAL_GROUPS, materialCategory } from "@/lib/store/material-categories";

/** Banners, posters, posts and promotions from CredMaisPay, by category; the store's own line of business first. */
export default async function StoreMaterialsPage({ searchParams }: { searchParams: Promise<{ grupo?: string }> }) {
  const { client, storeId } = await requireStore();
  const requested = (await searchParams).grupo;
  const [{ data }, { data: store }] = await Promise.all([
    client.from("marketing_materials").select("id, title, description, kind, object_path, mime_type, caption, starts_on, ends_on, created_at").order("created_at", { ascending: false }).limit(300),
    client.from("stores").select("slug, segment").eq("id", storeId).maybeSingle(),
  ]);
  const all = ((data ?? []) as Material[]).map((material) => ({ material, category: materialCategory(material.title) }));
  const segment = store?.segment ?? "";
  const mine = all.filter((item) => segment && item.category.segments.includes(segment));
  const groups = Object.keys(MATERIAL_GROUPS).filter((key) => all.some((item) => item.category.group === key));
  const active = requested === "meu-ramo" && mine.length ? "meu-ramo" : requested && MATERIAL_GROUPS[requested] ? requested : "todos";
  const visible = active === "meu-ramo" ? mine : active === "todos" ? all : all.filter((item) => item.category.group === active);
  // Sections by category name, the store's own line of business first.
  const sections = [...new Set(visible.map((item) => item.category.name))]
    .sort((a, b) => Number(visible.some((item) => item.category.name === b && mine.includes(item))) - Number(visible.some((item) => item.category.name === a && mine.includes(item))) || a.localeCompare(b, "pt-BR"));
  const bucket = client.storage.from("marketing-materials");
  const link = `${process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : ""}/ficha/${store?.slug ?? ""}`;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Divulgação</p><h1>Materiais de divulgação</h1><p>Posts, banners e cartazes feitos pela CredMaisPay para você anunciar o crediário, separados por categoria. Baixe ou poste; a legenda já vem com o link da sua ficha online.</p></div>
      <div className="inline-actions"><Link className="button-secondary" href="/loja/divulgacao"><Megaphone size={14} /> Link e cartaz com QR da loja</Link></div></div>
    {all.length > 0 && <FilterChips active={active} items={[
      { key: "todos", label: `Todos · ${all.length}`, href: "/loja/materiais" },
      ...(mine.length ? [{ key: "meu-ramo", label: `Do seu ramo · ${mine.length}`, href: "/loja/materiais?grupo=meu-ramo" }] : []),
      ...groups.map((key) => ({ key, label: `${MATERIAL_GROUPS[key]} · ${all.filter((item) => item.category.group === key).length}`, href: `/loja/materiais?grupo=${key}` })),
    ]} />}
    {visible.length === 0 ? <div className="empty-state"><Images size={22} /><p>Nenhum material disponível agora. Quando a CredMaisPay publicar, você recebe um aviso.</p></div>
      : sections.map((name) => <section key={name} className="mb-5">
        <h2 className="mb-2 text-[16px] font-bold">{name}{visible.some((item) => item.category.name === name && mine.includes(item)) ? " · do seu ramo" : ""}</h2>
        <div className="material-grid">{visible.filter((item) => item.category.name === name).map(({ material }) => <MaterialCard key={material.id} material={material} share={`Faça sua ficha: ${link}`}
          url={bucket.getPublicUrl(material.object_path).data.publicUrl}
          downloadUrl={bucket.getPublicUrl(material.object_path, { download: downloadName(material) }).data.publicUrl} />)}</div>
      </section>)}
  </div>;
}
