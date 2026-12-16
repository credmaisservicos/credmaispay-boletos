import Link from "next/link";
import { z } from "zod";
import { linkCustomerSimilarity, reviewCustomerSimilarity } from "@/app/actions/sales-customers";
import { AdminAlert, AdminHeading, AdminPagination, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminConfirmAction } from "@/components/operator/admin-confirm-action";
import { requireOperator } from "@/lib/operator/context";
import { customerComparisonHref, SIMILARITY_LABELS } from "@/lib/operator/customer-similarity";
import { operatorCan } from "@/lib/operator/permissions";
import { isPreviewMode } from "@/lib/preview/client";
import { cpfHref } from "@/lib/security/document-ref.mjs";
import { formatCpf, formatDateTime } from "@/lib/ui/labels";
import "./operator-similarity.css";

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
  const page = typeof params.pagina === "string" && /^\d{1,7}$/.test(params.pagina) ? Math.max(1, Math.min(1_000_000, Number(params.pagina))) : 1;
  const reviewed = params.resolvidos === "1";
  const result = !canCredit || preview ? null : group.success
    ? await client.rpc("operator_customer_similarity_comparison", { p_group_id: group.data, p_page: page, p_application_id: applicationId })
    : await client.rpc("operator_customer_similarity_groups", { p_page: page, p_dismissed: reviewed });
  const list = listingSchema.safeParse(result?.data);
  const comparison = comparisonSchema.safeParse(result?.data);
  const first = comparison.success ? comparison.data.items[0] : null;
  const listHref = (value: number) => `${path}?${new URLSearchParams({ ...(reviewed ? { resolvidos: "1" } : {}), pagina: String(value) })}`;

  return <AdminScreen>
    <AdminHeading title="Cadastros semelhantes" description="Confira os documentos antes de decidir se há uma pessoa em comum." actions={group.success ? <Link className="a2-button" href={path}>Todos os grupos</Link> : undefined} />
    {params.separado && <AdminAlert tone="success">Grupo marcado como pessoas diferentes.</AdminAlert>}
    {params.devolvido && <AdminAlert>Grupo devolvido à conferência.</AdminAlert>}
    {params.vinculado && <AdminAlert tone="success">Vínculo registrado. Os débitos dos CPFs ficam visíveis na análise um do outro.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{Object.hasOwn(errors, params.erro) ? errors[params.erro] : errors.separar}</AdminAlert>}
    {!canCredit ? <AdminAlert tone="warning">{errors.permissao}</AdminAlert> : preview ? <AdminAlert>Entre na conta da operação para conferir os sinais.</AdminAlert>
      : result?.error ? <AdminAlert tone="danger">Não foi possível consultar os sinais. Atualize a página para tentar novamente.</AdminAlert>
      : group.success ? !comparison.success ? <AdminAlert tone="warning">Grupo indisponível. Ele pode ter mudado ou estar em atualização.</AdminAlert> : <>
        <AdminPanel title={SIMILARITY_LABELS[comparison.data.reason]} description={`${comparison.data.count} cadastros${comparison.data.dismissed_at ? ` · Revisado em ${formatDateTime(comparison.data.dismissed_at)}` : ""}`}>
          <div className="a2-sim-people">{comparison.data.items.map((row) => <article key={row.id}>
            {row.subject && <span className="a2-sim-current">Solicitação atual</span>}
            <Link className="a2-sim-name" href={cpfHref(row.cpf)}>{row.full_name}</Link>
            <p>CPF {formatCpf(row.cpf)} · {row.store_name}</p>
            {!comparison.data.dismissed_at && first && first.id !== row.id && <AdminConfirmAction action={linkCustomerSimilarity}
              hidden={{ group_id: comparison.data.id, customer_id: first.id, other_customer_id: row.id }}
              label={`Vincular à ficha de ${first.full_name.split(" ")[0]}`}
              warning={`Confira os documentos de ${first.full_name} e ${row.full_name}. Os débitos dos CPFs ficarão visíveis na análise um do outro.`}
              confirmLabel={`Conferi os documentos e confirmo que ${first.full_name} e ${row.full_name} são a mesma pessoa`} />}
          </article>)}</div>
          {comparison.data.dismissed_at
            ? <form action={reviewCustomerSimilarity} className="a2-sim-undo"><input type="hidden" name="group_id" value={comparison.data.id} /><input type="hidden" name="revision" value={comparison.data.revision} /><input type="hidden" name="undo" value="1" /><button className="a2-button" type="submit">Devolver à conferência</button></form>
            : <AdminConfirmAction action={reviewCustomerSimilarity} hidden={{ group_id: comparison.data.id, revision: comparison.data.revision }} label="Marcar como pessoas diferentes"
              warning="A revisão encerra este grupo. Se surgirem novos cadastros, o grupo volta para conferência."
              confirmLabel="Conferi este grupo e confirmei que são pessoas diferentes" />}
        </AdminPanel>
        <AdminPagination page={comparison.data.page} count={comparison.data.count} pageSize={12} href={(value) => customerComparisonHref(comparison.data.id, applicationId, value)} label="Páginas do grupo" />
      </> : !list.success ? <AdminAlert tone="danger">Não foi possível consultar a lista de grupos.</AdminAlert> : <>
        <AdminPanel title="Grupos para revisar" description="Um sinal em comum serve para orientar a conferência, não para confirmar identidade." actions={<nav className="a2-sim-tabs" aria-label="Situação"><Link href={path} aria-current={!reviewed ? "page" : undefined}>Para conferir</Link><Link href={`${path}?resolvidos=1`} aria-current={reviewed ? "page" : undefined}>Pessoas diferentes</Link></nav>}>
          {list.data.pending && <AdminAlert>O índice está sendo atualizado. Grupos pendentes aparecem após a conferência dos dados.</AdminAlert>}
          {list.data.items.length === 0 ? <div className="a2-empty"><strong>Nenhum grupo neste filtro</strong><p>Novos sinais de semelhança aparecerão aqui para revisão.</p></div> : <ul className="a2-sim-list">{list.data.items.map((item) => <li key={item.id}>
            <Link href={customerComparisonHref(item.id)}><strong>{SIMILARITY_LABELS[item.reason]}</strong><span>{item.people} CPFs{item.dismissed_at ? ` · Revisado em ${formatDateTime(item.dismissed_at)}` : ""}</span></Link>
          </li>)}</ul>}
        </AdminPanel>
        <AdminPagination page={list.data.page} count={list.data.count} pageSize={20} href={listHref} label="Páginas de grupos" />
      </>}
  </AdminScreen>;
}
