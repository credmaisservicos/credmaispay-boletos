import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prepareStoreTermsBranch } from "@/app/actions/store-terms-branch";
import { SettingsSubmitButton } from "@/components/operator/settings-form";
import { storeTermsSourceSchema } from "@/lib/contracts/store-terms-publication";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";

const path = "/operador/configuracoes/contratos-loja";

export default async function StoreTermsBranchPage({ searchParams }: { searchParams: Promise<{ versao?: string; erro?: string; resultado?: string }> }) {
  const { client } = await requireOperatorPermission("admin");
  const query = await searchParams;
  const publication = z.uuid().safeParse(query.versao);
  if (!publication.success || await isPreviewMode()) redirect(path);
  const [release, rows] = await Promise.all([
    client.from("store_terms_publications").select("version").eq("id", publication.data).not("published_at", "is", null).maybeSingle(),
    client.rpc("store_terms_branch_sources", { p_id: publication.data }),
  ]);
  if (!release.data) redirect(path);
  const version = release.data.version;
  const branches = z.array(storeTermsSourceSchema).safeParse(rows.data);
  return <main className="page-content">
    <div className="page-heading"><div><h1>Adesão de filiais</h1><p>Versão {version}</p></div>
      <Link href={`${path}?versao=${publication.data}`} className="button-secondary">Voltar à versão</Link>
    </div>
    {query.resultado === "preparada" && <p className="info-banner" role="status">Termo de Adesão e Anexo I disponíveis para a filial aceitar.</p>}
    {query.erro === "dados" && <p className="form-error" role="alert">Confira os dados, as condições comerciais e os poderes do representante da filial.</p>}
    {query.erro === "consulta" && <p className="form-error" role="alert">Não foi possível preparar a oferta. Tente outra vez.</p>}
    <section className="detail-card">
      <h2>Filiais do piloto</h2>
      {rows.error || !branches.success ? <p className="form-error" role="alert">Não foi possível consultar as filiais.</p>
        : branches.data.length ? <ul className="is-list">{branches.data.map(branch => {
          const parentAccepted = branch.variables["unidade.credenciamento_versao"] === version;
          return <li className="action-item" key={branch.store_id}>
            <div><strong>{branch.name}</strong><small>{branch.variables["unidade.matriz"]}</small></div>
            {parentAccepted && branch.representation_id ? <form action={prepareStoreTermsBranch}>
              <input type="hidden" name="publication_id" value={publication.data} />
              <input type="hidden" name="store_id" value={branch.store_id} />
              <SettingsSubmitButton className="button-primary">Preparar termo</SettingsSubmitButton>
            </form> : <small>{parentAccepted ? "Poderes de representação pendentes." : "Aguardando o aceite desta versão pela Matriz."}</small>}
          </li>;
        })}</ul> : <p>Nenhuma filial com oferta pendente para a versão vigente.</p>}
    </section>
  </main>;
}
