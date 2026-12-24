import Link from "next/link";
import { deleteMaterial, deleteMaterialsBatch, retryMaterialCleanup } from "@/app/actions/admin-management";
import { setMaterialActive } from "@/app/actions/materials";
import { MaterialUpload } from "@/components/operator/material-upload";
import { AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { ErrorNote } from "@/components/ui";
import { downloadName, MATERIAL_KINDS } from "@/components/material-card";
import { requireOperator } from "@/lib/operator/context";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { positivePage } from "@/components/list-pagination";
import { PendingSubmit } from "@/components/pending-submit";

type Params = { erro?: string; novo?: string; tipo?: string; situacao?: string; q?: string; pagina?: string };
type Material = {
  id: string;
  title: string;
  description: string | null;
  kind: string;
  object_path: string;
  mime_type: string;
  caption: string | null;
  starts_on: string | null;
  ends_on: string | null;
  active: boolean;
  audience: string;
  segment: string | null;
  store_id: string | null;
  deletion_pending: boolean;
  created_at: string;
};
async function readAllRows<Row>(page: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: unknown }>) {
  const rows: Row[] = [];
  for (let from = 0; from < 20_000; from += 1000) {
    const result = await page(from, from + 999);
    if (result.error) return { data: rows, error: result.error, truncated: false };
    rows.push(...(result.data ?? []));
    if ((result.data ?? []).length < 1000) return { data: rows, error: null, truncated: false };
  }
  return { data: rows, error: null, truncated: true };
}

export default async function OperatorMaterialsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const kind = params.tipo && Object.hasOwn(MATERIAL_KINDS, params.tipo) ? params.tipo : "";
  const status = params.situacao === "ativos" || params.situacao === "desativados" ? params.situacao : "";
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 100).toLocaleLowerCase("pt-BR") : "";
  const page = positivePage(params.pagina),
    pageSize = 50;
  let gallery = client
    .from("marketing_materials")
    .select(
      "id, title, description, kind, object_path, mime_type, caption, starts_on, ends_on, active, audience, segment, store_id, deletion_pending, created_at",
      { count: "exact" },
    );
  if (kind) gallery = gallery.eq("kind", kind);
  if (status) gallery = gallery.eq("active", status === "ativos");
  if (search) gallery = gallery.regexIMatch("title", search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const [{ data, error, count }, { data: storeRows }, { data: cleanupRows }, { data: oldRows }] = await Promise.all([
    gallery
      .order("created_at", { ascending: false })
      .order("id")
      .range((page - 1) * pageSize, page * pageSize - 1),
    loadOperatorStoreOptions(client, "materials"),
    readAllRows<{ material_id: string }>((from, to) =>
      client.from("marketing_material_cleanup").select("material_id").order("material_id").range(from, to),
    ),
    readAllRows<{ id: string; audience: string; deletion_pending: boolean }>((from, to) =>
      client
        .from("marketing_materials")
        .select("id, audience, deletion_pending")
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
  ]);
  const materials = (data ?? []) as Material[];
  const stores = storeRows ?? [];
  const cleanupIds = new Set((cleanupRows ?? []).map((row) => row.material_id));
  const oldMaterialIds = (oldRows ?? []).filter((row) => row.audience === "all" && !row.deletion_pending).map((row) => row.id);
  const storeName = new Map(stores.map((store) => [store.id, store.name]));
  const bucket = client.storage.from("marketing-materials");
  const segments = Object.entries(STORE_SEGMENTS);
  const pages = Math.max(1, Math.ceil((count ?? materials.length) / pageSize));
  const href = (nextPage = 1) => {
    const query = new URLSearchParams();
    if (kind) query.set("tipo", kind);
    if (status) query.set("situacao", status);
    if (search) query.set("q", search);
    if (nextPage > 1) query.set("pagina", String(nextPage));
    return `/operador/materiais${query.size ? `?${query}` : ""}`;
  };
  const kindHref = (nextKind: string) => {
    const query = new URLSearchParams();
    if (nextKind) query.set("tipo", nextKind);
    if (status) query.set("situacao", status);
    if (search) query.set("q", search);
    return `/operador/materiais${query.size ? `?${query}` : ""}`;
  };
  const kindLabel = (kind: string) => MATERIAL_KINDS[kind as keyof typeof MATERIAL_KINDS] ?? kind;
  return (
    <AdminScreen>
      <AdminPanel className="is-pad">
        <form action="/operador/materiais" method="get" className="inline-actions" role="search">
          <label>
            Buscar
            <input name="q" defaultValue={search} placeholder="Título do material" />
          </label>
          <label>
            Tipo
            <select name="tipo" defaultValue={kind}>
              <option value="">Todos os tipos</option>
              {Object.entries(MATERIAL_KINDS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Situação
            <select name="situacao" defaultValue={status}>
              <option value="">Todas</option>
              <option value="ativos">Ativos</option>
              <option value="desativados">Desativados</option>
            </select>
          </label>
          <button className="btn btn-sm" type="submit">
            Aplicar filtros
          </button>
          {(kind || status || search) && (
            <Link className="btn btn-sm" href="/operador/materiais">
              Limpar
            </Link>
          )}
        </form>
        <nav className="tabs" aria-label="Tipos de material">
          <Link className={!kind ? "tab active" : "tab"} href={href()}>
            Todos
          </Link>
          {Object.entries(MATERIAL_KINDS).map(([key, label]) => (
            <Link key={key} className={kind === key ? "tab active" : "tab"} href={kindHref(key)}>
              {label}
            </Link>
          ))}
        </nav>
      </AdminPanel>
      <AdminHeading
        title="Materiais"
        description="Peças prontas para as lojas divulgarem o crediário. Publicar libera o download no painel da loja."
        actions={
          <>
            <Link className="btn btn-primary" href="/operador/materiais?novo=1">
              + Novo material
            </Link>
          </>
        }
      />
      {error && <ErrorNote retry>Não foi possível carregar os materiais.</ErrorNote>}
      {params.erro && <ErrorNote>Não foi possível salvar o material. Confira os dados e tente novamente.</ErrorNote>}
      {materials.length ? (
        <div className="material-grid">
          {materials.map((material) => {
            const status = material.active ? <span className="badge b-green">Publicado</span> : <span className="badge">Desativado</span>;
            const download = bucket.getPublicUrl(material.object_path, { download: downloadName(material) }).data.publicUrl;
            const color = material.active ? "#12366d" : "#e7ebf1";
            return (
              <article className="a2-panel is-flush" key={material.id}>
                <div className="material-art" style={{ background: color }}>
                  <strong>{material.title}</strong>
                  <div className="small" style={{ opacity: 0.85, fontWeight: 500 }}>
                    CredCompras
                  </div>
                </div>
                <div style={{ padding: "13px 15px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <span className="small muted">{kindLabel(material.kind)}</span>
                    {status}
                  </div>
                  <div className="small muted" style={{ marginTop: 5 }}>
                    {material.audience === "store"
                      ? `Só ${storeName.get(material.store_id ?? "") ?? "uma loja"}`
                      : material.audience === "segment"
                        ? `Segmento ${STORE_SEGMENTS[material.segment ?? ""] ?? material.segment ?? "—"}`
                        : "Todas as lojas"}
                  </div>
                  <div style={{ display: "flex", gap: 7, marginTop: 11, flexWrap: "wrap" }}>
                    <Link className="btn btn-sm" href={download}>
                      Baixar
                    </Link>
                    {material.active ? (
                      <form action={setMaterialActive}>
                        <input type="hidden" name="id" value={material.id} />
                        <input type="hidden" name="active" value="false" />
                        <button className="btn btn-sm" type="submit">
                          Desativar
                        </button>
                      </form>
                    ) : (
                      <form action={setMaterialActive}>
                        <input type="hidden" name="id" value={material.id} />
                        <input type="hidden" name="active" value="true" />
                        <button className="btn btn-sm btn-green" type="submit">
                          Publicar
                        </button>
                      </form>
                    )}
                    <details className="op-menu">
                      <summary className="btn btn-sm">Mais</summary>
                      <div className="menu">
                        <div className="menu-sep" />
                        <form action={deleteMaterial}>
                          <input type="hidden" name="id" value={material.id} />
                          <label>
                            Motivo
                            <input name="reason" required minLength={3} maxLength={300} />
                          </label>
                          <label>
                            <input type="checkbox" name="confirm" value="yes" required /> Confirmo a exclusão
                          </label>
                          <button className="danger" type="submit">
                            Excluir
                          </button>
                        </form>
                      </div>
                    </details>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <AdminPanel className="is-pad">
          <div className="empty">
            <h3>{page > 1 ? "Nenhum material nesta página" : "Nenhum material publicado"}</h3>
            <p>Publique o primeiro material para disponibilizá-lo às lojas.</p>
            {page > 1 ? (
              <Link className="btn" href={href()}>
                Voltar
              </Link>
            ) : (
              <Link className="btn btn-primary" href="/operador/materiais?novo=1">
                Novo material
              </Link>
            )}
          </div>
        </AdminPanel>
      )}
      {pages > 1 && (
        <div className="table-foot">
          <span>
            Página {page} de {pages}
          </span>
          {page > 1 && (
            <Link className="btn btn-sm" href={href()}>
              Voltar
            </Link>
          )}
        </div>
      )}
      {params.novo === "1" && (
        <>
          <Link className="overlay open" href="/operador/materiais" aria-label="Fechar" />
          <aside className="drawer open" role="dialog" aria-modal="true" aria-label="Novo material">
            <div className="drawer-head">
              <div>
                <h2>Novo material</h2>
                <p>Publique uma peça para as lojas.</p>
              </div>
              <Link href="/operador/materiais" aria-label="Fechar">
                ×
              </Link>
            </div>
            <div className="drawer-body">
              <MaterialUpload segments={segments} stores={stores} />
            </div>
          </aside>
        </>
      )}
      {cleanupIds.size > 0 && (
        <section className="a2-panel is-pad">
          <h2 className="section-title">Limpeza de arquivos pendente</h2>
          {[...cleanupIds].map((id) => (
            <form action={retryMaterialCleanup} key={id}>
              <input type="hidden" name="id" value={id} />
              <button className="btn btn-sm" type="submit">
                Tentar limpeza de arquivos
              </button>
            </form>
          ))}
        </section>
      )}
      {oldMaterialIds.length > 0 && (
        <section className="a2-panel is-pad">
          <h2 className="section-title">Remover materiais antigos</h2>
          <form action={deleteMaterialsBatch}>
            <div className="task-list">
              {oldMaterialIds.map((id) => (
                <label className="task-row" key={id}>
                  <input type="checkbox" name="ids" value={id} />
                  <span>Material antigo</span>
                </label>
              ))}
            </div>
            <input
              name="reason"
              required
              minLength={3}
              maxLength={300}
              defaultValue="Substituição do acervo geral por artes para óticas."
            />
            <label>
              <input type="checkbox" name="confirm" value="yes" required /> Confirmo a remoção dos materiais selecionados.
            </label>
            <PendingSubmit className="btn btn-primary">Remover materiais</PendingSubmit>
          </form>
        </section>
      )}
    </AdminScreen>
  );
}
