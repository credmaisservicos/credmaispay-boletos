import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import type { ReactNode } from "react";
import { ImagePlus } from "lucide-react";
import { deleteMaterial, deleteMaterialsBatch, retryMaterialCleanup } from "@/app/actions/admin-management";
import { MaterialEdit } from "@/components/operator/material-edit";
import { ConfirmAction } from "@/components/confirm-action";
import { setMaterialActive } from "@/app/actions/materials";
import { ErrorNote } from "@/components/ui";
import { positivePage } from "@/components/list-pagination";
import { AdminPanel, AdminPagination, AdminScreen } from "@/components/operator/admin-ui";
import Link from "next/link";
import { downloadName, MATERIAL_KINDS } from "@/components/material-card";
import { MaterialUpload, OpticalMaterialBatchUpload } from "@/components/operator/material-upload";
import { PendingSubmit } from "@/components/pending-submit";
import { requireOperator } from "@/lib/operator/context";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { OperatorMaterialPreview } from "./operator-material-preview";
import "./operator-materials.css";

const RedeHead = ({ title, description, eyebrow, actions }: { title: string; description?: ReactNode; eyebrow?: ReactNode; actions?: ReactNode }) => <header className="screen-head"><div className="titles">{eyebrow && <div className="small muted">{eyebrow}</div>}<h1>{title}</h1>{description && <p className="lede">{description}</p>}</div>{actions && <div className="head-actions">{actions}</div>}</header>;
const RedeMetric = ({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) => <article className="metric"><div className="m-label">{label}</div><div className="m-value">{value}</div>{note && <div className="m-note">{note}</div>}</article>;

/** CredCompras publishes banners, posters, posts and promotions for the stores to advertise the crediário. */
export default async function OperatorMaterialsPage({ searchParams }: { searchParams: Promise<{ editado?: string; desativado?: string; reativado?: string; excluido?: string; removidos?: string; limpo?: string; erro?: string; tipo?: string; situacao?: string; q?: string; pagina?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const kind = params.tipo && Object.hasOwn(MATERIAL_KINDS, params.tipo) ? params.tipo : "";
  const status = params.situacao === "ativos" || params.situacao === "desativados" ? params.situacao : "";
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 100).toLocaleLowerCase("pt-BR") : "";
  const page = positivePage(params.pagina), pageSize = 50;
  let gallery = client.from("marketing_materials")
    .select("id, title, description, kind, object_path, mime_type, caption, starts_on, ends_on, active, audience, segment, store_id, deletion_pending, created_at", { count: "exact" });
  if (kind) gallery = gallery.eq("kind", kind);
  if (status) gallery = gallery.eq("active", status === "ativos");
  if (search) gallery = gallery.regexIMatch("title", search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const countMaterials = () => client.from("marketing_materials").select("id", { count: "exact", head: true });
  const galleryPage = Promise.resolve(gallery.order("created_at", { ascending: false }).order("id").range((page - 1) * pageSize, page * pageSize - 1));
  const cleanup = galleryPage.then(async ({ data }) => {
    if (!data?.length) return { data: [], error: null };
    const { data: rows, error } = await client.from("marketing_material_cleanup").select("material_id").in("material_id", data.map(material => material.id));
    return { data: rows, error };
  });
  const [{ data, count, error }, { data: storeRows, error: storesError }, { data: oldRows, error: batchError },
    { count: allCount, error: countError }, { count: activeCount, error: activeError }, categoryCounts,
    { data: cleanupRows, error: cleanupError }] = await Promise.all([
    galleryPage,
    loadOperatorStoreOptions(client, "materials"),
    // Keep the destructive action scoped to the recent batch, regardless of gallery filters or page.
    client.from("marketing_materials").select("id, audience, deletion_pending").order("created_at", { ascending: false }).limit(200),
    countMaterials(),
    countMaterials().eq("active", true),
    Promise.all(Object.keys(MATERIAL_KINDS).map(async (key) => ({ key, ...await countMaterials().eq("kind", key) }))),
    cleanup,
  ]);
  const materials = data ?? [];
  const oldMaterialIds = (oldRows ?? []).filter((material) => material.audience === "all" && !material.deletion_pending).map((material) => material.id);
  const kindCounts = new Map(categoryCounts.map(result => [result.key, result.count]));
  const archivedCount = allCount != null && activeCount != null && allCount >= activeCount ? allCount - activeCount : null;
  const emptyPage = page > 1 && (error?.code === "PGRST103" || (!error && !materials.length));
  const stores = storeRows ?? [];
  const cleanupIds = new Set((cleanupRows ?? []).map(row => row.material_id));
  const storeName = new Map(stores.map((store) => [store.id, store.name]));
  const bucket = client.storage.from("marketing-materials");

  const href = (next: { tipo?: string; situacao?: string; pagina?: number }) => {
    const query = new URLSearchParams({ ...((next.tipo ?? kind) ? { tipo: next.tipo ?? kind } : {}), ...((next.situacao ?? status) ? { situacao: next.situacao ?? status } : {}), ...(search ? { q: search } : {}) });
    if (next.pagina && next.pagina > 1) query.set("pagina", String(next.pagina));
    return `/operador/materiais${query.size ? `?${query}` : ""}`;
  };

  return <AdminScreen><div className="omt-page">
    <RedeHead eyebrow="Conteúdo para as lojas" title="Materiais de divulgação" description="Publique artes, campanhas e promoções para os painéis das lojas." actions={<div className="head-actions"><a className="btn" href="#mt-opticas"><ImagePlus size={15} aria-hidden="true" /> Artes de ótica</a><a className="btn btn-primary" href="#mt-novo">Publicar material</a></div>} />
    {storesError && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}
    {params.excluido && <div className="info-banner" role="status">Publicação e arquivo removidos. O histórico foi preservado.</div>}
    {params.removidos && <div className="info-banner" role="status">{params.removidos} materiais antigos removidos. O histórico de exclusão foi preservado.</div>}
    {params.erro === "exclusao-lote" && <ErrorNote>Parte dos materiais foi removida; os demais ficaram ocultos enquanto a limpeza termina. Atualize a página e use “Tentar limpeza de arquivos” nos itens pendentes.</ErrorNote>}
    {params.limpo && <div className="info-banner" role="status">Limpeza confirmada.</div>}
    {params.erro === "storage" && <ErrorNote>O arquivo ainda não teve a exclusão confirmada. A publicação em exclusão fica oculta. Envios interrompidos aguardam uma hora antes da limpeza; depois use Tentar limpeza de arquivos.</ErrorNote>}
    {params.editado && <div className="info-banner" role="status">Material atualizado.</div>}
    {params.desativado && <div className="info-banner" role="status">Material arquivado. As lojas não o veem mais; você pode voltar a publicar quando quiser.</div>}
    {params.reativado && <div className="info-banner" role="status">Material publicado de novo. Ele voltou para o painel das lojas.</div>}
    {params.erro === "ativar" && <ErrorNote>Não foi possível mudar este material. Atualize a página e tente de novo.</ErrorNote>}
    {error && !emptyPage && <ErrorNote retry>Não foi possível carregar os materiais.</ErrorNote>}
    {params.erro && params.erro !== "ativar" && params.erro !== "storage" && params.erro !== "exclusao-lote" && <ErrorNote>Não foi possível salvar. Confira o título (3 a 120 caracteres), as datas (a final depois da inicial) e o público (escolha o segmento ou a loja).</ErrorNote>}

    <section className="card" aria-label="Filtros da galeria">
      <RedeMetric label="Publicados" value={activeCount ?? "—"} note={`${archivedCount ?? "—"} arquivado(s)`} />
      <form action="/operador/materiais" method="get" className="toolbar"><label className="search-box"><span className="sr-only">Buscar pelo título</span><input className="input" name="q" defaultValue={search} maxLength={100} placeholder="Buscar pelo título" /></label><label><span className="sr-only">Tipo</span><select className="select" name="tipo" defaultValue={kind}><option value="">Todos os tipos</option>{Object.entries(MATERIAL_KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label><span className="sr-only">Situação</span><select className="select" name="situacao" defaultValue={status}><option value="">Qualquer situação</option><option value="ativos">Publicados</option><option value="desativados">Arquivados</option></select></label><button className="btn btn-primary" type="submit">Aplicar</button>{(search || kind || status) && <Link className="btn" href="/operador/materiais">Limpar</Link>}</form>
      <nav className="omt-kinds" aria-label="Filtrar por tipo">{[{ key: "", label: "Todos", count: allCount }, ...Object.entries(MATERIAL_KINDS).map(([key, label]) => ({ key, label, count: kindCounts.get(key) }))].map(item => <Link key={item.key || "all"} href={href({ tipo: item.key })} aria-current={kind === item.key ? "page" : undefined}>{item.label}<span>{item.count ?? "—"}</span></Link>)}</nav>
    </section>
    {(countError || activeError || categoryCounts.some(result => result.error)) && <ErrorNote retry>Não foi possível carregar todos os totais de materiais.</ErrorNote>}
    {cleanupError && <ErrorNote retry>Não foi possível verificar a limpeza dos arquivos desta página.</ErrorNote>}

    {emptyPage ? <div className="empty"><h3>Nenhum material nesta página</h3><Link className="btn" href={href({})}>Voltar à primeira página</Link></div>
      : error ? null : materials.length === 0 ? <div className="empty"><h3>{allCount === 0 ? "Nenhum material publicado" : "Nenhum material neste filtro"}</h3><p>{allCount === 0 ? "Publique o primeiro material para disponibilizá-lo às lojas." : "Remova um filtro para ver outros materiais."}</p><a className="btn btn-primary" href="#mt-novo">Publicar material</a></div> : <div className="material-grid mt-grid om-stagger">{materials.map(material => <article className="card" key={material.id}>
      <OperatorMaterialPreview material={material} url={bucket.getPublicUrl(material.object_path).data.publicUrl} downloadUrl={bucket.getPublicUrl(material.object_path, { download: downloadName(material) }).data.publicUrl} />
      <div className="omt-admin"><small>{material.audience === "segment" ? `Segmento ${STORE_SEGMENTS[material.segment ?? ""] ?? material.segment}` : material.audience === "store" ? `Só ${storeName.get(material.store_id ?? "") ?? "uma loja"}` : "Todas as lojas"}{material.active ? "" : " · arquivado"}</small><details className="omt-menu"><summary className="a2-button is-secondary">Ações</summary><div className="omt-menu-content">
        {!material.deletion_pending && <MaterialEdit material={material} stores={stores} segments={Object.entries(STORE_SEGMENTS)} />}
        {cleanupIds.has(material.id) && <form action={retryMaterialCleanup}><input type="hidden" name="id" value={material.id} /><button className="a2-button is-secondary" type="submit">Tentar limpeza de arquivos</button></form>}
        {!material.deletion_pending && <form action={setMaterialActive}><input type="hidden" name="id" value={material.id} /><input type="hidden" name="active" value={material.active ? "false" : "true"} /><button className="a2-button is-secondary" type="submit">{material.active ? "Arquivar publicação" : "Voltar a publicar"}</button></form>}
        <ConfirmAction action={deleteMaterial} hidden={{ id: material.id }} label={material.deletion_pending ? "Concluir exclusão" : "Excluir publicação e arquivo"} warning="A publicação sai do painel e o arquivo é removido do armazenamento. Cópias baixadas não podem ser recolhidas; o histórico permanece." confirmLabel="Confirmo a exclusão"><label>Motivo<input name="reason" required minLength={3} maxLength={300} /></label><label><input type="checkbox" name="confirm" value="yes" required /> Confirmo a exclusão</label></ConfirmAction>
      </div></details></div></article>)}</div>}
    {!emptyPage && !error && count != null && <AdminPagination page={page} count={count} pageSize={pageSize}
      href={(next) => href({ pagina: next })} label="Páginas da galeria de materiais" />}

    <div id="mt-opticas"><AdminPanel title="Publicar artes de ótica em lote" description="As artes serão visíveis apenas para as lojas de ótica. Arquivos iguais são descartados antes da publicação, e cada loja recebe um único aviso." className="omt-panel">
      <OpticalMaterialBatchUpload />
    </AdminPanel></div>

    {batchError ? <ErrorNote retry>Não foi possível carregar os materiais para remoção em lote.</ErrorNote> : oldMaterialIds.length > 0 && <details className="omt-panel omt-batch"><summary>Gerenciar materiais antigos</summary>
      <header><h2>Remover materiais antigos</h2><p>Entre os 200 materiais mais recentes, {oldMaterialIds.length} destinados a todas as lojas podem ser removidos neste lote. A exclusão também remove os arquivos e preserva o histórico de auditoria.</p></header>
      <form action={deleteMaterialsBatch} className="omt-batch-form">
        {oldMaterialIds.map((id) => <input key={id} type="hidden" name="id" value={id} />)}
        <div className="form-field"><label htmlFor="mt-delete-reason">Motivo da exclusão</label><input id="mt-delete-reason" name="reason" required minLength={3} maxLength={300} defaultValue="Substituição do acervo geral por artes para óticas." /></div>
        <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" required /> Confirmo a remoção dos {oldMaterialIds.length} materiais antigos para todas as lojas.</label>
        <PendingSubmit className="a2-button is-danger" pendingLabel="Removendo materiais…">Remover materiais antigos</PendingSubmit>
      </form>
    </details>}

    <div id="mt-novo"><AdminPanel title="Publicar novo material" description="Os arquivos são públicos, pois são peças de propaganda. Não envie dados de clientes." className="omt-panel">
      <MaterialUpload segments={Object.entries(STORE_SEGMENTS)} stores={stores} />
    </AdminPanel></div>
  </div></AdminScreen>;
}
