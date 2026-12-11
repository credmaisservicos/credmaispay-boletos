import Link from "next/link";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { downloadName, MaterialCard, MATERIAL_KINDS, type Material } from "@/components/material-card";
import { ErrorNote } from "@/components/ui";
import { EmptyGuide } from "@/components/store/empty-guide";
import { ListPagination } from "@/components/list-pagination";
import "../loja-mais.css";
import "./materials.css";
import { PageHeader } from "@/components/chronicle/page-header";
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
  return <div className="chronicle-page chronicle-queue store-list-page materials-module">
    <PageHeader title="Materiais de divulgação" description="Baixe as artes e copie a legenda com o link da ficha da loja."
      lead={<StoreCrumb parent="Divulgação" href="/loja/divulgacao">Materiais</StoreCrumb>}
      actions={<>{canPrintLabels && <Link className="chronicle-button" href="/loja/etiquetas">Etiquetas de preço</Link>}<Link className="chronicle-button" href="/loja/divulgacao">Link e cartaz da ficha</Link></>} />
    <section className="queue-workspace"><ListToolbar action="/loja/materiais" label="Buscar material"
      search={{ name: "q", value: q, maxLength: 100, placeholder: "Título ou descrição" }}
      filterCount={[group, kind].filter(Boolean).length}
      filters={<>
        <label>Grupo<select name="grupo" defaultValue={group}><option value="">Todos os grupos</option><option value="meu-ramo">Do meu ramo</option>{Object.entries(MATERIAL_GROUPS).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
        <label>Formato<select name="formato" defaultValue={kind}><option value="">Todos os formatos</option>{Object.entries(MATERIAL_KINDS).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
      </>}
      clearHref={q || group || kind ? "/loja/materiais" : undefined} />{!error && <p className="store-result-summary" role="status">{filtered.length} material(is) no filtro. {(count ?? 0) > all.length ? `Resultado parcial: busca nos ${all.length} mais recentes de ${count} disponíveis.` : `Busca nos ${all.length} materiais carregados, até 300.`}</p>}</section>
    {!link && <ErrorNote retry>O link da ficha e o ramo da loja não puderam ser confirmados. As legendas serão copiadas sem o link da loja; confira antes de publicar.</ErrorNote>}
    {error ? <ErrorNote retry>Não foi possível carregar os materiais de divulgação.</ErrorNote> : <>{!visible.length && <section className="queue-empty">{q || group || kind
      ? <EmptyGuide title="Nenhum material neste filtro" text="Tente outra palavra, outro grupo ou outro formato." guide="materiais"><Link className="chronicle-button" data-primary href="/loja/materiais">Limpar filtros</Link></EmptyGuide>
      : <EmptyGuide title="A biblioteca ainda está vazia" text="A CredMaisPay publica aqui posts, banners e cartazes para a sua loja. Enquanto isso, divulgue o link e o QR da ficha." guide="materiais" steps={[
        { label: "Divulgue o link da ficha online", hint: "QR code, WhatsApp e cartaz para imprimir", href: "/loja/divulgacao" },
        ...(canPrintLabels ? [{ label: "Imprima etiquetas com a parcela", hint: "O preço no crediário na prateleira", href: "/loja/etiquetas" }] : []),
        { label: "Peça um material para o seu ramo", hint: "Abra um chamado para a CredMaisPay", href: "/loja/suporte?novo=1#novo" },
      ]} />}</section>}{sections.map(name => <section key={name} className="materials-group"><h2>{name}</h2><div className="materials-library">{visible.filter(item => item.category.name === name).map(({ material }) => <MaterialCard chronicle key={material.id} material={material} share={link ? `Faça sua ficha: ${link}` : undefined} url={bucket.getPublicUrl(material.object_path).data.publicUrl} downloadUrl={bucket.getPublicUrl(material.object_path, { download: downloadName(material) }).data.publicUrl} />)}</div></section>)}<ListPagination page={page} count={filtered.length} pageSize={pageSize} href={href} label="Páginas de materiais" /></>}
  </div>;
}
