import Link from "next/link";
import { fullCpfExportHref } from "@/lib/auth/step-up-target";
import { cpfHref, openDocument, sealDocument, searchTerm } from "@/lib/security/document-ref.mjs";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { CUSTOMER_FILTERS, loadOperatorCustomers, type OperatorCustomer } from "@/lib/operator/customers";
import { formatCents } from "@/lib/ui/labels";
import { Icon } from "@/components/op/icon";
import { AdminPagination } from "@/components/operator/admin-ui";

const PAGE = 50;
const maskedCpf = (value: string) => {
  const digits = value.replace(/\D/g, "");
  return digits.length === 11 ? `***.***.***-${digits.slice(-2)}` : "***";
};

function status(row: OperatorCustomer) {
  if (row.overdue > 0) return <span className="badge b-red">Atrasado</span>;
  return <span className="badge b-green">Em dia</span>;
}

function MoreMenu({
  row,
  exportHref,
  canExport,
  canReadCpf,
}: {
  row: OperatorCustomer;
  exportHref: string;
  canExport: boolean;
  canReadCpf: boolean;
}) {
  const id = row.customerId ?? sealDocument(row.cpf) ?? row.cpf;
  return (
    <details className="op-menu">
      <summary className="btn btn-sm">
        Mais <Icon name="chevD" size={13} />
      </summary>
      <div className="menu">
        <Link href={`/operador/clientes?abrir=${encodeURIComponent(id)}`}>
          <Icon name="user" size={14} />
          {canReadCpf ? "Abrir ficha" : "Ver cadastro"}
        </Link>
        {canReadCpf && (
          <Link href={cpfHref(row.cpf)}>
            <Icon name="search" size={14} />
            Consultar CPF
          </Link>
        )}
        {row.phone && (
          <a href={`tel:${row.phone}`}>
            <Icon name="phone" size={14} />
            Ligar
          </a>
        )}
        {canExport && (
          <>
            <div className="menu-sep" />
            <a href={exportHref}>
              <Icon name="download" size={14} />
              Exportar CSV
            </a>
            <a href={fullCpfExportHref(exportHref)}>CSV com CPF completo</a>
          </>
        )}
      </div>
    </details>
  );
}

function CustomerDrawer({
  row,
  storeName,
  canReadCpf,
  closeHref,
}: {
  row: OperatorCustomer;
  storeName: ReadonlyMap<string, string>;
  canReadCpf: boolean;
  closeHref: string;
}) {
  const primaryStore = [...row.stores].map((id) => storeName.get(id) ?? "Loja")[0] ?? "Loja";
  const available = null;
  return (
    <>
      <Link className="overlay open" href={closeHref} aria-label="Fechar ficha" />
      <aside className="drawer open" role="dialog" aria-modal="true" aria-label={`Ficha de ${row.name}`}>
        <div className="drawer-head">
          <div>
            <h2>{row.name}</h2>
            <p>
              CPF {maskedCpf(row.cpf)} · {row.phone || "Sem telefone"} · {primaryStore}
            </p>
            <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
              {status(row)}
              <span className="badge b-navy">{primaryStore}</span>
            </div>
          </div>
          <Link className="btn btn-ghost" href={closeHref} aria-label="Fechar">
            ×
          </Link>
        </div>
        <div className="drawer-body">
          <div className="d-section">
            <h3>Limite</h3>
            <dl className="kv">
              <div>
                <dt>Limite total</dt>
                <dd>—</dd>
              </div>
              <div>
                <dt>Em uso</dt>
                <dd>{formatCents(row.open)}</dd>
              </div>
              <div>
                <dt>Disponível</dt>
                <dd>{available ?? "—"}</dd>
              </div>
            </dl>
          </div>
          <div className="d-section">
            <h3>Compras</h3>
            <div className="mini-list">
              <div className="mini-row">
                <span>
                  <b>Compras ativas</b> <span className="muted">· {primaryStore}</span>
                </span>
                <strong>{row.purchases}</strong>
                {status(row)}
              </div>
              <div className="mini-row">
                <span>Compras quitadas</span>
                <span className="muted">{row.paidOff} registradas</span>
                <span className="badge b-green">Quitado</span>
              </div>
            </div>
          </div>
          <div className="d-section">
            <h3>Linha do tempo</h3>
            <div className="timeline">
              <p className="small muted">Histórico detalhado indisponível nesta ficha.</p>
              <p className="small muted">Cliente cadastrado na base da rede.</p>
            </div>
          </div>
          <div className="d-section">
            <h3>Contato e dados</h3>
            <dl className="kv">
              <div>
                <dt>Telefone / WhatsApp</dt>
                <dd>{row.phone || "—"}</dd>
              </div>
              <div>
                <dt>Loja principal</dt>
                <dd>{primaryStore}</dd>
              </div>
              <div>
                <dt>CPF</dt>
                <dd>{canReadCpf ? row.cpf : maskedCpf(row.cpf)}</dd>
              </div>
              <div>
                <dt>Cidade</dt>
                <dd>{row.city || "—"}</dd>
              </div>
            </dl>
          </div>
        </div>
        <div className="drawer-foot">
          <Link className="btn btn-primary" href={`/operador/cobranca-hoje?q=${encodeURIComponent(row.name)}`}>
            Ver na cobrança
          </Link>
          {canReadCpf && (
            <Link className="btn" href={cpfHref(row.cpf)}>
              Abrir ficha completa
            </Link>
          )}
          {row.phone && (
            <a className="btn" href={`tel:${row.phone}`}>
              <Icon name="phone" size={14} />
              Ligar
            </a>
          )}
        </div>
      </aside>
    </>
  );
}

export default async function OperatorCustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; filtro?: string; loja?: string; pagina?: string; abrir?: string; ver?: string; ref?: string }>;
}) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const canExport = operatorCan(membership.operator_role, "admin");
  const canReadCpf = operatorCan(membership.operator_role, "credit");
  const { term, ref } = searchTerm(params);
  const raw = term.replace(/[%_,()]/g, " ").slice(0, 100);
  const searchRaw = canReadCpf ? raw : "";
  const filter = typeof params.filtro === "string" && Object.hasOwn(CUSTOMER_FILTERS, params.filtro) ? params.filtro : "";
  const page = Math.max(1, Math.floor(Number(params.pagina)) || 1);
  const { data: storeRows } = await client.from("stores").select("id, name").order("name");
  const stores = (storeRows ?? []) as { id: string; name: string }[];
  const store = stores.some((row) => row.id === params.loja) ? params.loja! : "";
  const { rows, total, storeName, error } = await loadOperatorCustomers(client, searchRaw, filter, PAGE, (page - 1) * PAGE, store || null);
  const href = (extra: Record<string, string>) => {
    const search = new URLSearchParams();
    if (ref) search.set("ref", ref);
    else if (searchRaw) search.set("q", searchRaw);
    if (filter) search.set("filtro", filter);
    if (store) search.set("loja", store);
    for (const [key, value] of Object.entries(extra)) {
      if (value) search.set(key, value);
      else search.delete(key);
    }
    const query = search.toString();
    return query ? `/operador/clientes?${query}` : "/operador/clientes";
  };
  const opened = params.abrir ?? params.ver;
  const openedCpf = opened ? openDocument(opened) : null;
  const chosen = opened ? rows.find((row) => row.customerId === opened || row.cpf === opened || row.cpf === openedCpf) : undefined;
  const exportHref = href({ pagina: "" }).replace(/^\/operador\/clientes/, "/operador/clientes/csv");
  const closeHref = href({ abrir: "" });
  const primaryStore = (row: OperatorCustomer) => [...row.stores].map((id) => storeName.get(id) ?? "Loja")[0] ?? "Loja";
  return (
    <>
      <div className="screen-head">
        <div className="titles">
          <h1>Clientes</h1>
          <div className="lede">
            Todos os clientes da rede, com limite, quanto já usaram e se estão em dia. A ficha completa abre no painel.
          </div>
        </div>
        {canExport && (
          <div className="head-actions">
            <details className="op-menu">
              <summary className="btn">
                Mais <Icon name="chevD" size={13} />
              </summary>
              <div className="menu">
                <a href={exportHref}>
                  <Icon name="download" size={14} />
                  Exportar CSV
                </a>
                <a href={fullCpfExportHref(exportHref)}>CSV com CPF completo</a>
              </div>
            </details>
          </div>
        )}
      </div>
      <div className="card">
        <div className="toolbar">
          <form className="search-box" method="get">
            <Icon name="search" size={15} />
            <input
              className="input"
              type="search"
              name="q"
              defaultValue={searchRaw}
              placeholder="Nome, CPF ou loja"
              aria-label="Buscar clientes"
            />
            <button className="btn btn-sm" type="submit">
              Buscar
            </button>
          </form>
          <form method="get" className="inline-actions">
            <input type="hidden" name="q" value={searchRaw} />
            <label>
              Situação
              <select name="filtro" defaultValue={filter}>
                <option value="">Todas</option>
                {Object.entries(CUSTOMER_FILTERS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Loja
              <select name="loja" defaultValue={store}>
                <option value="">Todas</option>
                {stores.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <button className="btn btn-sm" type="submit">
              Aplicar
            </button>
          </form>
          <span style={{ flex: 1 }} />
        </div>
        {error ? (
          <div className="empty">
            <div className="e-icon">
              <Icon name="users" size={26} />
            </div>
            <h3>Não foi possível carregar os clientes</h3>
            <p>Atualize para tentar novamente.</p>
          </div>
        ) : !rows.length ? (
          <div className="empty">
            <div className="e-icon">
              <Icon name="users" size={26} />
            </div>
            <h3>{raw || filter ? "Nenhum cliente encontrado" : "Nenhum cliente cadastrado"}</h3>
            <p>{raw || filter ? "Confira a busca ou retire o filtro." : "Os clientes aparecem quando as lojas enviam a primeira ficha."}</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <caption className="screen-reader-only">Clientes encontrados</caption>
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Loja principal</th>
                  <th>Saldo em aberto</th>
                  <th>Situação</th>
                  <th className="r">Ação</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const id = row.customerId ?? sealDocument(row.cpf) ?? row.cpf;
                  return (
                    <tr key={id ?? index}>
                      <td>
                        <Link className="cell-main" href={href({ abrir: id })}>
                          {row.name}
                        </Link>
                        <div className="cell-sub">CPF {maskedCpf(row.cpf)}</div>
                      </td>
                      <td>{primaryStore(row)}</td>
                      <td>
                        <b>{formatCents(row.open)}</b>
                      </td>
                      <td>{status(row)}</td>
                      <td className="r">
                        <div className="row-actions">
                          <Link className="btn btn-sm btn-primary" href={href({ abrir: id })}>
                            Ver ficha
                          </Link>
                          <MoreMenu row={row} exportHref={exportHref} canExport={canExport} canReadCpf={canReadCpf} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="table-foot">
              <span>Base completa tem {total.toLocaleString("pt-BR")} clientes — a busca encontra qualquer um por nome ou CPF.</span>
            </div>
            <AdminPagination
              page={page}
              count={total}
              pageSize={PAGE}
              href={(next) => href({ pagina: next === 1 ? "" : String(next) })}
              label="Páginas de clientes"
            />
          </div>
        )}
      </div>
      {chosen && (
        <>
          <span className="screen-reader-only">Resumo do cliente</span>
          <Link className="screen-reader-only" href={`/operador/clientes?ver=${encodeURIComponent(opened ?? "")}`}>
            Abrir resumo do cliente
          </Link>
        </>
      )}
      {chosen && <CustomerDrawer row={chosen} storeName={storeName} canReadCpf={canReadCpf} closeHref={closeHref} />}
    </>
  );
}
