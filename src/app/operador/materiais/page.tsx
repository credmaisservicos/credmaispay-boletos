import { ImagePlus } from "lucide-react";
import { deleteMaterial, retryMaterialCleanup } from "@/app/actions/admin-management";
import { MaterialEdit } from "@/components/operator/material-edit";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmAction } from "@/components/confirm-action";
import { setMaterialActive } from "@/app/actions/materials";
import { ErrorNote } from "@/components/ui";
import Link from "next/link";
import { downloadName, MATERIAL_KINDS, MaterialCard, type Material } from "@/components/material-card";
import { MaterialUpload } from "@/components/operator/material-upload";
import { requireOperator } from "@/lib/operator/context";
import { STORE_SEGMENTS } from "@/lib/store/registration";

/** CredMaisPay publishes banners, posters, posts and promotions for the stores to advertise the crediário. */
export default async function OperatorMaterialsPage({ searchParams }: { searchParams: Promise<{ editado?: string; desativado?: string; reativado?: string; excluido?: string; limpo?: string; erro?: string; tipo?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const [{ data, error }, { data: storeRows }, { data: cleanupRows }] = await Promise.all([
    client.from("marketing_materials").select("id, title, description, kind, object_path, mime_type, caption, starts_on, ends_on, active, audience, segment, store_id, deletion_pending, created_at").order("created_at", { ascending: false }).limit(200),
    client.from("stores").select("id, name").eq("active", true).not("slug", "like", "loja-teste-qa-%").order("name").limit(1000),
    client.from("marketing_material_cleanup").select("material_id"),
  ]);
  const allMaterials = (data ?? []) as (Material & { store_id: string | null; deletion_pending: boolean })[];
  const kind = params.tipo && params.tipo in MATERIAL_KINDS ? params.tipo : "";
  const materials = kind ? allMaterials.filter((material) => material.kind === kind) : allMaterials;
  const stores = storeRows ?? [];
  const cleanupIds = new Set((cleanupRows ?? []).map(row => row.material_id));
  const storeName = new Map(stores.map((store) => [store.id, store.name]));
  const bucket = client.storage.from("marketing-materials");

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Captação</p><h1>Materiais de divulgação</h1><p>Banners, cartazes, posts, stories, vídeos e promoções para as lojas anunciarem o crediário. As lojas recebem aviso e baixam no painel delas.</p></div></div>
    {params.excluido && <div className="info-banner" role="status">Publicação e arquivo removidos. O histórico foi preservado.</div>}
    {params.limpo && <div className="info-banner" role="status">Limpeza confirmada.</div>}
    {params.erro === "storage" && <ErrorNote>O arquivo ainda não teve a exclusão confirmada. A publicação em exclusão fica oculta. Envios interrompidos aguardam uma hora antes da limpeza; depois use Tentar limpeza de arquivos.</ErrorNote>}
    {params.editado && <div className="info-banner" role="status">Material atualizado.</div>}
    {params.desativado && <div className="info-banner" role="status">Material desativado. As lojas não o veem mais; você pode reativar quando quiser.</div>}
    {params.reativado && <div className="info-banner" role="status">Material reativado. Ele voltou para o painel das lojas.</div>}
    {params.erro === "ativar" && <ErrorNote>Não foi possível mudar este material. Atualize a página e tente de novo.</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível carregar os materiais.</ErrorNote>}
    {params.erro && params.erro !== "ativar" && params.erro !== "storage" && <ErrorNote>Não foi possível salvar. Confira o título (3 a 120 caracteres), as datas (a final depois da inicial) e o público (escolha o segmento ou a loja).</ErrorNote>}
    <section className="detail-card">
      <div className="form-panel-heading"><span className="form-step"><ImagePlus size={15} /></span><div><h2>Novo material</h2><p>Os arquivos ficam públicos (são propaganda): não envie nada com dados de clientes.</p></div></div>
      <MaterialUpload segments={Object.entries(STORE_SEGMENTS)} stores={stores} />
    </section>
    <div className="material-head"><h2 className="section-title">Publicados</h2><span>{allMaterials.filter((material) => material.active).length} no painel das lojas · {allMaterials.filter((material) => !material.active).length} desativado(s)</span></div>
    <nav className="chip-row !px-0 mb-3" aria-label="Tipo de material"><Link className="filter-chip" href="/operador/materiais" aria-current={!kind ? "true" : undefined}>Todos <span className="chip-count">{allMaterials.length}</span></Link>{Object.entries(MATERIAL_KINDS).map(([key, label]) => <Link key={key} className="filter-chip" href={`/operador/materiais?tipo=${key}`} aria-current={kind === key ? "true" : undefined}>{label} <span className="chip-count">{allMaterials.filter((material) => material.kind === key).length}</span></Link>)}</nav>
    {materials.length === 200 && <p className="form-microcopy">Mostrando os 200 materiais mais recentes.</p>}
    {error ? null : materials.length === 0 ? <p className="empty-state">Nenhum material publicado ainda. Envie o primeiro no formulário acima.</p> : <div className="material-grid">{materials.map((material) => <MaterialCard key={material.id} material={material}
      url={bucket.getPublicUrl(material.object_path).data.publicUrl}
      downloadUrl={bucket.getPublicUrl(material.object_path, { download: downloadName(material) }).data.publicUrl}
      footer={<div className="material-admin">
        <small>{material.audience === "segment" ? `Segmento ${STORE_SEGMENTS[material.segment ?? ""] ?? material.segment}` : material.audience === "store" ? `Só ${storeName.get(material.store_id ?? "") ?? "uma loja"}` : "Todas as lojas"}{material.active ? "" : " · desativado"}</small>
        <ActionMenu title={material.title}>
          {!material.deletion_pending && <MaterialEdit material={material} stores={stores} segments={Object.entries(STORE_SEGMENTS)} />}
          {cleanupIds.has(material.id) && <form action={retryMaterialCleanup}><input type="hidden" name="id" value={material.id} /><button className="button-secondary" type="submit">Tentar limpeza de arquivos</button></form>}
          {!material.deletion_pending && <form action={setMaterialActive}><input type="hidden" name="id" value={material.id} /><input type="hidden" name="active" value={material.active ? "false" : "true"} /><button className="table-link" type="submit">{material.active ? "Tirar do painel das lojas" : "Voltar a mostrar às lojas"}</button></form>}
          <ConfirmAction action={deleteMaterial} hidden={{ id: material.id }} label={material.deletion_pending ? "Concluir exclusão" : "Excluir publicação e arquivo"} warning="A publicação sai do painel e o arquivo público é removido do Storage. Cópias já baixadas ou em cache não podem ser recolhidas. O histórico é preservado." confirmLabel="Confirmo excluir a publicação e o arquivo">
            <label>Motivo<input name="reason" required minLength={3} maxLength={300} /></label><label><input type="checkbox" name="confirm" value="yes" required /> Confirmo a exclusão</label>
          </ConfirmAction>
        </ActionMenu>
      </div>} />)}</div>}
  </div>;
}
