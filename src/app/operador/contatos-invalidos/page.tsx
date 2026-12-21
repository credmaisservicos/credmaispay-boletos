import Link from "next/link";
import { AdminAlert, AdminScreen } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { isLegacyImportedCustomerEmail } from "@/lib/customer/email";
import { telHref, whatsappHref } from "@/lib/operator/sales-customers-view";
import { formatCpf } from "@/lib/ui/labels";
import { maskPhone } from "@/lib/ui/masks";
import { cpfHref } from "@/lib/security/document-ref.mjs";

type Row = { customer_id: string; cpf: string; full_name: string; phone: string; email: string | null; store_name: string; problems: string[] };
const PROBLEMS: Record<string, string> = { telefone: "Telefone incompleto", celular: "Celular sem o 9", email: "Sem e-mail válido" };
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");

export default async function InvalidContactsPage({ searchParams }: { searchParams: Promise<{ q?: string; problema?: string }> }) {
  const { client } = await requireOperator();
  const [{ data, error }, params] = await Promise.all([client.rpc("operator_invalid_contacts"), searchParams]);
  const rows = (data ?? []) as Row[];
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const problem = typeof params.problema === "string" && Object.hasOwn(PROBLEMS, params.problema) ? params.problema : "";
  const term = normalize(query);
  const visible = rows.filter((row) => (!problem || row.problems.includes(problem)) && (!term || normalize(`${row.full_name} ${row.store_name}`).includes(term)));
  const byProblem = Object.entries(PROBLEMS).map(([key, label]) => ({ key, label, count: rows.filter((row) => row.problems.includes(key)).length }));
  const byStore = [...rows.reduce((map, row) => map.set(row.store_name, (map.get(row.store_name) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return <AdminScreen><div className="screen-head"><div className="titles"><h1>Contatos inválidos</h1><p className="lede">Clientes que a cobrança não alcança porque o telefone ou e-mail está errado. Corrija aqui e a cobrança volta a fluir.</p></div><div className="head-actions"><Link className="btn" href="/operador/clientes">Ver clientes</Link></div></div>
    {error && <div className="card card-pad"><AdminAlert tone="danger">Não foi possível carregar os contatos. Atualize a página para tentar novamente.</AdminAlert></div>}
    {!error && <><div className="metrics"><div className="metric"><span className="m-label">Cadastros com pendência</span><strong className="m-value">{rows.length}</strong><span className="m-note">{rows.length >= 500 ? "Exibindo o recorte mais recente de até 500" : "Telefone ou e-mail precisa de revisão"}</span></div>{byProblem.map((item) => <div className="metric" key={item.key}><span className="m-label">{item.label}</span><strong className="m-value">{item.count}</strong></div>)}</div>
    <div className="card"><div className="card-pad"><h2 className="section-title">Contatos para corrigir</h2><p className="section-sub">A lista reúne cadastros de clientes e suas lojas.</p><form className="toolbar" method="get"><label className="field"><span>Cliente ou loja</span><input className="input" id="invalid-contact-search" name="q" type="search" maxLength={100} defaultValue={query} placeholder="Digite um nome" /></label><label className="field"><span>Problema</span><select className="select" id="invalid-contact-problem" name="problema" defaultValue={problem}><option value="">Todos os problemas</option>{Object.entries(PROBLEMS).map(([key, label]) => <option value={key} key={key}>{label} ({rows.filter((row) => row.problems.includes(key)).length})</option>)}</select></label><button className="btn btn-primary" type="submit">Aplicar filtros</button>{(query || problem) && <Link className="btn" href="/operador/contatos-invalidos">Limpar</Link>}</form><p className="small muted">{visible.length} cadastro(s) correspondem aos filtros.</p></div>
      {visible.length === 0 ? <div className="empty"><h3>{rows.length === 0 ? "Nenhum contato inválido" : "Nenhum cadastro encontrado"}</h3><p>{rows.length === 0 ? "Os dados incompletos aparecerão aqui para conferência." : "Altere a busca ou o tipo de problema."}</p></div> : <div className="table-wrap"><table className="tbl"><thead><tr><th>Cliente / loja</th><th>Pendências</th><th>Telefone</th><th>E-mail</th><th className="r">Ações</th></tr></thead><tbody>{visible.map((row) => {
        const noEmail = !row.email || isLegacyImportedCustomerEmail(row.cpf, row.email);
        const call = !row.problems.includes("telefone") ? telHref(row.phone) : null;
        const whatsapp = !row.problems.includes("telefone") && !row.problems.includes("celular") ? whatsappHref(row.phone) : null;
        return <tr key={row.customer_id}><td><Link className="a2-text-link" href={cpfHref(row.cpf)}>{row.full_name}</Link><small>{formatCpf(row.cpf)} · {row.store_name}</small></td>
          <td>{row.problems.map((key) => <span className="badge b-orange" key={key}>{PROBLEMS[key] ?? key}</span>)}</td><td>{row.phone ? maskPhone(row.phone) : "—"}</td><td>{noEmail ? "Sem e-mail válido" : row.email}</td>
          <td><div className="row-actions"><Link className="btn btn-sm btn-primary" href={`/operador/clientes/${row.customer_id}/editar`}>Corrigir cadastro</Link>{call && <a className="btn btn-sm" href={call}>Ligar</a>}{whatsapp && <a className="btn btn-sm" href={whatsapp} target="_blank" rel="noreferrer">WhatsApp</a>}<Link className="btn btn-sm" href="/operador/suporte?novo=1#novo">Avisar loja</Link></div></td>
        </tr>;
      })}</tbody></table></div>}
    </div>{byStore.length > 0 && <div className="card card-pad" style={{ marginTop: 14 }}><h2 className="section-title">Lojas com mais pendências</h2><div className="table-wrap" style={{ marginTop: 10 }}><table className="tbl"><thead><tr><th>Loja</th><th className="r">Cadastros</th></tr></thead><tbody>{byStore.map(([store, count]) => <tr key={store}><td>{store}</td><td className="r strong">{count}</td></tr>)}</tbody></table></div></div>}</>}
  </AdminScreen>;
}
