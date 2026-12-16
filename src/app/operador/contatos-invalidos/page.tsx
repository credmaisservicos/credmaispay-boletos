import Link from "next/link";
import { AdminAlert, AdminBadge, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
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
  return <AdminScreen>
    <AdminHeading eyebrow="Clientes · Qualidade cadastral" title="Contatos para corrigir" description="Cadastros cujos dados podem impedir lembretes e mensagens de cobrança." actions={<Link className="a2-button" href="/operador/clientes">Ver clientes</Link>} />
    {error && <AdminAlert tone="danger">Não foi possível carregar os contatos. Atualize a página para tentar novamente.</AdminAlert>}
    {!error && <AdminMetrics><AdminMetric label="Cadastros com pendência" value={String(rows.length)} hint={rows.length >= 500 ? "Exibindo o recorte mais recente de até 500" : "Telefone ou e-mail precisa de revisão"} />{byProblem.map((item) => <AdminMetric key={item.key} label={item.label} value={String(item.count)} />)}</AdminMetrics>}
    {!error && <AdminPanel title="Buscar e filtrar" description="A lista reúne cadastros de clientes e suas lojas.">
      <form className="a2-filter-form" method="get">
        <label className="a2-field" htmlFor="invalid-contact-search"><span>Cliente ou loja</span><input id="invalid-contact-search" name="q" type="search" maxLength={100} defaultValue={query} placeholder="Digite um nome" /></label>
        <label className="a2-field" htmlFor="invalid-contact-problem"><span>Problema</span><select id="invalid-contact-problem" name="problema" defaultValue={problem}><option value="">Todos os problemas</option>{Object.entries(PROBLEMS).map(([key, label]) => <option value={key} key={key}>{label} ({rows.filter((row) => row.problems.includes(key)).length})</option>)}</select></label>
        <button className="a2-button is-primary" type="submit">Aplicar filtros</button>{(query || problem) && <Link className="a2-button" href="/operador/contatos-invalidos">Limpar</Link>}
      </form>
      <p className="a2-muted">{visible.length} cadastro(s) correspondem aos filtros.</p>
    </AdminPanel>}
    {!error && <AdminPanel title="Cadastros" description="Atualize as informações com a loja e confirme os dados antes de salvar.">
      {visible.length === 0 ? <AdminEmpty title={rows.length === 0 ? "Nenhum contato inválido" : "Nenhum cadastro encontrado"} description={rows.length === 0 ? "Os dados incompletos aparecerão aqui para conferência." : "Altere a busca ou o tipo de problema."} /> : <AdminTable label="Clientes com telefone ou e-mail inválido"><thead><tr><th>Cliente / loja</th><th>Pendências</th><th>Telefone</th><th>E-mail</th><th>Ações</th></tr></thead><tbody>{visible.map((row) => {
        const noEmail = !row.email || isLegacyImportedCustomerEmail(row.cpf, row.email);
        const call = !row.problems.includes("telefone") ? telHref(row.phone) : null;
        const whatsapp = !row.problems.includes("telefone") && !row.problems.includes("celular") ? whatsappHref(row.phone) : null;
        return <tr key={row.customer_id}><td><Link className="a2-text-link" href={cpfHref(row.cpf)}>{row.full_name}</Link><small>{formatCpf(row.cpf)} · {row.store_name}</small></td>
          <td>{row.problems.map((key) => <AdminBadge key={key} tone="warning">{PROBLEMS[key] ?? key}</AdminBadge>)}</td><td>{row.phone ? maskPhone(row.phone) : "—"}</td><td>{noEmail ? "Sem e-mail válido" : row.email}</td>
          <td><div className="a2-action-links"><Link className="a2-text-link" href={`/operador/clientes/${row.customer_id}/editar`}>Corrigir cadastro</Link>{call && <a className="a2-text-link" href={call}>Ligar</a>}{whatsapp && <a className="a2-text-link" href={whatsapp} target="_blank" rel="noreferrer">WhatsApp</a>}<Link className="a2-text-link" href="/operador/suporte?novo=1#novo">Avisar loja</Link></div></td>
        </tr>;
      })}</tbody></AdminTable>}
    </AdminPanel>}
    {!error && byStore.length > 0 && <AdminPanel title="Lojas com mais pendências">{<AdminTable label="Lojas com mais cadastros para corrigir"><thead><tr><th>Loja</th><th>Cadastros</th></tr></thead><tbody>{byStore.map(([store, count]) => <tr key={store}><td>{store}</td><td>{count}</td></tr>)}</tbody></AdminTable>}</AdminPanel>}
  </AdminScreen>;
}
