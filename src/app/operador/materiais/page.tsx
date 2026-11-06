import { ImagePlus } from "lucide-react";
import { updateMaterial } from "@/app/actions/operator-edits";
import { setMaterialActive } from "@/app/actions/materials";
import { ErrorNote } from "@/components/ui";
import { downloadName, MaterialCard, type Material } from "@/components/material-card";
import { MaterialUpload } from "@/components/operator/material-upload";
import { requireOperator } from "@/lib/operator/context";
import { STORE_SEGMENTS } from "@/lib/store/registration";

/** CredMaisPay publishes banners, posters, posts and promotions for the stores to advertise the crediário. */
export default async function OperatorMaterialsPage({ searchParams }: { searchParams: Promise<{ editado?: string; desativado?: string; reativado?: string; erro?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const [{ data, error }, { data: storeRows }] = await Promise.all([
    client.from("marketing_materials").select("id, title, description, kind, object_path, mime_type, caption, starts_on, ends_on, active, audience, segment, store_id, created_at").order("created_at", { ascending: false }).limit(200),
    client.from("stores").select("id, name").eq("active", true).not("slug", "like", "loja-teste-qa-%").order("name").limit(1000),
  ]);
  const materials = (data ?? []) as (Material & { store_id: string | null })[];
  const stores = storeRows ?? [];
  const storeName = new Map(stores.map((store) => [store.id, store.name]));
  const bucket = client.storage.from("marketing-materials");

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Lojas</p><h1>Materiais de divulgação</h1><p>Banners, cartazes, posts, stories, vídeos e promoções para as lojas anunciarem o crediário. As lojas recebem aviso e baixam no painel delas.</p></div></div>
    {params.editado && <div className="info-banner" role="status">Material atualizado.</div>}
    {params.desativado && <div className="info-banner" role="status">Material desativado. As lojas não o veem mais; você pode reativar quando quiser.</div>}
    {params.reativado && <div className="info-banner" role="status">Material reativado. Ele voltou para o painel das lojas.</div>}
    {params.erro === "ativar" && <ErrorNote>Não foi possível mudar este material. Atualize a página e tente de novo.</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível carregar os materiais.</ErrorNote>}
    {params.erro && params.erro !== "ativar" && <ErrorNote>Não foi possível salvar. Confira o título (3 a 120 caracteres), as datas (a final depois da inicial) e o público (escolha o segmento ou a loja).</ErrorNote>}
    <section className="detail-card">
      <div className="form-panel-heading"><span className="form-step"><ImagePlus size={15} /></span><div><h2>Novo material</h2><p>Os arquivos ficam públicos (são propaganda): não envie nada com dados de clientes.</p></div></div>
      <MaterialUpload segments={Object.entries(STORE_SEGMENTS)} stores={stores} />
    </section>
    <h2 className="section-title mt-4">Publicados</h2>
    {materials.length === 200 && <p className="form-microcopy">Mostrando os 200 materiais mais recentes.</p>}
    {error ? null : materials.length === 0 ? <p className="empty-state">Nenhum material publicado ainda. Envie o primeiro no formulário acima.</p> : <div className="material-grid">{materials.map((material) => <MaterialCard key={material.id} material={material}
      url={bucket.getPublicUrl(material.object_path).data.publicUrl}
      downloadUrl={bucket.getPublicUrl(material.object_path, { download: downloadName(material) }).data.publicUrl}
      footer={<div className="material-admin">
        <small>{material.audience === "segment" ? `Segmento ${STORE_SEGMENTS[material.segment ?? ""] ?? material.segment}` : material.audience === "store" ? `Só ${storeName.get(material.store_id ?? "") ?? "uma loja"}` : "Todas as lojas"}{material.active ? "" : " · desativado"}</small>
        <form action={setMaterialActive}><input type="hidden" name="id" value={material.id} /><input type="hidden" name="active" value={material.active ? "false" : "true"} /><button className="table-link" type="submit">{material.active ? "Tirar do painel das lojas" : "Voltar a mostrar às lojas"}</button></form>
        <details className="boleto-details"><summary className="cursor-pointer font-semibold text-brand disclosure-button">Editar</summary>
          <form action={updateMaterial} className="boleto-form">
            <input type="hidden" name="id" value={material.id} />
            <label>Título<input name="title" defaultValue={material.title} required minLength={3} maxLength={120} /></label>
            <label>Início (opcional)<input name="starts_on" type="date" defaultValue={material.starts_on ?? ""} /></label>
            <label>Fim (opcional)<input name="ends_on" type="date" defaultValue={material.ends_on ?? ""} /></label>
            <label>Para quem<select name="audience" defaultValue={material.audience ?? "all"}><option value="all">Todas as lojas</option><option value="segment">Um segmento</option><option value="store">Uma loja</option></select></label>
            <label>Segmento (se escolhido)<select name="segment" defaultValue={material.segment ?? ""}><option value="">—</option>{Object.entries(STORE_SEGMENTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label>Loja (se escolhida)<select name="store_id" defaultValue={material.store_id ?? ""}><option value="">—</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
            <button className="button-primary !min-h-9" type="submit">Salvar alterações</button>
          </form>
        </details>
      </div>} />)}</div>}
  </div>;
}
