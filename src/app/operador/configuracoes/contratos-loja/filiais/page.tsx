import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prepareStoreTermsBranch } from "@/app/actions/store-terms-branch";
import { AdminAlert, AdminBadge, AdminEmpty, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { storeTermsSourceSchema } from "@/lib/contracts/store-terms-publication";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import "./operator-terms-branches.css";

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
  return <AdminScreen width="readable">
    <AdminHeading title="Adesão de filiais" description={`Versão ${version}. Prepare os termos das filiais depois que a matriz aceitar esta versão.`} actions={<Link href={`${path}?versao=${publication.data}`} className="a2-button">Voltar à versão</Link>} />
    {query.resultado === "preparada" && <AdminAlert tone="success">Termo de Adesão e Anexo I disponíveis para a filial aceitar.</AdminAlert>}
    {query.erro === "dados" && <AdminAlert tone="danger">Confira os dados, as condições comerciais e os poderes do representante da filial.</AdminAlert>}
    {query.erro === "consulta" && <AdminAlert tone="danger">Não foi possível preparar a oferta. Tente novamente.</AdminAlert>}
    <AdminPanel title="Filiais do piloto" description="O termo só pode ser preparado quando a matriz aceitou a versão publicada e os poderes de representação estão confirmados.">
      {rows.error || !branches.success ? <AdminAlert tone="danger">Não foi possível consultar as filiais.</AdminAlert> : branches.data.length ? <ul className="a2-terms-branches">{branches.data.map((branch) => {
        const parentAccepted = branch.variables["unidade.credenciamento_versao"] === version;
        const eligible = parentAccepted && Boolean(branch.representation_id);
        return <li key={branch.store_id}>
          <div><strong>{branch.name}</strong><small>Matriz: {branch.variables["unidade.matriz"]}</small></div>
          {eligible ? <form action={prepareStoreTermsBranch}><input type="hidden" name="publication_id" value={publication.data} /><input type="hidden" name="store_id" value={branch.store_id} /><AdminSubmit>Preparar termo</AdminSubmit></form>
            : <div className="a2-terms-branch-state"><AdminBadge tone="warning">Pendente</AdminBadge><small>{parentAccepted ? "Poderes de representação pendentes." : "Aguardando o aceite desta versão pela matriz."}</small></div>}
        </li>;
      })}</ul> : <AdminEmpty title="Nenhuma filial aguardando" description="Não há filial com oferta pendente para esta versão." />}
    </AdminPanel>
  </AdminScreen>;
}
