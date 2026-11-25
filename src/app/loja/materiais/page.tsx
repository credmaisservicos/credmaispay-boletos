import Link from "next/link";
import { downloadName, MaterialCard, MATERIAL_KINDS, type Material } from "@/components/material-card";
import { ErrorNote } from "@/components/ui";
import { EmptyGuide } from "@/components/store/empty-guide";
import { ListPagination } from "@/components/list-pagination";
import "../loja-mais.css";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { storeListPage, storeQueryText } from "@/lib/store/list-filters";
import { publicStoreLink } from "@/lib/store/public-link";
import { MATERIAL_GROUPS, materialCategory } from "@/lib/store/material-categories";
import { StoreCrumb } from "@/components/store/store-crumb";

type Params = { grupo?: string; q?: string; formato?: string; pagina?: string };
export default async function StoreMaterialsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client, storeId, membership } = await requireStore();
  const canPrintLabels = storeCan(membership, "etiquetas_gerar");
  const params = await searchParams, q = storeQueryText(params.q), kind = Object.hasOwn(MATERIAL_KINDS, params.formato ?? "") ? params.formato! : "";
  const [{ data, error, count }, { data: store, error: storeError }] = await Promise.all([
    client.from("marketing_materials").select("id, title, description, kind, object_path, mime_type, caption, starts_on, ends_on, created_at", { count: "exact" }).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(300),
    client.from("stores").select("slug, segment").eq("id", storeId).maybeSingle(),
  ]);
  const all = ((data ?? []) as Material[]).map(material => ({ material, category: materialCategory(material.title) }));
  const segment = store?.segment ?? "", mine = all.filter(item => segment && item.category.segments.includes(segment));
  const group = params.grupo === "meu-ramo" || Object.hasOwn(MATERIAL_GROUPS, params.grupo ?? "") ? params.grupo! : "";
  const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");
  const filtered = all.filter(item => (!group || (group === "meu-ramo" ? mine.includes(item) : item.category.group === group)) && (!kind || item.material.kind === kind) && (!q || normalize(`${item.material.title} ${item.material.description ?? ""}`).includes(normalize(q))));
  const pageSize = 12, page = Math.min(storeListPage(params.pagina), Math.max(1, Math.ceil(filtered.length / pageSize))), visible = filtered.slice((page - 1) * pageSize, page * pageSize);
  const sections = [...new Set(visible.map(item => item.category.name))].sort((a, b) => Number(visible.some(item => item.category.name === b && mine.includes(item))) - Number(visible.some(item => item.category.name === a && mine.includes(item))) || a.localeCompare(b, "pt-BR"));
  const bucket = client.storage.from("marketing-materials"), link = storeError ? null : publicStoreLink("ficha", store?.slug);
  const href = (next: number) => `/loja/materiais?${new URLSearchParams({ q, grupo: group, formato: kind, pagina: String(next) })}`;
  return <div className="page-content store-list-page store-complete store-materials ob-page lm-page">
    <header className="ob-hello om-rise"><div><StoreCrumb parent="Divulgação" href="/loja/divulgacao">Materiais</StoreCrumb><h1>Materiais de divulgação</h1><p>Escolha uma arte para baixar. A legenda inclui o link da ficha quando disponível.</p></div><div className="ob-acts">{canPrintLabels && <Link className="ob-btn" href="/loja/etiquetas">Etiquetas de preço</Link>}<Link className="ob-btn" href="/loja/divulgacao">Link e cartaz da ficha</Link></div></header>
    <section className="panel om-rise"><form method="get" className="store-filter-grid complete-filters"><label className="store-filter-field">Buscar material<input name="q" type="search" maxLength={100} defaultValue={q} placeholder="Título ou descrição…" /></label><label className="store-filter-field">Grupo<select name="grupo" defaultValue={group}><option value="">Todos os grupos</option><option value="meu-ramo">Do meu ramo</option>{Object.entries(MATERIAL_GROUPS).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label><label className="store-filter-field">Formato<select name="formato" defaultValue={kind}><option value="">Todos os formatos</option>{Object.entries(MATERIAL_KINDS).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label><div className="inline-actions"><button className="button-secondary" type="submit">Aplicar filtros</button>{(q || group || kind) && <Link className="button-secondary" href="/loja/materiais">Limpar filtros</Link>}</div></form>{!error && <p className="store-result-summary" role="status">{filtered.length} material(is) no filtro. {(count ?? 0) > all.length ? `Resultado parcial: busca nos ${all.length} mais recentes de ${count} disponíveis.` : `Busca nos ${all.length} materiais carregados, até 300.`}</p>}</section>
    {!link && <ErrorNote retry>O link da ficha e o ramo da loja não puderam ser confirmados. As legendas serão copiadas sem o link da loja; confira antes de publicar.</ErrorNote>}
    {error ? <ErrorNote retry>Não foi possível carregar os materiais de divulgação.</ErrorNote> : <>{!visible.length && <section className="ob-card">{q || group || kind
      ? <EmptyGuide title="Nenhum material neste filtro" text="Tente outra palavra, outro grupo ou outro formato." guide="materiais"><Link className="ob-btn is-dark" href="/loja/materiais">Limpar filtros</Link></EmptyGuide>
      : <EmptyGuide title="A biblioteca ainda está vazia" text="A CredMaisPay publica aqui posts, banners e cartazes para a sua loja. Enquanto isso, divulgue o link e o QR da ficha." guide="materiais" steps={[
        { label: "Divulgue o link da ficha online", hint: "QR code, WhatsApp e cartaz para imprimir", href: "/loja/divulgacao" },
        ...(canPrintLabels ? [{ label: "Imprima etiquetas com a parcela", hint: "O preço no crediário na prateleira", href: "/loja/etiquetas" }] : []),
        { label: "Peça um material para o seu ramo", hint: "Abra um chamado para a CredMaisPay", href: "/loja/suporte?novo=1#novo" },
      ]} />}</section>}{sections.map(name => <section key={name} className="complete-card-list om-rise"><h2>{name}</h2><div className="material-grid om-stagger">{visible.filter(item => item.category.name === name).map(({ material }) => <MaterialCard key={material.id} material={material} share={link ? `Faça sua ficha: ${link}` : undefined} url={bucket.getPublicUrl(material.object_path).data.publicUrl} downloadUrl={bucket.getPublicUrl(material.object_path, { download: downloadName(material) }).data.publicUrl} />)}</div></section>)}<ListPagination page={page} count={filtered.length} pageSize={pageSize} href={href} label="Páginas de materiais" /></>}
  </div>;
}
