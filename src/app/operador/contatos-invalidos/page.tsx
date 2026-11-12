import { maskPhone } from "@/lib/ui/masks";
import Link from "next/link";
import { SegmentBar } from "@/components/charts";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { formatCpf } from "@/lib/ui/labels";

type Row = { customer_id: string; cpf: string; full_name: string; phone: string; email: string; store_name: string; problems: string[] };
const PROBLEMS: Record<string, string> = { telefone: "Telefone incompleto", celular: "Celular sem o 9", email: "Sem e-mail válido" };

/** Customers that can't receive reminders or collection messages, so the store can update them. */
export default async function InvalidContactsPage() {
  const { client } = await requireOperator();
  const { data, error } = await client.rpc("operator_invalid_contacts");
  const rows = (data ?? []) as Row[];
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Lojas</p><h1>Contatos inválidos</h1><p>Clientes com telefone ou e-mail que não recebem lembretes nem cobrança. Peça à loja para atualizar na próxima visita.</p></div></div>
    {error && <ErrorNote retry>Não foi possível carregar a lista.</ErrorNote>}
    {!error && rows.length === 0 && <p className="empty-state">Nenhum contato inválido. Todos os clientes podem receber lembretes e cobrança.</p>}
    {rows.length >= 1000 && <p className="form-microcopy">Mostrando os primeiros 1000 clientes.</p>}
    {rows.length > 0 && <section className="panel mb-3"><SegmentBar title="O que impede o contato" caption={`${rows.length} cliente(s)`} parts={Object.entries(PROBLEMS).map(([key, label], index) => { const value = rows.filter((row) => row.problems.includes(key)).length; return { label, value, display: `${value} cliente(s)`, color: ["var(--chart-3)", "var(--chart-1)", "var(--chart-4)"][index] }; })} /></section>}
    {rows.length > 0 && <section className="panel"><div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[800px]">
      <thead><tr><th>Cliente</th><th>Loja</th><th>Telefone</th><th>E-mail</th><th>Problema</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.customer_id}>
        <td><Link className="row-title" href={`/operador/cpf/${row.cpf}`}>{row.full_name}</Link><small>{formatCpf(row.cpf)}</small>
          <small className="md:!hidden">{row.store_name} · {row.problems.map((problem) => PROBLEMS[problem] ?? problem).join(", ")}</small></td>
        <td>{row.store_name}</td><td>{row.phone ? maskPhone(row.phone) : "—"}</td><td>{row.email.endsWith("@cliente.invalid") ? "—" : row.email}</td>
        <td>{row.problems.map((problem) => <span key={problem} className="tag-pill">{PROBLEMS[problem] ?? problem}</span>)}</td>
        <td className="text-right"><span className="inline-actions !justify-end"><Link className="button-secondary !min-h-8 !px-3" href={`/operador/clientes/${row.customer_id}/editar`}>Corrigir</Link><Link className="table-link action-control" href="/operador/suporte#novo">Avisar a loja</Link></span></td>
      </tr>)}</tbody>
    </table></div></section>}
  </div>;
}
