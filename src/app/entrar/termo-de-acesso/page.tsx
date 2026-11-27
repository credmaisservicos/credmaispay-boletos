import { redirect } from "next/navigation";
import { z } from "zod";
import { signOut } from "@/app/actions/auth";
import { acceptStoreAccessTerms } from "@/app/actions/store-access-terms";
import { getAccessContext } from "@/lib/auth/access";
import { isPreviewMode } from "@/lib/preview/client";
import { AuthCard } from "../auth-card";

const accessTerms = z.object({
  id: z.uuid(), version: z.string(), title: z.string(), store_id: z.uuid().nullable(), body: z.string(), sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

export default async function StoreAccessTermsPage({ searchParams }: { searchParams: Promise<{ unidade?: string; erro?: string }> }) {
  if (await isPreviewMode()) redirect("/inicio");
  const query = await searchParams;
  const unit = z.uuid().safeParse(query.unidade);
  const access = await getAccessContext(undefined, { allowPendingAccessTerms: true, activeTermsUnit: unit.success ? unit.data : undefined });
  if (!access) redirect("/entrar");
  if (!access.membership?.active && !access.operatorFunction) redirect("/acesso-negado");
  if (!access.operatorFunction && access.membership?.role !== "operator" && !access.membership?.store_id) redirect("/unidades");
  const { data, error } = await access.client.rpc("store_access_terms_context");
  if (!error && data === null && !query.erro) redirect("/inicio");
  const term = accessTerms.safeParse(data);
  return <AuthCard title="Termo de Responsabilidade de Acesso" description="Leia e confirme o termo para abrir o painel.">
    {query.erro === "aceite" && <p className="form-error" role="alert">Não foi possível confirmar o aceite. Confira a versão exibida e tente novamente.</p>}
    {error || !term.success ? <p className="form-error" role="alert">O termo está indisponível. Atualize a página ou tente novamente mais tarde.</p> : <>
      <details open><summary className="disclosure-button">Ler versão {term.data.version}</summary>
        <pre className="whitespace-pre-wrap break-words font-sans text-sm">{term.data.body}</pre>
      </details>
      <form action={acceptStoreAccessTerms} className="decision-form">
        <input type="hidden" name="unidade" value={term.data.store_id ?? ""} />
        <input type="hidden" name="documento" value={term.data.id} />
        <input type="hidden" name="sha256" value={term.data.sha256} />
        <label className="cancel-confirm"><input type="checkbox" name="aceite" value="sim" required /> Li e aceito o Termo de Responsabilidade de Acesso.</label>
        <div><button type="submit" className="button-primary">Aceitar e continuar</button></div>
      </form>
    </>}
    <form action={signOut}><button type="submit" className="button-secondary">Sair</button></form>
  </AuthCard>;
}
