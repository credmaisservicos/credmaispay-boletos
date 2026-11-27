import Link from "next/link";
import { z } from "zod";
import { linkCustomerSimilarity, reviewCustomerSimilarity } from "@/app/actions/sales-customers";
import { ConfirmAction } from "@/components/confirm-action";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { customerComparisonHref, SIMILARITY_LABELS } from "@/lib/operator/customer-similarity";
import { operatorCan } from "@/lib/operator/permissions";
import { isPreviewMode } from "@/lib/preview/client";
import { cpfHref } from "@/lib/security/document-ref.mjs";
import { formatCpf, formatDateTime } from "@/lib/ui/labels";
import "./cadastros-parecidos.css";

const path = "/operador/cadastros-parecidos";
const reasonSchema = z.enum(["telefone", "email", "endereco", "nome"]);
const groupSchema = z.object({ id: z.uuid(), reason: reasonSchema, people: z.number(), dismissed_at: z.string().nullable() });
const listingSchema = z.object({ page: z.number(), count: z.number(), pending: z.boolean(), items: z.array(groupSchema) });
const comparisonSchema = groupSchema.omit({ people: true }).extend({ revision: z.uuid(), page: z.number(), count: z.number(), items: z.array(z.object({
  id: z.uuid(), cpf: z.string(), full_name: z.string(), store_name: z.string(), subject: z.boolean(),
})) });
const errors: Record<string, string> = {
  permissao: "Analistas e administradores conferem cadastros parecidos.",
  separar: "Não foi possível registrar a revisão. Atualize a página e tente novamente.",
  vincular: "Não foi possível registrar o vínculo. Confira se os cadastros continuam no grupo.",
  "vinculo-duplicado": "Esses CPFs já estão vinculados como a mesma pessoa.",
};

type Params = { grupo?: string; solicitacao?: string; pagina?: string; resolvidos?: string; separado?: string; devolvido?: string; vinculado?: string; erro?: string };

export default async function SimilarCustomersPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client, membership } = await requireOperator();
  const [params, preview] = await Promise.all([searchParams, isPreviewMode()]);
  const canCredit = operatorCan(membership.operator_role, "credit");
  const group = z.uuid().safeParse(params.grupo);
  const application = z.uuid().safeParse(params.solicitacao);
  const applicationId = application.success ? application.data : undefined;
  const page = positivePage(params.pagina);
  const reviewed = params.resolvidos === "1";
  const result = !canCredit || preview ? null : group.success
    ? await client.rpc("operator_customer_similarity_comparison", { p_group_id: group.data, p_page: page, p_application_id: applicationId })
    : await client.rpc("operator_customer_similarity_groups", { p_page: page, p_dismissed: reviewed });
  const list = listingSchema.safeParse(result?.data);
  const comparison = comparisonSchema.safeParse(result?.data);
  const first = comparison.success ? comparison.data.items[0] : null;
  const listHref = (value: number) => `${path}?${new URLSearchParams({ ...(reviewed ? { resolvidos: "1" } : {}), pagina: String(value) })}`;

  return <div className="page-content ob-page cp-page">
    <header className="ob-hello"><div><h1>Cadastros parecidos</h1><p>Use os sinais para conferir os documentos. Pessoas diferentes podem compartilhar contatos ou endereço.</p></div>
      {group.success && <Link className="ob-btn" href={path}>Todos os grupos</Link>}</header>
    {params.separado && <p className="info-banner" role="status">Grupo marcado como pessoas diferentes.</p>}
    {params.devolvido && <p className="info-banner" role="status">Grupo devolvido à conferência.</p>}
    {params.vinculado && <p className="info-banner" role="status">Vínculo registrado. Os débitos de cada CPF ficam visíveis na análise do outro.</p>}
    {params.erro && <ErrorNote>{Object.hasOwn(errors, params.erro) ? errors[params.erro] : errors.separar}</ErrorNote>}
    {!canCredit ? <p className="ob-quiet">{errors.permissao}</p> : preview ? <p className="ob-quiet">Entre na conta da operação para conferir os sinais.</p>
      : result?.error ? <ErrorNote retry>Não foi possível consultar os sinais.</ErrorNote>
      : group.success ? !comparison.success ? <ErrorNote>Grupo indisponível. Ele pode ter mudado ou estar em atualização.</ErrorNote> : <>
        <section className="ob-card cp-group" aria-labelledby="similar-comparison-title">
          <div className="ob-head"><div><h2 id="similar-comparison-title">{SIMILARITY_LABELS[comparison.data.reason]}</h2>
            <p>{comparison.data.count} CPFs {comparison.data.dismissed_at && `· Revisado em ${formatDateTime(comparison.data.dismissed_at)}`}</p></div></div>
          <div className="cp-cols">{comparison.data.items.map((row) => <article className="cp-person" key={row.id}>
            {row.subject && <small>Solicitação atual</small>}
            <Link className="row-title" href={cpfHref(row.cpf)}>{row.full_name}</Link>
            <small>CPF {formatCpf(row.cpf)} · {row.store_name}</small>
            {!comparison.data.dismissed_at && first && first.id !== row.id && <div className="cp-acts"><ConfirmAction action={linkCustomerSimilarity}
              hidden={{ group_id: comparison.data.id, customer_id: first.id, other_customer_id: row.id }} confirmationName="confirmed"
              label={`Mesma pessoa que ${first.full_name.split(" ")[0]}`}
              warning={`Confira os documentos de ${first.full_name} e ${row.full_name} antes de vincular. Os débitos de cada CPF aparecem na análise do outro.`}
              confirmLabel="Conferi os documentos e confirmo que são da mesma pessoa" /></div>}
          </article>)}</div>
          {comparison.data.dismissed_at ? <form action={reviewCustomerSimilarity}><input type="hidden" name="group_id" value={comparison.data.id} />
            <input type="hidden" name="revision" value={comparison.data.revision} /><input type="hidden" name="undo" value="1" />
            <button className="ob-btn" type="submit">Devolver à conferência</button></form>
            : <ConfirmAction action={reviewCustomerSimilarity} hidden={{ group_id: comparison.data.id, revision: comparison.data.revision }} confirmationName="confirmed"
              label="São pessoas diferentes" warning="Marque a conferência deste grupo. Novos integrantes voltam a aparecer para revisão."
              confirmLabel="Conferi este grupo e confirmo que são pessoas diferentes" />}
        </section>
        <ListPagination page={comparison.data.page} count={comparison.data.count} pageSize={12}
          href={value => customerComparisonHref(comparison.data.id, applicationId, value)} label="Páginas do grupo" />
      </> : !list.success ? <ErrorNote retry>Não foi possível consultar a lista.</ErrorNote> : <>
        <FilterChips active={reviewed ? "revisados" : "ativos"} items={[
          { key: "ativos", label: "Para conferir", href: path }, { key: "revisados", label: "Pessoas diferentes", href: `${path}?resolvidos=1` },
        ]} />
        {list.data.pending && <p className="info-banner" role="status">O índice está sendo atualizado. Os grupos em atualização voltam depois da conferência dos dados.</p>}
        {list.data.items.length === 0 ? <p className="ob-ghost">Nenhum grupo neste filtro.</p> : <section className="ob-card">
          <ul className="ob-list">{list.data.items.map(item => <li key={item.id}><div className="ob-txt">
            <Link className="row-title" href={customerComparisonHref(item.id)}>{SIMILARITY_LABELS[item.reason]}</Link>
            <small>{item.people} CPFs{item.dismissed_at ? ` · Revisado em ${formatDateTime(item.dismissed_at)}` : ""}</small>
          </div></li>)}</ul>
        </section>}
        <ListPagination page={list.data.page} count={list.data.count} pageSize={20} href={listHref} label="Páginas de grupos" />
      </>}
  </div>;
}
