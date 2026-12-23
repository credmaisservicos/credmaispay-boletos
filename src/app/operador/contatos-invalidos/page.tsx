import Link from "next/link";
import { requireOperator } from "@/lib/operator/context";
import { isLegacyImportedCustomerEmail } from "@/lib/customer/email";
import { telHref, whatsappHref } from "@/lib/operator/sales-customers-view";
import { maskPhone } from "@/lib/ui/masks";
import { cpfHref } from "@/lib/security/document-ref.mjs";
import { Icon } from "@/components/op/icon";
import { AdminHeading } from "@/components/operator/admin-ui";

type Row = {
  customer_id: string;
  cpf: string;
  full_name: string;
  phone: string;
  email: string | null;
  store_name: string;
  problems: string[];
};
const PROBLEMS: Record<string, string> = { telefone: "Telefone incompleto", celular: "Celular sem o 9", email: "Sem e-mail válido" };
const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");

export default async function InvalidContactsPage({ searchParams }: { searchParams: Promise<{ q?: string; problema?: string }> }) {
  const { client } = await requireOperator();
  const [{ data, error }, params] = await Promise.all([client.rpc("operator_invalid_contacts"), searchParams]);
  const rows = (data ?? []) as Row[];
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const problem = typeof params.problema === "string" && Object.hasOwn(PROBLEMS, params.problema) ? params.problema : "";
  const term = normalize(query);
  const visible = rows.filter(
    (row) => (!problem || row.problems.includes(problem)) && (!term || normalize(`${row.full_name} ${row.store_name}`).includes(term)),
  );

  return (
    <>
      <AdminHeading
        title="Contatos inválidos"
        description="Clientes que a cobrança não alcança porque o telefone ou e-mail está errado. Corrija aqui e a cobrança volta a fluir."
        actions={
          <>
            <Link className="btn" href="/operador/clientes">
              Ver clientes
            </Link>
          </>
        }
      />
      <div className="card">
        <div className="toolbar">
          <form className="search-box" method="get">
            <Icon name="search" size={15} />
            <input
              className="input"
              name="q"
              type="search"
              defaultValue={query}
              placeholder="Cliente ou loja"
              aria-label="Buscar contato"
            />
            <select className="select" name="problema" defaultValue={problem} aria-label="Filtrar problema">
              <option value="">Todos os problemas</option>
              {Object.entries(PROBLEMS).map(([key, label]) => (
                <option value={key} key={key}>
                  {label}
                </option>
              ))}
            </select>
            <button className="btn btn-sm" type="submit">
              Buscar
            </button>
          </form>
        </div>
        {error ? (
          <div className="empty">
            <div className="e-icon">
              <Icon name="phone" size={26} />
            </div>
            <h3>Não foi possível carregar os contatos</h3>
            <p>Atualize para tentar novamente.</p>
          </div>
        ) : !visible.length ? (
          <div className="empty">
            <div className="e-icon">
              <Icon name="checkCircle" size={26} />
            </div>
            <h3>{rows.length ? "Nenhum cadastro encontrado" : "Todos os contatos válidos"}</h3>
            <p>
              {rows.length
                ? "Altere a busca ou o tipo de problema."
                : "Quando um envio falhar por contato errado, o cliente aparece aqui para correção."}
            </p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <caption className="screen-reader-only">Contatos para corrigir</caption>
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Contato atual</th>
                  <th>Problema</th>
                  <th>Desde</th>
                  <th className="r">Ação</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => {
                  const noEmail = !row.email || isLegacyImportedCustomerEmail(row.cpf, row.email);
                  const call = !row.problems.includes("telefone") ? telHref(row.phone) : null;
                  const whatsapp = !row.problems.includes("telefone") && !row.problems.includes("celular") ? whatsappHref(row.phone) : null;
                  return (
                    <tr key={row.customer_id}>
                      <td>
                        <Link className="cell-main" href={cpfHref(row.cpf)}>
                          {row.full_name}
                        </Link>
                        <div className="cell-sub">{row.store_name}</div>
                      </td>
                      <td>{row.phone ? maskPhone(row.phone) : (row.email ?? "—")}</td>
                      <td>
                        {row.problems.map((key) => (
                          <span className="badge b-red" key={key}>
                            {PROBLEMS[key] ?? key}
                          </span>
                        ))}
                      </td>
                      <td>—</td>
                      <td className="r">
                        <div className="row-actions">
                          <Link className="btn btn-sm btn-primary" href={`/operador/clientes/${row.customer_id}/editar`}>
                            Corrigir contato
                          </Link>
                          {call && (
                            <a className="btn btn-sm" href={call}>
                              Ligar
                            </a>
                          )}
                          {whatsapp && (
                            <a className="btn btn-sm" href={whatsapp} target="_blank" rel="noreferrer">
                              WhatsApp
                            </a>
                          )}
                          <details className="op-menu">
                            <summary className="btn btn-sm">
                              Mais <Icon name="chevD" size={13} />
                            </summary>
                            <div className="menu">
                              <Link href={`/operador/clientes/${row.customer_id}/editar`}>Editar cadastro</Link>
                              {noEmail && <span className="small muted">Sem e-mail válido</span>}
                            </div>
                          </details>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
