import Link from "next/link";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { formatCpf } from "@/lib/ui/labels";

type Group = { reason: string; match_key: string; customers: { id: string; cpf: string; full_name: string; store_name: string }[] };

/** Records that look like the same person under different CPFs. Review only: nothing is merged. */
export default async function SimilarCustomersPage() {
  const { client } = await requireOperator();
  const { data, error } = await client.rpc("operator_similar_customers");
  const groups = (data ?? []) as Group[];
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Clientes</p><h1>Cadastros parecidos</h1><p>CPFs diferentes com o mesmo telefone, ou com o mesmo nome e data de nascimento. Pode ser parente dividindo telefone, erro de digitação ou tentativa de fraude: confira antes de aprovar.</p></div></div>
    {error && <ErrorNote retry>Não foi possível carregar a lista.</ErrorNote>}
    {!error && groups.length === 0 && <p className="empty-state">Nenhum cadastro parecido.</p>}
    <div className="grid gap-3">{groups.map((group) => <section key={`${group.reason}-${group.match_key}`} className="detail-card">
      <h2>{group.reason === "telefone" ? `Mesmo telefone: ${group.match_key}` : `Mesmo nome e nascimento: ${group.match_key}`}</h2>
      <ul className="action-list">{group.customers.map((row) => <li key={row.id} className="action-item"><div className="min-w-0"><Link className="row-title" href={`/operador/cpf/${row.cpf}`}>{row.full_name}</Link><small>CPF {formatCpf(row.cpf)} · {row.store_name}</small></div></li>)}</ul>
    </section>)}</div>
  </div>;
}
