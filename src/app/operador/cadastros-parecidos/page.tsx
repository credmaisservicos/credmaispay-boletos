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
    <div className="page-heading"><div><p className="eyebrow">Lojas</p><h1>Cadastros parecidos</h1><p>CPFs diferentes com o mesmo telefone, ou com o mesmo nome e data de nascimento. Pode ser parente dividindo telefone, erro de digitação ou tentativa de fraude: confira antes de aprovar.</p></div></div>
    {error && <ErrorNote retry>Não foi possível carregar a lista.</ErrorNote>}
    {!error && groups.length === 0 && <p className="empty-state">Nenhum cadastro parecido.</p>}
    {groups.length > 0 && <ul className="board-counts mb-4" aria-label="Resumo"><li><b>{groups.length}</b> grupo(s)</li><li><b>{groups.filter((group) => group.reason === "telefone").length}</b> pelo telefone</li><li><b>{groups.filter((group) => group.reason !== "telefone").length}</b> pelo nome e nascimento</li></ul>}
    <div className="compare-groups">{groups.map((group) => <section key={`${group.reason}-${group.match_key}`} className="panel compare-group">
      <div className="compare-head"><span className={`store-tag${group.reason === "telefone" ? " is-phone" : ""}`}>{group.reason === "telefone" ? "Mesmo telefone" : "Mesmo nome e nascimento"}</span><strong>{group.match_key}</strong></div>
      <div className="compare-cols" style={{ ["--cols" as string]: group.customers.length }}>{group.customers.map((row) => <article key={row.id}>
        <span className="store-initials">{row.full_name.split(/\s+/).filter(Boolean).slice(0, 2).map((word: string) => word[0]).join("").toUpperCase()}</span>
        <Link className="row-title" href={`/operador/cpf/${row.cpf}`}>{row.full_name}</Link>
        <dl><div><dt>CPF</dt><dd>{formatCpf(row.cpf)}</dd></div><div><dt>Loja</dt><dd>{row.store_name}</dd></div></dl>
        <span className="inline-actions"><Link className="button-secondary !min-h-8 !px-3" href={`/operador/cpf/${row.cpf}`}>Abrir ficha</Link><Link className="table-link" href={`/operador/consultas?documento=${row.cpf}#consultar`}>Consultar</Link></span>
      </article>)}</div>
      <p className="form-microcopy">Confira os documentos antes de aprovar uma nova ficha destes CPFs. Nada é unido automaticamente.</p>
    </section>)}</div>
  </div>;
}
