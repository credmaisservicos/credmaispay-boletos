import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { ImagePlus } from "lucide-react";
import { deleteMaterial, deleteMaterialsBatch, retryMaterialCleanup } from "@/app/actions/admin-management";
import { MaterialEdit } from "@/components/operator/material-edit";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmAction } from "@/components/confirm-action";
import { setMaterialActive } from "@/app/actions/materials";
import { ErrorNote } from "@/components/ui";
import { positivePage } from "@/components/list-pagination";
import { AdminHeading, AdminPagination, AdminScreen } from "@/components/operator/admin-ui";
import Link from "next/link";
import { downloadName, MATERIAL_KINDS } from "@/components/material-card";
import { MaterialUpload, OpticalMaterialBatchUpload } from "@/components/operator/material-upload";
import { PendingSubmit } from "@/components/pending-submit";
import { requireOperator } from "@/lib/operator/context";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { OperatorMaterialPreview } from "./operator-material-preview";
import "./operator-materials.css";

/** CredMaisPay publishes banners, posters, posts and promotions for the stores to advertise the crediário. */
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
    <AdminHeading eyebrow="Conteúdo para as lojas" title="Materiais de divulgação" description="Publique artes, campanhas e promoções para os painéis das lojas." actions={<div className="omt-heading-actions"><a className="a2-button is-secondary" href="#mt-opticas"><ImagePlus size={15} aria-hidden="true" /> Artes de ótica</a><a className="a2-button is-primary" href="#mt-novo">Publicar material</a></div>} />
    {storesError && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}
    <header className="ob-hello omt-legacy-heading">
      <div><p>Banners, cartazes, posts, stories, vídeos e promoções para as lojas anunciarem o crediário. As lojas recebem aviso e baixam no painel delas.</p><h1>Materiais de divulgação</h1></div>
      <div className="ob-acts"><a className="ob-btn is-dark" href="#mt-opticas"><ImagePlus size={15} aria-hidden="true" /> Publicar artes de ótica</a><a className="ob-btn" href="#mt-novo">Publicar material</a></div>
    </header>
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

    <section className="ob-card mt-bar om-rise" aria-label="Filtros da galeria">
      <div className="mt-count"><span className="ob-big">{activeCount == null ? "—" : activeCount}</span><span className="ob-label">no painel das lojas<br />{archivedCount ?? "—"} arquivado(s)</span></div>
      <form action="/operador/materiais" method="get" className="omt-toolbar"><label className="omt-search"><span className="sr-only">Buscar pelo título</span><input name="q" defaultValue={search} maxLength={100} placeholder="Buscar pelo título" /></label><label><span className="sr-only">Tipo</span><select name="tipo" defaultValue={kind}><option value="">Todos os tipos</option>{Object.entries(MATERIAL_KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label><span className="sr-only">Situação</span><select name="situacao" defaultValue={status}><option value="">Qualquer situação</option><option value="ativos">Publicados</option><option value="desativados">Arquivados</option></select></label><button className="a2-button is-primary" type="submit">Aplicar</button>{(search || kind || status) && <Link className="a2-button is-secondary" href="/operador/materiais">Limpar</Link>}</form>
      <nav className="omt-kinds" aria-label="Filtrar por tipo">{[{ key: "", label: "Todos", count: allCount }, ...Object.entries(MATERIAL_KINDS).map(([key, label]) => ({ key, label, count: kindCounts.get(key) }))].map(item => <Link key={item.key || "all"} href={href({ tipo: item.key })} aria-current={kind === item.key ? "page" : undefined}>{item.label}<span>{item.count ?? "—"}</span></Link>)}</nav>
    </section>
    {(countError || activeError || categoryCounts.some(result => result.error)) && <ErrorNote retry>Não foi possível carregar todos os totais de materiais.</ErrorNote>}
    {cleanupError && <ErrorNote retry>Não foi possível verificar a limpeza dos arquivos desta página.</ErrorNote>}

    {emptyPage ? <p className="ob-quiet">Nenhum material nesta página. <Link className="table-link" href={href({})}>Primeira página</Link></p>
      : error ? null : materials.length === 0 ? <div className="ob-card"><div className="ob-ghost">{allCount === 0 ? "Nenhum material publicado ainda. Envie o primeiro no formulário abaixo e as lojas recebem aviso." : "Nenhum material neste filtro. Tire um filtro para ver mais."}{allCount === 0 && <a className="ob-chip" href="#mt-novo">Ir para o formulário</a>}</div></div> : <div className="material-grid mt-grid om-stagger">{materials.map(material => <article className="omt-card" key={material.id}>
      <OperatorMaterialPreview material={material} url={bucket.getPublicUrl(material.object_path).data.publicUrl} downloadUrl={bucket.getPublicUrl(material.object_path, { download: downloadName(material) }).data.publicUrl} />
      <div className="omt-admin"><small>{material.audience === "segment" ? `Segmento ${STORE_SEGMENTS[material.segment ?? ""] ?? material.segment}` : material.audience === "store" ? `Só ${storeName.get(material.store_id ?? "") ?? "uma loja"}` : "Todas as lojas"}{material.active ? "" : " · arquivado"}</small><ActionMenu title={material.title}>
        {!material.deletion_pending && <MaterialEdit material={material} stores={stores} segments={Object.entries(STORE_SEGMENTS)} />}
        {cleanupIds.has(material.id) && <form action={retryMaterialCleanup}><input type="hidden" name="id" value={material.id} /><button className="a2-button is-secondary" type="submit">Tentar limpeza de arquivos</button></form>}
        {!material.deletion_pending && <form action={setMaterialActive}><input type="hidden" name="id" value={material.id} /><input type="hidden" name="active" value={material.active ? "false" : "true"} /><button className="a2-button is-secondary" type="submit">{material.active ? "Arquivar publicação" : "Voltar a publicar"}</button></form>}
        <ConfirmAction action={deleteMaterial} hidden={{ id: material.id }} label={material.deletion_pending ? "Concluir exclusão" : "Excluir publicação e arquivo"} warning="A publicação sai do painel e o arquivo é removido do armazenamento. Cópias baixadas não podem ser recolhidas; o histórico permanece." confirmLabel="Confirmo a exclusão"><label>Motivo<input name="reason" required minLength={3} maxLength={300} /></label><label><input type="checkbox" name="confirm" value="yes" required /> Confirmo a exclusão</label></ConfirmAction>
      </ActionMenu></div></article>)}</div>}
    {!emptyPage && !error && count != null && <AdminPagination page={page} count={count} pageSize={pageSize}
      href={(next) => href({ pagina: next })} label="Páginas da galeria de materiais" />}

    <section className="ob-card" id="mt-opticas" aria-labelledby="mt-opticas-title">
      <div className="ob-head"><div><h2 id="mt-opticas-title">Publicar artes de ótica em lote</h2><p>As artes serão visíveis apenas para as lojas de ótica. Arquivos iguais são descartados antes da publicação, e cada loja recebe um único aviso.</p></div></div>
      <OpticalMaterialBatchUpload />
    </section>

    {batchError ? <ErrorNote retry>Não foi possível carregar os materiais para remoção em lote.</ErrorNote> : oldMaterialIds.length > 0 && <details className="ob-card"><summary>Gerenciar materiais antigos</summary>
      <div className="ob-head"><div><h2>Remover materiais antigos</h2><p>Entre os 200 materiais mais recentes, {oldMaterialIds.length} destinados a todas as lojas podem ser removidos neste lote. A exclusão também remove os arquivos e preserva o histórico de auditoria.</p></div></div>
      <form action={deleteMaterialsBatch} className="decision-form">
        {oldMaterialIds.map((id) => <input key={id} type="hidden" name="id" value={id} />)}
        <div className="form-field"><label htmlFor="mt-delete-reason">Motivo da exclusão</label><input id="mt-delete-reason" name="reason" required minLength={3} maxLength={300} defaultValue="Substituição do acervo geral por artes para óticas." /></div>
        <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" required /> Confirmo a remoção dos {oldMaterialIds.length} materiais antigos para todas as lojas.</label>
        <PendingSubmit className="button-secondary button-danger !min-h-9" pendingLabel="Removendo materiais…">Remover materiais antigos</PendingSubmit>
      </form>
    </details>}

    <section className="ob-card" id="mt-novo" aria-labelledby="mt-new-title">
      <div className="ob-head"><div><h2 id="mt-new-title">Publicar novo material</h2><p>Os arquivos ficam públicos (são propaganda): não envie nada com dados de clientes.</p></div></div>
      <MaterialUpload segments={Object.entries(STORE_SEGMENTS)} stores={stores} />
    </section>
  </div></AdminScreen>;
}
