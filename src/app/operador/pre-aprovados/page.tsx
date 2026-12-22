import { cpfHref, searchTerm } from "@/lib/security/document-ref.mjs";
import Link from "next/link";
import { grantPreapproval, revokePreapproval } from "@/app/actions/preapprovals";
import { editPreapproval, extendPreapprovals, remindStoreAboutOffers } from "@/app/actions/credit-lists";
import { AdminConfirmAction } from "@/components/operator/admin-confirm-action";
import { AdminCsvButton } from "@/components/operator/admin-csv-button";
import { AdminAlert, AdminEmpty, AdminPagination, AdminScreen } from "@/components/operator/admin-ui";
import { ErrorNote } from "@/components/ui";
import { positivePage } from "@/components/list-pagination";
import { requireOperatorPermission } from "@/lib/operator/context";
import { selectByIds } from "@/lib/queries/batch";
import { formatCents, formatCpf, todayInBrazil } from "@/lib/ui/labels";
import { Icon } from "@/components/op/icon";
import { OperatorPreapprovalDisclosure } from "./operator-preapproval-disclosure";
import { PreapprovalBatchRevoke } from "./preapproval-batch-revoke";
import "./operator-preapprovals.css";

const PAGE_SIZE = 50;
const revokePreapprovals = undefined;
const FILTERS = { active: "Em vigor", expiring: "Vencem em 7 dias", history: "Vencidas e revogadas" } as const;
type Filter = keyof typeof FILTERS;
type Row = {
  id: string;
  cpf: string;
  full_name: string | null;
  amount_cents: number;
  max_installments: number | null;
  valid_until: string;
  note: string | null;
  created_at: string;
  revoked_at: string | null;
  total_count: number;
};
type Person = { id: string; cpf: string; store_id: string; created_at: string };
const MESSAGES: Record<string, string> = {
  preaprovado: "Não foi possível concluir. Atualize a página e tente de novo.",
  selecao: "Marque ao menos um cupom.",
  aviso: "Não foi possível abrir o chamado: nenhum cliente desta loja com oferta em vigor.",
};
const hideCpf = (value: string) =>
  value.replace(/\D/g, "").length === 11 ? `***.${value.replace(/\D/g, "").slice(3, 6)}.${value.replace(/\D/g, "").slice(6, 9)}-**` : "***";

/** Pre-approved offers per CPF. An offer shown to stores and customers; every purchase still goes to human analysis. */
export default async function PreapprovalsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    filtro?: string;
    pagina?: string;
    preaprovado?: string;
    n?: string;
    erro?: string;
    sugeridos?: string;
    ref?: string;
  }>;
}) {
  const { client } = await requireOperatorPermission("credit");
  const params = await searchParams;
  const { term: q, ref } = searchTerm(params, "q", 80);
  const filter: Filter = typeof params.filtro === "string" && Object.hasOwn(FILTERS, params.filtro) ? (params.filtro as Filter) : "active";
  const page = positivePage(params.pagina);
  const { data, error } = await client.rpc("operator_preapproval_list", {
    p_query: q,
    p_filter: filter,
    p_page: page,
    p_page_size: PAGE_SIZE,
  });
  const rows = (data ?? []) as Row[];
  const people = await selectByIds<Person>(
    client,
    "customers",
    "id, cpf, store_id, created_at",
    rows.map((row) => row.cpf),
    "cpf",
  );
  const total = Number(rows[0]?.total_count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const today = todayInBrazil();
  const href = (next: { filtro?: Filter; pagina?: number }) => {
    const search = new URLSearchParams();
    if (ref) search.set("ref", ref);
    else if (q) search.set("q", q);
    const target = next.filtro ?? filter;
    if (target !== "active") search.set("filtro", target);
    if (next.pagina && next.pagina > 1) search.set("pagina", String(next.pagina));
    const text = search.toString();
    return `/operador/pre-aprovados${text ? `?${text}` : ""}`;
  };
  const self = href({ pagina: page });

  const personOf = new Map<string, Person>();
  for (const person of people.data.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))) {
    if (!personOf.has(person.cpf)) personOf.set(person.cpf, person);
  }
  const { data: storeRows } = await selectByIds<{ id: string; name: string }>(
    client,
    "stores",
    "id, name",
    [...personOf.values()].map((row) => row.store_id),
  );
  const storeName = new Map(storeRows.map((row) => [row.id, row.name]));

  const grantForm = (cpf = "") => (
    <form action={grantPreapproval} className="opa-form">
      <input type="hidden" name="return_to" value={self} />
      <label>
        CPF
        <input
          name="cpf"
          required
          inputMode="numeric"
          autoComplete="off"
          pattern="\d{3}\.?\d{3}\.?\d{3}-?\d{2}"
          title="CPF com 11 números"
          defaultValue={cpf}
        />
      </label>
      <label>
        Valor (R$)
        <input name="amount" required inputMode="decimal" placeholder="3.000,00" />
      </label>
      <label>
        Parcelas no máximo (opcional)
        <input name="max_installments" inputMode="numeric" pattern="\d{1,2}" />
      </label>
      <label>
        Válida até
        <input name="valid_until" type="date" required min={today} />
      </label>
      <label>
        Observação (opcional)
        <input name="note" maxLength={300} />
      </label>
      <button className="a2-button is-primary" type="submit">
        Conceder pré-aprovado
      </button>
    </form>
  );

  return (
    <AdminScreen>
      <header className="screen-head">
        <div className="titles">
          <h1>Pré-aprovados</h1>
          <div className="lede">
            Ofertas válidas para a próxima compra; cada compra ainda passa pela análise humana. Avise a loja para ela chamar o cliente antes
            de vencer.
          </div>
        </div>
        <div className="head-actions">
          <OperatorPreapprovalDisclosure label="Conceder pré-aprovado" title="Nova oferta">
            {grantForm()}
          </OperatorPreapprovalDisclosure>
          <details className="op-menu">
            <summary className="btn">
              Mais <Icon name="chevD" size={13} />
            </summary>
            <div className="menu">
              <Link href={href({ filtro: "history" })}>Ver histórico</Link>
              <div className="menu-sep" />
              <AdminCsvButton
                filename="pre-aprovados.csv"
                label="Exportar CSV"
                rows={[
                  ["Nome", "CPF", "Valor (R$)", "Parcelas", "Válida até", "Situação"],
                  ...rows.map((row) => [
                    row.full_name ?? "",
                    formatCpf(row.cpf),
                    (Number(row.amount_cents) / 100).toFixed(2).replace(".", ","),
                    row.max_installments ? String(row.max_installments) : "",
                    row.valid_until,
                    row.revoked_at ? "Revogada" : row.valid_until >= today ? "Em vigor" : "Vencida",
                  ]),
                ]}
              />
            </div>
          </details>
        </div>
      </header>
      {params.preaprovado && (
        <AdminAlert tone="success">
          {(
            {
              revogado: "Pré-aprovação revogada.",
              prorrogado: "Validade prorrogada em 30 dias.",
              editado: "Pré-aprovação atualizada.",
            } as Record<string, string>
          )[params.preaprovado] ?? "Pré-aprovação concedida."}
        </AdminAlert>
      )}
      {params.erro && <AdminAlert tone="danger">{MESSAGES[params.erro] ?? MESSAGES.preaprovado}</AdminAlert>}
      {error && <ErrorNote retry>Não foi possível carregar a lista.</ErrorNote>}
      <form id="pa-bulk">
        <input type="hidden" name="return_to" value={self} />
      </form>
      {error || rows.length === 0 ? (
        <div className="card">
          <AdminEmpty title={page > 1 ? "Esta página não tem ofertas" : `Nenhuma oferta neste filtro${q ? " para esta busca" : ""}`} />
        </div>
      ) : (
        <div className="card">
          <div className="toolbar">
            <form className="search-box" action="/operador/pre-aprovados" method="get">
              <Icon name="search" size={15} />
              <input className="input" name="q" defaultValue={q} placeholder="Cliente ou CPF" />
              {filter !== "active" && <input type="hidden" name="filtro" value={filter} />}
            </form>
            <span style={{ flex: 1 }} />
          </div>
          <div className="table-wrap">
            <table className="tbl">
              <caption className="screen-reader-only">Pré-aprovados</caption>
              <thead>
                <tr>
                  <th className="check-cell">
                    <span className="screen-reader-only">Selecionar</span>
                  </th>
                  <th>Cliente</th>
                  <th>Loja</th>
                  <th className="r">Limite</th>
                  <th>Validade</th>
                  <th className="r">Ação</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const active = !row.revoked_at && row.valid_until >= today;
                  const left = Math.max(
                    0,
                    Math.ceil((Date.parse(`${row.valid_until}T23:59:59-03:00`) - Date.parse(`${today}T12:00:00-03:00`)) / 86_400_000),
                  );
                  const person = personOf.get(row.cpf);
                  return (
                    <tr key={row.id}>
                      <td className="check-cell">
                        {active && (
                          <input
                            type="checkbox"
                            form="pa-bulk"
                            name="selection"
                            value={`${row.id}:${row.valid_until}`}
                            aria-label={`Selecionar ${row.full_name ?? row.cpf}`}
                          />
                        )}
                      </td>
                      <td>
                        <div className="cell-main">
                          <Link href={`${cpfHref(row.cpf)}#pre-aprovado`}>{row.full_name ?? "CPF sem cadastro"}</Link>
                        </div>
                        <div className="cell-sub">
                          CPF {hideCpf(row.cpf)} · {row.note ?? "Oferta individual"}
                        </div>
                      </td>
                      <td>{person ? (storeName.get(person.store_id) ?? "Loja") : "—"}</td>
                      <td className="r">
                        <strong>{formatCents(Number(row.amount_cents))}</strong>
                        <div className="cell-sub">
                          {row.max_installments ? `até ${row.max_installments}x` : "parcelas pela regra da loja"}
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${active && left <= 7 ? "b-orange" : active ? "b-green" : "b-red"}`}>
                          {row.revoked_at ? "Revogada" : active ? `vence em ${left} dias` : "Vencida"}
                        </span>
                      </td>
                      <td>
                        <div className="row-actions">
                          {active && (
                            <form action={remindStoreAboutOffers}>
                              {person && <input type="hidden" name="store_id" value={person.store_id} />}
                              <input type="hidden" name="return_to" value={self} />
                              <button className="btn btn-sm btn-primary" type="submit">
                                Avisar loja
                              </button>
                            </form>
                          )}
                          {active && (
                            <form action={extendPreapprovals}>
                              <input type="hidden" name="selection" value={`${row.id}:${row.valid_until}`} />
                              <input type="hidden" name="return_to" value={self} />
                              <button className="btn btn-sm" type="submit">
                                Prorrogar 30 dias
                              </button>
                            </form>
                          )}
                          <details className="op-menu">
                            <summary className="btn btn-sm">
                              Mais <Icon name="chevD" size={13} />
                            </summary>
                            <div className="menu">
                              <Link href={`${cpfHref(row.cpf)}#pre-aprovado`}>Ver cliente</Link>
                              {active && (
                                <OperatorPreapprovalDisclosure label="Editar limite" title="Editar limite">
                                  <form action={editPreapproval} className="opa-form">
                                    <input type="hidden" name="id" value={row.id} />
                                    <input type="hidden" name="return_to" value={self} />
                                    <label>
                                      Valor (R$)
                                      <input
                                        name="amount"
                                        required
                                        inputMode="decimal"
                                        defaultValue={(Number(row.amount_cents) / 100).toFixed(2).replace(".", ",")}
                                      />
                                    </label>
                                    <label>
                                      Parcelas no máximo
                                      <input name="max_installments" defaultValue={row.max_installments ?? ""} />
                                    </label>
                                    <label>
                                      Válida até
                                      <input name="valid_until" type="date" required min={today} defaultValue={row.valid_until} />
                                    </label>
                                    <button className="btn btn-primary" type="submit">
                                      Salvar
                                    </button>
                                  </form>
                                </OperatorPreapprovalDisclosure>
                              )}
                              {active && (
                                <AdminConfirmAction
                                  action={revokePreapproval}
                                  hidden={{ id: row.id, return_to: self }}
                                  label="Revogar"
                                  warning="A loja e o cliente deixam de ver a oferta."
                                  confirmLabel="Confirmo a revogação"
                                />
                              )}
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
          <div className="table-foot">
            <span>Selecione para prorrogar ou revogar em lote.</span>
            <div className="row-actions">
              <button className="btn btn-sm" type="submit" form="pa-bulk" formAction={extendPreapprovals}>
                Prorrogar 30 dias
              </button>
              <button className="btn btn-sm btn-red" type="submit" form="pa-bulk" formAction={revokePreapprovals}>
                Revogar selecionados
              </button>
              <span>
                {total} registro(s) · página {page} de {totalPages}
              </span>
            </div>
          </div>
        </div>
      )}
      {rows.length > 0 && <PreapprovalBatchRevoke returnTo={self} />}
      {!error &&
        (rows.length || page === 1 ? (
          <AdminPagination page={page} count={total} pageSize={PAGE_SIZE} href={(n) => href({ pagina: n })} label="Paginação" />
        ) : (
          <Link className="btn" href={href({ pagina: 1 })}>
            Primeira página
          </Link>
        ))}
    </AdminScreen>
  );
}
